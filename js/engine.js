/*
 * NEUROTRACE — движок расследования (без DOM, браузер + Node).
 *
 * Фазы:  idle → question → analysis → autopsy → question (повтор) → … → closed
 *
 *   start()        открыть новое дело: раунд «Сбор улик» (2 задачи на тему)
 *   select(i)      выбрать вариант (меняет выбор, считает смены)
 *   useHint()      открыть подсказку к текущей задаче
 *   confirm()      зафиксировать ответ и перейти к следующей задаче / к анализу
 *   proceed()      analysis → autopsy (если есть ошибки) или closed;
 *                  autopsy → следующая ошибка или новый раунд «Повторное расследование»
 *   getState()     снимок состояния для интерфейса
 *   exportState()  сериализуемое состояние (для LocalStorage)
 *
 * Правила повторения:
 *   - в повторный раунд попадают ТОЛЬКО задачи с ошибкой в прошлом раунде;
 *   - ошибся снова — задача остаётся и в следующем раунде;
 *   - по каждой теме с ошибкой добавляется одно НОВОЕ задание из базы (если ещё есть),
 *     ошибка в нём тоже переносится дальше;
 *   - дело закрывается, когда раунд пройден без ошибок.
 *
 * Во время раунда правильность НЕ раскрывается — только после анализа.
 */
