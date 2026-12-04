/*
 * NEUROTRACE — движок расследования (без DOM, браузер + Node).
 *
 * Фазы:  idle → question ⇄ operation → analysis → autopsy → question (повтор) → … → closed
 *
 * «Сбор улик» идёт по темам: две задачи темы, затем обязательная операция —
 * программа для дрона, закрепляющая тему (если в opts.ops есть операция для темы).
 *   opRun({ ok, misconception })  записать запуск программы в текущей операции
 *   opReveal()                    показать эталонное решение (как подсказка)
 *   opSkip()                      пропустить операцию — только после всех трёх подсказок
 *   proceed() в фазе operation    дальше — только после успешного запуска
 *
 *   start()        открыть новое дело: раунд «Сбор улик» (2 задачи на тему)
 *   start({ express: true })  «Экспресс-дело»: 3 задачи из первого задания (EXPRESS_ORDER)
 *                  и в конце один выезд с дроном, который можно пропустить сразу;
 *                  без разбора по шагам; повтор — ТОЛЬКО ошибки
 *                  этого раунда, без новых заданий; дело закрыто, когда раунд без ошибок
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
  const ORDER = opts.order || (opts.perTopic ? null : bank.CASE_ORDER) || null;
  const EXPRESS = bank.EXPRESS_ORDER || ["v1", "l1", "c1"];
  const MAX_HINT = 3;               // уровни подсказок в операции
  const OPS = opts.ops || [];       // [{ id, topic }] — операции с кодом, по одной на тему
  const opById = {};
  OPS.forEach((o) => { opById[o.id] = o; });

  const byId = {};
  QUESTIONS.forEach((q) => { byId[q.id] = q; });
  const topicName = {};
  TOPICS.forEach((t) => { topicName[t.id] = t.name; });

  const roundLabel = (type, number, mode) => mode === "express"
    ? (type === "evidence" ? L("Экспресс-дело") : L("Повтор № {n}", { n: number }))
    : (type === "evidence" ? L("Сбор улик") : L("Повторное расследование № {n}", { n: number }));

  let s = blank();

  function blank() {
    return {
      v: 2,
      phase: "idle",
      mode: "full",     // full — полное дело; express — «Экспресс-дело» из 3 задач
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
      autopsyIndex: 0,
      op: null          // ход текущей операции: { runs, failed, misconception, solved, hintLevel, revealed }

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
    const id = s.round ? s.round.queue[s.round.index] : null;
    s.op = id && opById[id]
      ? { runs: 0, failed: 0, misconception: null, solved: false, hintLevel: 0, revealed: false, skipped: false }
      : null;
    if (s.round) s.phase = s.op ? "operation" : "question";
    s.selected = null;
    s.changes = 0;
    s.sawCorrect = false;
    s.hintUsed = false;
    s.shownAt = now();
  }

  function startRound(type, number, queue, fresh) {
    s.round = { type, number, queue, fresh: fresh || [], index: 0 };
    queue.forEach((id) => { if (s.seen.indexOf(id) === -1) s.seen.push(id); });
    s.autopsyIndex = 0;
    resetAnswer();
  }

  function start(o) {
    const caseNumber = s.caseNumber + 1;
    s = blank();
    s.caseNumber = caseNumber;
    if (o && o.express) {
      s.mode = "express";
      // В конце — один выезд с дроном (необязательный)
      startRound("evidence", 0, EXPRESS.filter((id) => byId[id]).concat(OPS.slice(0, 1).map((o) => o.id)), []);
      return;
    }
    // Порядок задаёт база (CASE_ORDER); без него — по PER_TOPIC задач на тему.
    // Операция темы встаёт сразу после последней задачи этой темы.
    const ids = ORDER || [].concat(...TOPICS.map((t) => topicQuestions(t.id).slice(0, PER_TOPIC).map((q) => q.id)));
    const queue = [];
    ids.forEach((id, i) => {
      queue.push(id);
      const t = byId[id].topic;
      if (ids.slice(i + 1).some((x) => byId[x].topic === t)) return;
      OPS.filter((o) => o.topic === t).forEach((o) => queue.push(o.id));
    });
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
    if (s.phase === "operation") {
      // Подсказки операции открываются по уровням: 1 — направление, 2 — план,
      // 3 — заготовка кода (только после хотя бы одного неудачного запуска).
      const next = s.op.hintLevel + 1;
      if (next > MAX_HINT || (next === MAX_HINT && s.op.failed < 1)) return;
      s.op.hintLevel = next;
      return;
    }
    if (s.phase !== "question") return;
    s.hintUsed = true;
  }

  function opRun(res) {
    if (s.phase !== "operation" || s.op.solved) return;
    s.op.runs += 1;
    if (res && res.ok) s.op.solved = true;
    else {
      s.op.failed += 1;
      if (!s.op.misconception && res && res.misconception) s.op.misconception = res.misconception;
    }
  }

  function opReveal() {
    if (s.phase !== "operation") return;
    s.op.revealed = true;
    s.op.hintLevel = MAX_HINT;
  }

  function opSkip() {
    if (s.phase !== "operation" || s.op.solved || !canSkip()) return;
    s.op.skipped = true;
    finishOperation();
  }

  // Пропуск: в экспресс-деле — сразу, в полном деле — только после всех трёх подсказок
  function canSkip() {
    return s.mode === "express" || s.op.hintLevel >= MAX_HINT;
  }

  function finishOperation() {
    const id = s.round.queue[s.round.index];
    const o = s.op;
    // Засчитывается как верно, если программа сработала с первого запуска и без эталона
    const correct = !o.skipped && o.failed === 0 && !o.revealed;
    s.attempts.push({
      qid: id,
      topic: opById[id].topic,
      kind: "op",
      chosen: null,
      correct,
      misconception: correct ? null : o.misconception,
      round: s.round.number,
      roundType: s.round.type,
      fresh: false,
      timeMs: Math.max(0, now() - s.shownAt),
      changes: 0,
      sawCorrect: false,
      hintUsed: o.hintLevel > 0,
      hintLevel: o.revealed ? MAX_HINT + 1 : o.hintLevel,
      runs: o.runs,
      failedRuns: o.failed,
      revealed: o.revealed,
      skipped: !!o.skipped
    });
    advance();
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
    advance();
  }

  function advance() {
    if (s.round.index + 1 < s.round.queue.length) {
      s.round.index += 1;
      resetAnswer();
      return;
    }

    // Раунд окончен. Счёт и повторы — только по задачам викторины;
    // операции идут отдельной строкой.
    const roundAttempts = s.attempts.filter((a) => a.round === s.round.number);
    const quiz = roundAttempts.filter((a) => a.kind !== "op");
    const ops = roundAttempts.filter((a) => a.kind === "op");
    const wrong = quiz.filter((a) => !a.correct).map((a) => a.qid);
    s.rounds.push({
      type: s.round.type,
      number: s.round.number,
      label: roundLabel(s.round.type, s.round.number, s.mode),
      correct: quiz.length - wrong.length,
      total: quiz.length,
      wrong,
      ops: ops.map((a) => ({ id: a.qid, topic: a.topic, firstTry: a.correct, runs: a.runs, revealed: a.revealed, hintLevel: a.hintLevel, skipped: !!a.skipped }))
    });
    s.selected = null;
    s.op = null;
    s.phase = "analysis";
  }

  // План следующего раунда: ошибки прошлого раунда + по одному новому заданию на слабую тему.
  function planNext() {
    const r = lastRound();
    if (!r || r.wrong.length === 0) return null;
    // Экспресс: повтор — только ошибки этого раунда, без новых заданий
    if (s.mode === "express") return { number: r.number + 1, queue: r.wrong.slice(), fresh: [] };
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
    if (s.phase === "operation") {
      if (s.op.solved) finishOperation();
      return;
    }
    if (s.phase === "analysis") {
      const r = lastRound();
      if (r.wrong.length > 0 && s.mode === "express") {
        // Пояснение и диагноз уже показаны сразу после ответа — сразу повтор ошибок
        const plan = planNext();
        startRound("reinvestigation", plan.number, plan.queue, plan.fresh);
      } else if (r.wrong.length > 0) {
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
      isRepeat: repeated,
      firstOfTopic: s.round.index === 0 || topicOf(s.round.queue[s.round.index - 1]) !== q.topic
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

  function topicOf(id) {
    return byId[id] ? byId[id].topic : opById[id] ? opById[id].topic : null;
  }

  function publicOperation() {
    const id = s.round.queue[s.round.index];
    return Object.assign({ id, topic: opById[id].topic, topicName: topicName[opById[id].topic], maxHint: MAX_HINT,
      hintUsed: s.op.hintLevel > 0, canSkip: !s.op.solved && canSkip(), optional: s.mode === "express" }, s.op);
  }

  const copyRound = (x) => Object.assign({}, x, { wrong: x.wrong.slice(), ops: (x.ops || []).map((o) => Object.assign({}, o)) });

  function getState() {
    const inQuestion = s.phase === "question";
    const r = lastRound();
    const plan = s.phase === "analysis" || s.phase === "autopsy" ? planNext() : null;
    return {
      phase: s.phase,
      mode: s.mode || "full",
      caseNumber: s.caseNumber,
      round: s.round
        ? {
            type: s.round.type,
            number: s.round.number,
            label: roundLabel(s.round.type, s.round.number, s.mode),
            index: s.round.index,
            total: s.round.queue.length,
            // Улики (вопросы) и выезды (программы для дрона) нумеруются отдельно
            qIndex: s.round.queue.slice(0, s.round.index).filter((id) => !opById[id]).length,
            qTotal: s.round.queue.filter((id) => !opById[id]).length,
            opIndex: s.round.queue.slice(0, s.round.index).filter((id) => opById[id]).length,
            opTotal: s.round.queue.filter((id) => opById[id]).length
          }
        : null,
      question: inQuestion ? publicQuestion(current()) : null,
      operation: s.phase === "operation" ? publicOperation() : null,
      selected: inQuestion ? s.selected : null,
      hintUsed: inQuestion ? s.hintUsed : false,
      lastRound: r ? copyRound(r) : null,
      autopsy: s.phase === "autopsy"
        ? Object.assign({ index: s.autopsyIndex, total: r.wrong.length }, autopsyItem())
        : null,
      nextPlan: plan
        ? { repeat: plan.queue.length - plan.fresh.length, fresh: plan.fresh.length, total: plan.queue.length }
        : null,
      rounds: s.rounds.map(copyRound),
      attempts: s.attempts.map((a) => Object.assign({}, a))
    };
  }

  function exportState() {
    return JSON.parse(JSON.stringify(s));
  }

  function importState(saved) {
    if (!saved || saved.v !== 2 || typeof saved.phase !== "string") return false;
    // Проверяем, что все задачи из сохранения есть в базе.
    const ids = []
      .concat(saved.round ? saved.round.queue : [])
      .concat(saved.seen || []);
    if (ids.some((id) => !byId[id] && !opById[id])) return false;
    if (saved.phase === "operation" && !saved.op) return false;
    s = JSON.parse(JSON.stringify(saved));
    if (s.phase === "question" || s.phase === "operation") s.shownAt = now();
    return true;
  }

  if (opts.saved) importState(opts.saved);

  return { start, select, useHint, opRun, opReveal, opSkip, confirm, proceed, getState, exportState, importState };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { createEngine };
}
