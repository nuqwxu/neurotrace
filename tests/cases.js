/*
 * Общие сценарии проверки — запускаются в Node (tests/run.js) и в браузере (tests.html).
 * Каждый кейс: run(assert, env), где env = { bank, createEngine, Analyzer }.
 */
const TEST_CASES = (function () {
  // Часы, которые двигает тест: время ответа измеряется детерминированно.
  function clock() {
    let t = 1000;
    const fn = () => t;
    fn.tick = (ms) => { t += ms; };
    return fn;
  }

  function byId(bank, id) {
    return bank.QUESTIONS.find((q) => q.id === id);
  }

  function wrongIndex(q) {
    return q.correct === 0 ? 1 : 0;
  }

  // Пройти текущий раунд: wrongIds — задачи, на которые ответить неверно.
  function playRound(env, e, wrongIds, opts) {
    opts = opts || {};
    const seen = [];
    while (e.getState().phase === "question") {
      const st = e.getState();
      const q = byId(env.bank, st.question.id);
      seen.push(q.id);
      if (opts.tick) e._clock.tick(opts.tick);
      e.select(wrongIds.indexOf(q.id) !== -1 ? wrongIndex(q) : q.correct);
      e.confirm();
    }
    return seen;
  }

  function newEngine(env) {
    const c = clock();
    const e = env.createEngine(env.bank, { now: c });
    e._clock = c;
    return e;
  }

  // Пройти разбор до нового раунда.
  function skipAutopsy(e) {
    e.proceed(); // analysis → autopsy
    let guard = 50;
    while (e.getState().phase === "autopsy" && guard--) e.proceed();
  }

  return [
    {
      name: "База: 5 тем × 4 задачи, у каждой задачи есть сюжет, у темы — место, у неверного варианта — диагноз и шаг",
      run(assert, env) {
        const { QUESTIONS, TOPICS, MISCONCEPTIONS } = env.bank;
        assert.strictEqual(QUESTIONS.length, 20);
        TOPICS.forEach((t) => assert.strictEqual(QUESTIONS.filter((q) => q.topic === t.id).length, 4, t.id));
        TOPICS.forEach((t) => assert.ok(env.bank.LOCATIONS[t.id] && env.bank.LOCATIONS[t.id].place, "место " + t.id));
        const ids = QUESTIONS.map((q) => q.id);
        assert.strictEqual(new Set(ids).size, ids.length, "уникальные id");
        QUESTIONS.forEach((q) => {
          assert.ok(q.correct >= 0 && q.correct < q.options.length, "correct " + q.id);
          assert.ok(q.trace.length >= 2 && q.hint && q.explanation, "разбор " + q.id);
          assert.ok(q.story, "сюжет " + q.id);
          q.options.forEach((_, i) => {
            if (i === q.correct) return;
            const d = q.diagnoses[i];
            assert.ok(d, "диагноз " + q.id + "/" + i);
            assert.ok(MISCONCEPTIONS[d.misconception], "заблуждение " + d.misconception);
            assert.ok(d.failedStep >= 0 && d.failedStep < q.trace.length, "шаг " + q.id + "/" + i);
          });
        });
      }
    },
    {
      name: "Сбор улик: 10 задач, по 2 на тему, темы чередуются, правильный ответ не раскрывается",
      run(assert, env) {
        const e = newEngine(env);
        assert.strictEqual(e.getState().phase, "idle");
        e.start();
        const st = e.getState();
        assert.strictEqual(st.phase, "question");
        assert.strictEqual(st.round.type, "evidence");
        assert.strictEqual(st.round.label, "Сбор улик");
        assert.strictEqual(st.round.total, 10);
        assert.strictEqual(st.question.correct, undefined, "correct скрыт");
        assert.strictEqual(st.question.diagnoses, undefined, "диагнозы скрыты");
        const seen = playRound(env, e, []);
        assert.deepStrictEqual(seen, ["v1", "l1", "c1", "a1", "f1", "v2", "l2", "c2", "a2", "f2"]);
      }
    },
    {
      name: "Всё верно → анализ 10/10 → дело закрыто без разбора",
      run(assert, env) {
        const e = newEngine(env);
        e.start();
        playRound(env, e, []);
        let st = e.getState();
        assert.strictEqual(st.phase, "analysis");
        assert.strictEqual(st.lastRound.correct, 10);
        assert.strictEqual(st.nextPlan, null);
        e.proceed();
        st = e.getState();
        assert.strictEqual(st.phase, "closed");
        assert.deepStrictEqual(st.rounds.map((r) => [r.label, r.correct, r.total]), [["Сбор улик", 10, 10]]);
      }
    },
    {
      name: "Разбор идёт только по ошибкам; повтор = ошибки + по одному новому заданию на слабую тему",
      run(assert, env) {
        const e = newEngine(env);
        e.start();
        playRound(env, e, ["v1", "l2"]);
        let st = e.getState();
        assert.strictEqual(st.lastRound.correct, 8);
        assert.deepStrictEqual(st.lastRound.wrong, ["v1", "l2"]);
        assert.deepStrictEqual(st.nextPlan, { repeat: 2, fresh: 2, total: 4 });
        e.proceed();
        st = e.getState();
        assert.strictEqual(st.phase, "autopsy");
        assert.strictEqual(st.autopsy.total, 2);
        assert.strictEqual(st.autopsy.question.id, "v1");
        assert.strictEqual(st.autopsy.correctOption, 1);
        e.proceed();
        assert.strictEqual(e.getState().autopsy.question.id, "l2");
        e.proceed();
        st = e.getState();
        assert.strictEqual(st.phase, "question");
        assert.strictEqual(st.round.type, "reinvestigation");
        assert.strictEqual(st.round.label, "Повторное расследование № 1");
        const seen = [];
        while (e.getState().phase === "question") {
          const q = e.getState().question;
          seen.push([q.id, q.isRepeat, q.isFresh]);
          e.select(byId(env.bank, q.id).correct);
          e.confirm();
        }
        // Верно решённые задачи не повторяются; новое задание — сразу после ошибки по теме
        assert.deepStrictEqual(seen, [["v1", true, false], ["v3", false, true], ["l2", true, false], ["l3", false, true]]);
        assert.strictEqual(e.getState().phase, "analysis");
        e.proceed();
        assert.strictEqual(e.getState().phase, "closed");
      }
    },
    {
      name: "Снова ошибся — задача остаётся в следующем раунде; новые задания темы заканчиваются",
      run(assert, env) {
        const e = newEngine(env);
        e.start();
        playRound(env, e, ["v1"]);
        skipAutopsy(e);
        playRound(env, e, ["v1", "v3"]); // повтор 1: v1 снова неверно, новое v3 тоже
        let st = e.getState();
        assert.deepStrictEqual(st.lastRound.wrong, ["v1", "v3"]);
        skipAutopsy(e);
        st = e.getState();
        assert.strictEqual(st.round.label, "Повторное расследование № 2");
        const seen = playRound(env, e, ["v4"]); // v4 — последнее неиспользованное задание темы
        assert.deepStrictEqual(seen, ["v1", "v3", "v4"]);
        skipAutopsy(e);
        // Новых заданий по теме больше нет — повторяется только ошибка
        const seen3 = playRound(env, e, []);
        assert.deepStrictEqual(seen3, ["v4"]);
        e.proceed();
        st = e.getState();
        assert.strictEqual(st.phase, "closed");
        assert.deepStrictEqual(st.rounds.map((r) => r.correct + "/" + r.total),
          ["9/10", "0/2", "2/3", "1/1"]);
      }
    },
    {
      name: "confirm без выбора ничего не делает; ответ засчитывается один раз",
      run(assert, env) {
        const e = newEngine(env);
        e.start();
        const before = JSON.stringify(e.getState());
        e.confirm();
        e.proceed(); // вне analysis/autopsy — тоже ничего
        assert.strictEqual(JSON.stringify(e.getState()), before);
        e.select(1);
        e.confirm();
        e.confirm(); // вторая задача ещё без выбора
        const st = e.getState();
        assert.strictEqual(st.attempts.length, 1);
        assert.strictEqual(st.round.index, 1);
        assert.strictEqual(st.selected, null);
      }
    },
    {
      name: "Поведение: время ответа, смены выбора, «сомнение» и подсказка фиксируются",
      run(assert, env) {
        const e = newEngine(env);
        e.start();
        e._clock.tick(4200);
        e.select(1); // верный для v1
        e.select(0); // сменил на неверный
        e.useHint();
        assert.ok(e.getState().question.hint, "подсказка видна после useHint");
        e.confirm();
        const a = e.getState().attempts[0];
        assert.strictEqual(a.timeMs, 4200);
        assert.strictEqual(a.changes, 1);
        assert.strictEqual(a.sawCorrect, true);
        assert.strictEqual(a.hintUsed, true);
        assert.strictEqual(a.misconception, "assign_no_change");
        assert.strictEqual(e.getState().question.hint, null, "подсказка следующей задачи закрыта");
      }
    },
    {
      name: "TRACE SCANNER: сквозное заблуждение, сомнение, поспешность и корневая причина",
      run(assert, env) {
        const A = env.Analyzer;
        const mk = (qid, topic, misconception, extra) =>
          Object.assign({ qid, topic, correct: false, misconception, round: 0, timeMs: 20000, sawCorrect: false, hintUsed: false }, extra || {});
        const attempts = [
          mk("v3", "vars", "swap_illusion", { timeMs: 3000 }),
          mk("a4", "arrays", "swap_illusion", { timeMs: 2000 }),
          mk("l1", "loops", "off_by_one", { sawCorrect: true }),
          { qid: "c1", topic: "cond", correct: true, round: 0, timeMs: 8000 }
        ];
        const p = A.scan(attempts, env.bank);
        const kinds = p.map((x) => x.kind);
        assert.ok(kinds.indexOf("cross") !== -1, "сквозной паттерн");
        assert.deepStrictEqual(p.find((x) => x.kind === "cross").evidence, ["v3", "a4"]);
        assert.ok(kinds.indexOf("doubt") !== -1, "сомнение");
        assert.ok(kinds.indexOf("rush") !== -1, "поспешность");
        const root = p.find((x) => x.kind === "root");
        assert.ok(root && root.text.indexOf("«Циклы»") !== -1, "корневая причина: массивы ← циклы");
        // Без ошибок — без паттернов
        assert.deepStrictEqual(A.scan([attempts[3]], env.bank), []);
      }
    },
    {
      name: "MASTERY TRACKER: 2 верных = 75% (освоено), ошибка откатывает, подсказка даёт меньше",
      run(assert, env) {
        const A = env.Analyzer;
        const ok = (hint) => ({ topic: "vars", correct: true, hintUsed: !!hint });
        const bad = { topic: "vars", correct: false };
        const get = (list) => A.mastery(list, env.bank).find((t) => t.topic === "vars");
        assert.strictEqual(get([]).status, "unseen");
        assert.strictEqual(get([ok(), ok()]).mastery, 75);
        assert.strictEqual(get([ok(), ok()]).status, "mastered");
        assert.strictEqual(get([ok(), ok(), bad]).mastery, 38);
        assert.strictEqual(get([ok(), ok(), bad]).status, "weak");
        assert.strictEqual(get([ok(true)]).mastery, 25);
        const stats = A.misconceptionStats([
          { qid: "v1", correct: false, misconception: "assign_no_change" },
          { qid: "v1", correct: true }
        ], env.bank);
        assert.deepStrictEqual(stats.map((x) => [x.key, x.count, x.resolved]), [["assign_no_change", 1, true]]);
      }
    },
    {
      name: "Сюжет: системы города не выдают правильность до анализа; ошибка → «сбой», исправление → «восстановлена»",
      run(assert, env) {
        const S = env.Story;
        const e = newEngine(env);
        e.start();
        const statuses = () => S.city(e.getState(), env.bank).map((c) => c.topic + ":" + c.status).join(" ");
        // Ответили неверно на первую улику — во время раунда статус не меняется
        e.select(0);
        e.confirm();
        assert.ok(statuses().split(" ").every((x) => x.endsWith(":unchecked")), "во время раунда всё «не проверено»");
        playRound(env, e, []);
        let city = S.city(e.getState(), env.bank);
        assert.strictEqual(city.find((c) => c.topic === "vars").status, "broken");
        assert.strictEqual(S.restoredCount(e.getState(), env.bank), 4);
        assert.ok(S.ada(e.getState(), env.Analyzer.scan(e.getState().attempts, env.bank), env.bank).indexOf("4 из 5") !== -1);
        skipAutopsy(e);
        playRound(env, e, []);
        assert.strictEqual(S.restoredCount(e.getState(), env.bank), 5);
        e.proceed();
        assert.ok(S.finale(e.getState(), env.bank).indexOf("1 заблуждение") !== -1);
      }
    },
    {
      name: "Сохранение: exportState → новый движок продолжает с той же задачи",
      run(assert, env) {
        const e = newEngine(env);
        e.start();
        e.select(0);
        e.confirm();
        e.select(2);
        const saved = JSON.parse(JSON.stringify(e.exportState()));
        const e2 = env.createEngine(env.bank, { now: () => 0, saved });
        const a = e.getState(), b = e2.getState();
        assert.strictEqual(b.phase, "question");
        assert.strictEqual(b.question.id, a.question.id);
        assert.strictEqual(b.selected, 2);
        assert.strictEqual(b.attempts.length, 1);
        // Битое сохранение игнорируется
        const e3 = env.createEngine(env.bank, { saved: { v: 1, phase: "question", round: { queue: ["zz"] } } });
        assert.strictEqual(e3.getState().phase, "idle");
      }
    }
  ];
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { TEST_CASES };
}
