/*
 * NEUROTRACE — логика тренажёра без DOM.
 * createTrainer(questions) → { restart, select, confirm, next, startRetry, getState }
 * Работает в браузере (глобальная функция) и в Node (module.exports).
 */
function createTrainer(questions) {
  "use strict";

  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error("createTrainer: нужен непустой массив вопросов");
  }

  const MAIN_LABEL = "Основная попытка";
  const roundLabel = (number) => (number === 0 ? MAIN_LABEL : "Повтор № " + number);

  // Порядок тем для досье — как в списке вопросов, без повторов.
  const topicOrder = [];
  questions.forEach((q) => {
    if (topicOrder.indexOf(q.topic) === -1) topicOrder.push(q.topic);
  });

  let s; // внутреннее состояние

  function startRound(type, number, queue) {
    s.phase = "question";
    s.roundType = type;
    s.roundNumber = number;
    s.queue = queue;        // индексы вопросов этого раунда
    s.index = 0;            // позиция в очереди
    s.selected = null;
    s.feedback = null;
    s.roundCorrect = 0;
    s.roundWrong = [];      // индексы вопросов с ошибкой в ЭТОМ раунде
    s.roundResult = null;
  }

  function currentQuestion() {
    return questions[s.queue[s.index]];
  }

  function restart() {
    s = { history: [], dossier: {} };
    startRound("main", 0, questions.map((_, i) => i));
  }

  function select(i) {
    if (s.phase !== "question") return;
    const q = currentQuestion();
    if (!Number.isInteger(i) || i < 0 || i >= q.options.length) return;
    s.selected = i;
  }

  function confirm() {
    if (s.phase !== "question" || s.selected === null) return;
    const qi = s.queue[s.index];
    const q = questions[qi];
    const isCorrect = s.selected === q.correct;
    const diagnosis = isCorrect
      ? null
      : (q.diagnoses && q.diagnoses[s.selected]) || null;

    if (isCorrect) s.roundCorrect += 1;
    else s.roundWrong.push(qi);

    s.dossier[q.topic] = isCorrect ? "solved" : "needsReview";
    s.feedback = {
      isCorrect,
      correctOption: q.correct,
      explanation: q.explanation,
      diagnosis
    };
    s.phase = "feedback"; // вопрос засчитан ровно один раз, выбор зафиксирован
  }

  function next() {
    if (s.phase !== "feedback") return;
    if (s.index + 1 < s.queue.length) {
      s.index += 1;
      s.selected = null;
      s.feedback = null;
      s.phase = "question";
      return;
    }
    // Раунд окончен
    s.roundResult = { correct: s.roundCorrect, total: s.queue.length };
    s.history.push({
      label: roundLabel(s.roundNumber),
      correct: s.roundCorrect,
      total: s.queue.length
    });
    s.selected = null;
    s.feedback = null;
    s.phase = s.roundWrong.length > 0 ? "roundResult" : "finished";
  }

  function startRetry() {
    if (s.phase !== "roundResult" || s.roundWrong.length === 0) return;
    startRound("retry", s.roundNumber + 1, s.roundWrong.slice());
  }

  function getState() {
    const inRound = s.phase === "question" || s.phase === "feedback";
    const q = inRound ? currentQuestion() : null;
    return {
      phase: s.phase,
      round: {
        type: s.roundType,
        number: s.roundNumber,
        index: s.index,
        total: s.queue.length
      },
      question: q
        ? { id: q.id, topic: q.topic, text: q.text, options: q.options.slice() }
        : null,
      selected: s.selected,
      feedback: s.feedback ? Object.assign({}, s.feedback) : null,
      roundResult: s.roundResult ? Object.assign({}, s.roundResult) : null,
      canRetry: s.phase === "roundResult" && s.roundWrong.length > 0,
      history: s.history.map((h) => Object.assign({}, h)),
      dossier: topicOrder
        .filter((t) => Object.prototype.hasOwnProperty.call(s.dossier, t))
        .map((t) => ({ topic: t, status: s.dossier[t] }))
    };
  }

  restart();

  return { restart, select, confirm, next, startRetry, getState };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { createTrainer };
}
