/*
 * Общие сценарии проверки — используются и в Node (tests/trainer.test.js),
 * и в браузере (tests.html). Каждый кейс получает assert, createTrainer, QUESTIONS.
 */
const TEST_CASES = (function () {
  // Ответить вариантом с указанным текстом и перейти дальше.
  function answer(t, text) {
    const q = t.getState().question;
    const i = q.options.indexOf(text);
    if (i < 0) throw new Error("В улике " + q.id + " нет варианта «" + text + "»");
    t.select(i);
    t.confirm();
    t.next();
  }

  function scenario1(t) {
    answer(t, "5");
    answer(t, "3");
    answer(t, "Зачёт");
  }

  const topicStatus = (st, topic) => {
    const item = st.dossier.find((d) => d.topic === topic);
    return item ? item.status : undefined;
  };

  return [
    {
      name: "1) «5», «3», «Зачёт» → 2 из 3; в повторе только вопрос о сигналах",
      run(assert, createTrainer, QUESTIONS) {
        const t = createTrainer(QUESTIONS);
        scenario1(t);
        let st = t.getState();
        assert.strictEqual(st.phase, "roundResult");
        assert.deepStrictEqual(st.roundResult, { correct: 2, total: 3 });
        assert.strictEqual(st.canRetry, true);
        t.startRetry();
        st = t.getState();
        assert.strictEqual(st.round.type, "retry");
        assert.strictEqual(st.round.number, 1);
        assert.strictEqual(st.round.total, 1);
        assert.strictEqual(st.question.id, 2);
        assert.strictEqual(st.question.topic, "Циклы");
      }
    },
    {
      name: "2) В повторе «4» → 1 из 1; основная попытка в истории 2/3; finished",
      run(assert, createTrainer, QUESTIONS) {
        const t = createTrainer(QUESTIONS);
        scenario1(t);
        t.startRetry();
        answer(t, "4");
        const st = t.getState();
        assert.strictEqual(st.phase, "finished");
        assert.deepStrictEqual(st.roundResult, { correct: 1, total: 1 });
        assert.strictEqual(st.canRetry, false);
        assert.deepStrictEqual(st.history, [
          { label: "Основная попытка", correct: 2, total: 3 },
          { label: "Повтор № 1", correct: 1, total: 1 }
        ]);
      }
    },
    {
      name: "3) restart, всё верно → 3 из 3; finished",
      run(assert, createTrainer, QUESTIONS) {
        const t = createTrainer(QUESTIONS);
        scenario1(t);
        t.startRetry();
        answer(t, "4");
        t.restart();
        let st = t.getState();
        assert.deepStrictEqual(st.history, []);
        assert.deepStrictEqual(st.dossier, []);
        assert.strictEqual(st.phase, "question");
        assert.strictEqual(st.round.number, 0);
        answer(t, "5");
        answer(t, "4");
        answer(t, "Зачёт");
        st = t.getState();
        assert.strictEqual(st.phase, "finished");
        assert.deepStrictEqual(st.roundResult, { correct: 3, total: 3 });
        assert.deepStrictEqual(st.history, [{ label: "Основная попытка", correct: 3, total: 3 }]);
      }
    },
    {
      name: "4) 2/3, повтор «3», затем «4» → история 2/3, Повтор № 1 — 0/1, Повтор № 2 — 1/1",
      run(assert, createTrainer, QUESTIONS) {
        const t = createTrainer(QUESTIONS);
        scenario1(t);
        t.startRetry();
        answer(t, "3");
        let st = t.getState();
        assert.strictEqual(st.phase, "roundResult");
        assert.deepStrictEqual(st.roundResult, { correct: 0, total: 1 });
        assert.strictEqual(st.canRetry, true);
        t.startRetry();
        st = t.getState();
        assert.strictEqual(st.round.number, 2);
        assert.strictEqual(st.question.id, 2);
        answer(t, "4");
        st = t.getState();
        assert.strictEqual(st.phase, "finished");
        assert.deepStrictEqual(st.history, [
          { label: "Основная попытка", correct: 2, total: 3 },
          { label: "Повтор № 1", correct: 0, total: 1 },
          { label: "Повтор № 2", correct: 1, total: 1 }
        ]);
      }
    },
    {
      name: "5) confirm без выбора не меняет состояние; двойной confirm не засчитывает вопрос дважды",
      run(assert, createTrainer, QUESTIONS) {
        const t = createTrainer(QUESTIONS);
        const before = JSON.stringify(t.getState());
        t.confirm();
        t.next(); // next вне фазы feedback тоже ничего не делает
        t.startRetry();
        assert.strictEqual(JSON.stringify(t.getState()), before);

        t.select(1);
        t.confirm();
        const afterFirst = JSON.stringify(t.getState());
        t.confirm();
        t.select(0); // после confirm выбор не меняется
        assert.strictEqual(JSON.stringify(t.getState()), afterFirst);
        assert.strictEqual(t.getState().selected, 1);
        t.next();
        answer(t, "4");
        answer(t, "Зачёт");
        const st = t.getState();
        assert.deepStrictEqual(st.roundResult, { correct: 3, total: 3 });
        assert.strictEqual(st.history.length, 1);
      }
    },
    {
      name: "6) diagnosis соответствует выбранному неверному варианту; при верном — null",
      run(assert, createTrainer, QUESTIONS) {
        const t = createTrainer(QUESTIONS);
        t.select(0); // «3»
        t.confirm();
        let fb = t.getState().feedback;
        assert.strictEqual(fb.isCorrect, false);
        assert.strictEqual(fb.correctOption, 1);
        assert.strictEqual(fb.diagnosis, QUESTIONS[0].diagnoses[0]);
        assert.strictEqual(fb.explanation, QUESTIONS[0].explanation);

        const t2 = createTrainer(QUESTIONS);
        t2.select(2); // «6»
        t2.confirm();
        assert.strictEqual(t2.getState().feedback.diagnosis, QUESTIONS[0].diagnoses[2]);

        t.next();
        t.select(1); // «3» сигнала
        t.confirm();
        assert.strictEqual(t.getState().feedback.diagnosis, QUESTIONS[1].diagnoses[1]);
        t.next();
        t.select(1); // «Незачёт»
        t.confirm();
        assert.strictEqual(t.getState().feedback.diagnosis, QUESTIONS[2].diagnoses[1]);

        const t3 = createTrainer(QUESTIONS);
        t3.select(1); // «5» — верно
        t3.confirm();
        fb = t3.getState().feedback;
        assert.strictEqual(fb.isCorrect, true);
        assert.strictEqual(fb.diagnosis, null);
      }
    },
    {
      name: "7) dossier: после сценария 1 «Циклы» = needsReview, после сценария 2 — solved",
      run(assert, createTrainer, QUESTIONS) {
        const t = createTrainer(QUESTIONS);
        assert.deepStrictEqual(t.getState().dossier, []);
        scenario1(t);
        let st = t.getState();
        assert.strictEqual(topicStatus(st, "Циклы"), "needsReview");
        assert.strictEqual(topicStatus(st, "Переменные"), "solved");
        assert.strictEqual(topicStatus(st, "Условия"), "solved");
        t.startRetry();
        answer(t, "4");
        st = t.getState();
        assert.strictEqual(topicStatus(st, "Циклы"), "solved");
        assert.deepStrictEqual(st.dossier.map((d) => d.topic), ["Переменные", "Циклы", "Условия"]);
      }
    }
  ];
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { TEST_CASES };
}