function createEngine(bank, opts) {
  "use strict";
  opts = opts || {};
  const QUESTIONS = bank.QUESTIONS;
  const TOPICS = bank.TOPICS;
  const now = opts.now || (() => Date.now());
  const PER_TOPIC = opts.perTopic || 2;

  const byId = {};
  QUESTIONS.forEach((q) => { byId[q.id] = q; });
  const topicName = {};
  TOPICS.forEach((t) => { topicName[t.id] = t.name; });

  const roundLabel = (type, number) =>
    type === "evidence" ? "Сбор улик" : "Повторное расследование № " + number;

  let s = blank();

  function blank() {
    return {
      v: 1,
      phase: "idle",
      caseNumber: 0,
      round: null,      // { type, number, queue:[id], fresh:[id], index }
      selected: null,
      changes: 0,
      sawCorrect: false,
      hintUsed: false,
      shownAt: 0,
      attempts: [],     // все ответы этого дела
      rounds: [],       // итоги завершённых раундов
      seen: [],         // задачи, уже выданные в этом деле
      autopsyIndex: 0
    };
  }

  // Задачи темы, отсортированные по сложности (затем по порядку в базе).
  function topicQuestions(topic) {
    return QUESTIONS
      .map((q, i) => ({ q, i }))
      .filter((x) => x.q.topic === topic)
      .sort((a, b) => a.q.level - b.q.level || a.i - b.i)
      .map((x) => x.q);
  }

  function resetAnswer() {
    s.selected = null;
    s.changes = 0;
    s.sawCorrect = false;
    s.hintUsed = false;
    s.shownAt = now();
  }

  function startRound(type, number, queue, fresh) {
    s.round = { type, number, queue, fresh: fresh || [], index: 0 };
    queue.forEach((id) => { if (s.seen.indexOf(id) === -1) s.seen.push(id); });
    s.phase = "question";
    s.autopsyIndex = 0;
    resetAnswer();
  }

  function start() {
    const caseNumber = s.caseNumber + 1;
    s = blank();
    s.caseNumber = caseNumber;
    // Чередуем темы: v1, l1, c1, a1, f1, v2, l2, …
    const perTopic = TOPICS.map((t) => topicQuestions(t.id).slice(0, PER_TOPIC));
    const queue = [];
    for (let k = 0; k < PER_TOPIC; k++) {
      perTopic.forEach((list) => { if (list[k]) queue.push(list[k].id); });
    }
    startRound("evidence", 0, queue, []);
  }

  function current() {
    return byId[s.round.queue[s.round.index]];
  }

  function select(i) {
    if (s.phase !== "question") return;
    const q = current();
    if (!Number.isInteger(i) || i < 0 || i >= q.options.length) return;
    if (s.selected !== null && s.selected !== i) s.changes += 1;
    if (i === q.correct) s.sawCorrect = true;
    s.selected = i;
  }

  function useHint() {
    if (s.phase !== "question") return;
    s.hintUsed = true;
  }

  function lastRound() {
    return s.rounds[s.rounds.length - 1] || null;
  }

  function confirm() {
    if (s.phase !== "question" || s.selected === null) return;
    const q = current();
    const correct = s.selected === q.correct;
    const d = correct ? null : q.diagnoses[s.selected] || null;
    s.attempts.push({
      qid: q.id,
      topic: q.topic,
      chosen: s.selected,
      correct,
      misconception: d ? d.misconception : null,
      round: s.round.number,
      roundType: s.round.type,
      fresh: s.round.fresh.indexOf(q.id) !== -1,
      timeMs: Math.max(0, now() - s.shownAt),
      changes: s.changes,
      sawCorrect: s.sawCorrect && !correct, // выбирал верный, но сменил
      hintUsed: s.hintUsed
    });

    if (s.round.index + 1 < s.round.queue.length) {
      s.round.index += 1;
      resetAnswer();
      return;
    }

    // Раунд окончен
    const roundAttempts = s.attempts.filter((a) => a.round === s.round.number);
    const wrong = roundAttempts.filter((a) => !a.correct).map((a) => a.qid);
    s.rounds.push({
      type: s.round.type,
      number: s.round.number,
      label: roundLabel(s.round.type, s.round.number),
      correct: roundAttempts.length - wrong.length,
      total: roundAttempts.length,
      wrong
    });
    s.selected = null;
    s.phase = "analysis";
  }

  // План следующего раунда: ошибки прошлого раунда + по одному новому заданию на слабую тему.
  function planNext() {
    const r = lastRound();
    if (!r || r.wrong.length === 0) return null;
    const queue = [];
    const fresh = [];
    const topicsDone = [];
    r.wrong.forEach((id) => queue.push(id));
    // Новое задание ставим сразу после последней ошибки по этой теме.
    const weakTopics = [];
    r.wrong.forEach((id) => {
      const t = byId[id].topic;
      if (weakTopics.indexOf(t) === -1) weakTopics.push(t);
    });
    weakTopics.forEach((t) => {
      if (topicsDone.indexOf(t) !== -1) return;
      topicsDone.push(t);
      const candidate = topicQuestions(t).find((q) => s.seen.indexOf(q.id) === -1);
      if (!candidate) return;
      let pos = -1;
      queue.forEach((id, i) => { if (byId[id].topic === t) pos = i; });
      queue.splice(pos + 1, 0, candidate.id);
      fresh.push(candidate.id);
    });
    return { number: r.number + 1, queue, fresh };
  }

  function proceed() {
    if (s.phase === "analysis") {
      const r = lastRound();
      if (r.wrong.length > 0) {
        s.phase = "autopsy";
        s.autopsyIndex = 0;
      } else {
        s.phase = "closed";
      }
      return;
    }
    if (s.phase === "autopsy") {
      const r = lastRound();
      if (s.autopsyIndex + 1 < r.wrong.length) {
        s.autopsyIndex += 1;
        return;
      }
      const plan = planNext();
      startRound("reinvestigation", plan.number, plan.queue, plan.fresh);
    }
  }

  function publicQuestion(q) {
    const repeated = s.round.type === "reinvestigation" && s.round.fresh.indexOf(q.id) === -1;
    return {
      id: q.id,
      topic: q.topic,
      topicName: topicName[q.topic],
      level: q.level,
      story: q.story || "",
      text: q.text,
      code: q.code,
      options: q.options.slice(),
      hint: s.hintUsed ? q.hint : null,
      isFresh: s.round.fresh.indexOf(q.id) !== -1,
      isRepeat: repeated
    };
  }

  function autopsyItem() {
    const r = lastRound();
    const qid = r.wrong[s.autopsyIndex];
    const q = byId[qid];
    // Последняя попытка по этой задаче в этом раунде
    let attempt = null;
    s.attempts.forEach((a) => { if (a.qid === qid && a.round === r.number) attempt = a; });
    const prevWrong = s.attempts.filter((a) => a.qid === qid && !a.correct).length;
    return {
      question: {
        id: q.id, topic: q.topic, topicName: topicName[q.topic], level: q.level,
        text: q.text, code: q.code, options: q.options.slice()
      },
      chosen: attempt.chosen,
      correctOption: q.correct,
      diagnosis: Object.assign({}, q.diagnoses[attempt.chosen]),
      explanation: q.explanation,
      hint: q.hint,
      trace: q.trace.slice(),
      timesWrong: prevWrong,
      attempt: Object.assign({}, attempt)
    };
  }

  function getState() {
    const inQuestion = s.phase === "question";
    const r = lastRound();
    const plan = s.phase === "analysis" || s.phase === "autopsy" ? planNext() : null;
    return {
      phase: s.phase,
      caseNumber: s.caseNumber,
      round: s.round
        ? {
            type: s.round.type,
            number: s.round.number,
            label: roundLabel(s.round.type, s.round.number),
            index: s.round.index,
            total: s.round.queue.length
          }
        : null,
      question: inQuestion ? publicQuestion(current()) : null,
      selected: inQuestion ? s.selected : null,
      hintUsed: inQuestion ? s.hintUsed : false,
      lastRound: r ? Object.assign({}, r, { wrong: r.wrong.slice() }) : null,
      autopsy: s.phase === "autopsy"
        ? Object.assign({ index: s.autopsyIndex, total: r.wrong.length }, autopsyItem())
        : null,
      nextPlan: plan
        ? { repeat: plan.queue.length - plan.fresh.length, fresh: plan.fresh.length, total: plan.queue.length }
        : null,
      rounds: s.rounds.map((x) => Object.assign({}, x, { wrong: x.wrong.slice() })),
      attempts: s.attempts.map((a) => Object.assign({}, a))
    };
  }

  function exportState() {
    return JSON.parse(JSON.stringify(s));
  }

  function importState(saved) {
    if (!saved || saved.v !== 1 || typeof saved.phase !== "string") return false;
    // Проверяем, что все задачи из сохранения есть в базе.
    const ids = []
      .concat(saved.round ? saved.round.queue : [])
      .concat(saved.seen || []);
    if (ids.some((id) => !byId[id])) return false;
    s = JSON.parse(JSON.stringify(saved));
    if (s.phase === "question") s.shownAt = now();
    return true;
  }

  if (opts.saved) importState(opts.saved);

  return { start, select, useHint, confirm, proceed, getState, exportState, importState };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { createEngine };
}
