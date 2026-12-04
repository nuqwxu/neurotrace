/*
 * Общие сценарии проверки — запускаются в Node (tests/run.js) и в браузере (tests.html).
 * Каждый кейс: run(assert, env), где env = { bank, createEngine, Analyzer, Story, PyRun, Levels }.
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
      name: "Сбор улик: 9 задач — сначала три из первого задания (переменные, циклы, условия), правильный ответ не раскрывается",
      run(assert, env) {
        const e = newEngine(env);
        assert.strictEqual(e.getState().phase, "idle");
        e.start();
        const st = e.getState();
        assert.strictEqual(st.phase, "question");
        assert.strictEqual(st.round.type, "evidence");
        assert.strictEqual(st.round.label, "Сбор улик");
        assert.strictEqual(st.round.total, 9);
        assert.strictEqual(st.question.correct, undefined, "correct скрыт");
        assert.strictEqual(st.question.diagnoses, undefined, "диагнозы скрыты");
        const seen = playRound(env, e, []);
        assert.deepStrictEqual(seen, ["v1", "l1", "c1", "v2", "l2", "c2", "a1", "a2", "f1"]);
        // Первые три — дословно из первого задания
        const first = seen.slice(0, 3).map((id) => byId(env.bank, id));
        assert.deepStrictEqual(first.map((q) => q.text), [
          "x = 3, затем x = x + 2. Чему равно x?",
          "Сколько раз прозвучит сигнал по команде «повторить 4 раза: подать сигнал»?",
          "Зачёт дают при балле ≥ 70. Что получит ученик с 70 баллами?"
        ]);
        assert.deepStrictEqual(first.map((q) => [q.options, q.correct]), [[["3", "5", "6"], 1], [["1", "3", "4"], 2], [["Зачёт", "Незачёт"], 0]]);
      }
    },
    {
      name: "Дело: 9 улик (первые три — из первого задания) + выезд дрона, всего не больше 10 шагов",
      run(assert, env) {
        const ops = env.Levels.LIST.filter((l) => env.bank.CASE_OPS.indexOf(l.id) !== -1).map((l) => ({ id: l.id, topic: l.topic }));
        assert.strictEqual(ops.length, env.bank.CASE_OPS.length, "все выезды дела существуют");
        const e = env.createEngine(env.bank, { now: () => 0, ops });
        e.start();
        const st = e.getState();
        assert.strictEqual(st.round.qTotal, 9);
        assert.ok(st.round.total <= 10, "шагов: " + st.round.total);
        const order = [];
        let guard = 50;
        while (guard-- && (e.getState().phase === "question" || e.getState().phase === "operation")) {
          const s2 = e.getState();
          if (s2.phase === "question") { order.push(s2.question.id); e.select(byId(env.bank, s2.question.id).correct); e.confirm(); }
          else { order.push(s2.operation.id); e.opRun({ ok: true }); e.proceed(); }
        }
        assert.deepStrictEqual(order, ["v1", "l1", "c1", "v2", "l2", "op_loops", "c2", "a1", "a2", "f1"]);
      }
    },
    {
      name: "Операции обязательны: после последней задачи темы — программа; без успешного запуска дальше нельзя",
      run(assert, env) {
        const ops = env.Levels.LIST.map((l) => ({ id: l.id, topic: l.topic }));
        const e = env.createEngine(env.bank, { now: () => 0, ops });
        e.start();
        const order = [];
        let guard = 100;
        while (guard-- && (e.getState().phase === "question" || e.getState().phase === "operation")) {
          const st = e.getState();
          if (st.phase === "question") {
            const q = byId(env.bank, st.question.id);
            order.push(q.id);
            e.select(q.id === "v1" ? wrongIndex(q) : q.correct);
            e.confirm();
            continue;
          }
          order.push(st.operation.id);
          assert.strictEqual(st.question, null);
          e.proceed();
          assert.strictEqual(e.getState().operation.id, st.operation.id, "без решения дальше нельзя");
          if (st.operation.id === "op_loops") {
            e.opRun({ ok: false, misconception: "off_by_one" });
            e.opRun({ ok: false, misconception: "loop_once" });
          }
          e.opRun({ ok: true });
          e.proceed();
        }
        assert.deepStrictEqual(order, ["v1", "l1", "c1", "v2", "op_vars", "l2", "op_loops", "c2", "op_cond",
          "a1", "a2", "op_arrays", "f1", "op_funcs"]);
        const st = e.getState();
        assert.strictEqual(st.phase, "analysis");
        // Счёт раунда — только по викторине; операции отдельно
        assert.deepStrictEqual([st.lastRound.correct, st.lastRound.total], [8, 9]);
        assert.deepStrictEqual(st.lastRound.ops.map((o) => o.firstTry), [true, false, true, true, true]);
        const loopOp = st.attempts.find((a) => a.qid === "op_loops");
        assert.strictEqual(loopOp.kind, "op");
        assert.strictEqual(loopOp.misconception, "off_by_one", "первый диагноз");
        assert.strictEqual(loopOp.runs, 3);
        const rush = env.Analyzer.scan(st.attempts, env.bank).find((p) => p.kind === "rush");
        assert.ok(!rush || rush.evidence.indexOf("op_loops") === -1, "запуски программы не считаются поспешными ответами");
        // В повторное расследование операции не попадают
        skipAutopsy(e);
        assert.strictEqual(e.getState().phase, "question");
        assert.deepStrictEqual(playRound(env, e, []), ["v1", "v3"]);
      }
    },
    {
      name: "Подсказки в операции: три уровня по очереди, заготовка — после неудачного запуска; пропуск — только после всех трёх",
      run(assert, env) {
        env.Levels.LIST.forEach((l) => {
          assert.strictEqual(l.hints.length, 3, l.id + ": три подсказки");
          assert.ok(l.hints[2].indexOf("___") !== -1, l.id + ": заготовка с пропусками");
          assert.ok(!env.Levels.runAll(l, l.hints[2], env.Levels.rng(1)).ok, l.id + ": заготовка сама не решает задачу");
        });
        const ops = env.Levels.LIST.map((l) => ({ id: l.id, topic: l.topic }));
        const e = env.createEngine(env.bank, { now: () => 0, ops });
        e.start();
        ["v1", "l1", "c1", "v2"].forEach((id) => { e.select(byId(env.bank, id).correct); e.confirm(); });
        assert.strictEqual(e.getState().phase, "operation");
        e.useHint();
        e.useHint();
        e.useHint(); // заготовка ещё закрыта
        assert.strictEqual(e.getState().operation.hintLevel, 2);
        e.opRun({ ok: false });
        e.useHint();
        assert.strictEqual(e.getState().operation.hintLevel, 3);
        e.useHint();
        assert.strictEqual(e.getState().operation.hintLevel, 3, "не больше трёх");
        e.opRun({ ok: true });
        e.proceed();
        const att = e.getState().attempts.find((a) => a.kind === "op");
        assert.strictEqual(att.hintLevel, 3);
        // Пропуск: только после всех трёх подсказок
        ["l2"].forEach((id) => { e.select(byId(env.bank, id).correct); e.confirm(); });
        assert.strictEqual(e.getState().operation.id, "op_loops");
        e.opSkip();
        assert.strictEqual(e.getState().operation.id, "op_loops", "без подсказок пропустить нельзя");
        e.useHint(); e.useHint(); e.opRun({ ok: false, misconception: "off_by_one" }); e.useHint();
        e.opSkip();
        assert.strictEqual(e.getState().phase, "question", "после трёх подсказок пропуск работает");
        const skipped = e.getState().attempts.find((a) => a.qid === "op_loops");
        assert.ok(skipped.skipped && !skipped.correct, "пропуск не засчитывается как верно");
        assert.strictEqual(skipped.misconception, "off_by_one");
        // Освоение: верная операция с подсказкой 1 даёт больше, чем с заготовкой
        const m = (lvl) => env.Analyzer.mastery([{ qid: "op_vars", topic: "vars", kind: "op", correct: true, hintLevel: lvl }], env.bank)
          .find((t) => t.topic === "vars").mastery;
        assert.ok(m(0) > m(1) && m(1) > m(2) && m(2) > m(3), [m(0), m(1), m(2), m(3)].join(" "));
      }
    },
    {
      name: "Всё верно → анализ 9/9 → дело закрыто без разбора",
      run(assert, env) {
        const e = newEngine(env);
        e.start();
        playRound(env, e, []);
        let st = e.getState();
        assert.strictEqual(st.phase, "analysis");
        assert.strictEqual(st.lastRound.correct, 9);
        assert.strictEqual(st.nextPlan, null);
        e.proceed();
        st = e.getState();
        assert.strictEqual(st.phase, "closed");
        assert.deepStrictEqual(st.rounds.map((r) => [r.label, r.correct, r.total]), [["Сбор улик", 9, 9]]);
      }
    },
    {
      name: "Разбор идёт только по ошибкам; повтор = ошибки + по одному новому заданию на слабую тему",
      run(assert, env) {
        const e = newEngine(env);
        e.start();
        playRound(env, e, ["v1", "l2"]);
        let st = e.getState();
        assert.strictEqual(st.lastRound.correct, 7);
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
          ["8/9", "0/2", "2/3", "1/1"]);
      }
    },
    {
      name: "Экспресс-дело: 3 задачи из первого задания по порядку + необязательный выезд в конце; «5», «3», «Зачёт» → 2 из 3, повтор — только вопрос о сигналах",
      run(assert, env) {
        const ops = env.bank.CASE_OPS.map((id) => ({ id, topic: env.Levels.byId(id).topic }));
        const c = clock();
        const e = env.createEngine(env.bank, { now: c, ops });
        e.start({ express: true });
        let st = e.getState();
        assert.strictEqual(st.mode, "express");
        assert.strictEqual(st.round.label, "Экспресс-дело");
        assert.strictEqual(st.round.qTotal, 3, "3 вопроса");
        assert.strictEqual(st.round.opTotal, 1, "и один выезд");
        const answers = { v1: "5", l1: "3", c1: "Зачёт" };
        const order = [];
        while (e.getState().phase === "question") {
          const q = e.getState().question;
          order.push(q.id);
          e.select(q.options.indexOf(answers[q.id]));
          e.confirm();
        }
        assert.deepStrictEqual(order, ["v1", "l1", "c1"]);
        st = e.getState();
        assert.strictEqual(st.phase, "operation", "выезд — в конце");
        assert.ok(st.operation.canSkip && st.operation.optional, "выезд можно пропустить сразу, без подсказок");
        assert.strictEqual(st.operation.hintLevel, 0);
        e.opSkip();
        st = e.getState();
        assert.strictEqual(st.phase, "analysis");
        assert.strictEqual(st.lastRound.correct, 2);
        assert.strictEqual(st.lastRound.total, 3, "выезд не входит в счёт вопросов");
        assert.strictEqual(st.lastRound.ops.length, 1);
        assert.ok(st.lastRound.ops[0].skipped);
        assert.deepStrictEqual(st.nextPlan, { repeat: 1, fresh: 0, total: 1 }, "повтор только ошибок, без новых заданий");
        e.proceed(); // без разбора — сразу повтор
        st = e.getState();
        assert.strictEqual(st.phase, "question");
        assert.strictEqual(st.round.label, "Повтор № 1");
        assert.strictEqual(st.round.total, 1, "в повторе нет выезда");
        assert.strictEqual(st.question.id, "l1");
        // В полном деле пропуск по-прежнему только после всех подсказок
        const full = env.createEngine(env.bank, { now: c, ops });
        full.start();
        while (full.getState().phase === "question") { const q = byId(env.bank, full.getState().question.id); full.select(q.correct); full.confirm(); }
        assert.strictEqual(full.getState().phase, "operation");
        assert.ok(!full.getState().operation.canSkip);
        full.opSkip();
        assert.strictEqual(full.getState().phase, "operation", "без подсказок пропустить нельзя");
      }
    },
    {
      name: "Экспресс-дело: история раундов как в задании — 2/3, повтор 0/1, повтор 1/1 → закрыто; всё верно → 3/3 и закрыто",
      run(assert, env) {
        const e = newEngine(env);
        e.start({ express: true });
        playRound(env, e, ["l1"]);
        e.proceed();
        playRound(env, e, ["l1"]);            // снова «3» — ошибка остаётся
        let st = e.getState();
        assert.strictEqual(st.lastRound.correct, 0);
        e.proceed();
        assert.strictEqual(e.getState().question.id, "l1");
        playRound(env, e, []);                // «4»
        e.proceed();
        st = e.getState();
        assert.strictEqual(st.phase, "closed");
        assert.deepStrictEqual(st.rounds.map((r) => [r.label, r.correct, r.total]),
          [["Экспресс-дело", 2, 3], ["Повтор № 1", 0, 1], ["Повтор № 2", 1, 1]]);

        const e2 = newEngine(env);
        e2.start({ express: true });
        playRound(env, e2, []);
        assert.strictEqual(e2.getState().lastRound.correct, 3);
        e2.proceed();
        assert.strictEqual(e2.getState().phase, "closed");
        // Режим сохраняется и после восстановления; следующее обычное дело — снова полное
        const e3 = env.createEngine(env.bank, { saved: e.exportState() });
        assert.strictEqual(e3.getState().mode, "express");
        e3.start();
        assert.strictEqual(e3.getState().mode, "full");
        assert.ok(e3.getState().round.total > 3);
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
      name: "Сюжет: доска подозреваемых не выдаёт правильность до анализа; ошибка → версия не сходится, исправление → проверена; финал называет убийцу",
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
        const fin = S.finale(e.getState(), env.bank);
        assert.ok(fin.indexOf("1 ложную версию") !== -1, fin);
        assert.ok(fin.indexOf(S.KILLER) !== -1, "финал называет убийцу");
      }
    },
    {
      name: "Интерпретатор: переменные, условия, циклы, функции, списки — как в Python",
      run(assert, env) {
        const out = (src) => env.PyRun.runAll(src).output.join("|");
        assert.strictEqual(out("x = 3\nx = x + 2\nprint(x)"), "5");
        assert.strictEqual(out("s = 0\nfor i in range(1, 4):\n    s += i\nprint(s)"), "6");
        assert.strictEqual(out("x = 1\nwhile x < 20:\n    x = x * 2\nprint(x)"), "32");
        assert.strictEqual(out("def f(x):\n    if x > 0:\n        return x\n    return -x\nprint(f(-4) + f(3))"), "7");
        assert.strictEqual(out("t = 25\nif t > 30:\n    print('a')\nelif t > 20:\n    print('b')\nelse:\n    print('c')"), "b");
        assert.strictEqual(out("a = [1, 2, 3, 4]\na[0] = a[3]\nb = []\nb.append(len(a))\nprint(a, b, 7 // 2, -7 % 3)"), "[4, 2, 3, 4] [4] 3 2");
        assert.strictEqual(out("for i in range(10):\n    if i == 3:\n        break\n    if i == 1:\n        continue\n    print(i)"), "0|2");
      }
    },
    {
      name: "Интерпретатор: понятные ошибки с номером строки и защита от бесконечного цикла",
      run(assert, env) {
        const err = (src) => {
          try { env.PyRun.runAll(src); } catch (e) { return [e.line, e.message]; }
          return null;
        };
        let e = err("x = 1\nprint(y)");
        assert.strictEqual(e[0], 2);
        assert.ok(e[1].indexOf("«y» не определено") !== -1);
        e = err("if x = 3:\n    pass");
        assert.ok(e[1].indexOf("==") !== -1, "подсказка про ==");
        e = err("for i in range(3)\n    print(i)");
        assert.ok(e[1].indexOf("двоеточие") !== -1);
        e = err("x = 0\nwhile x < 5:\n    print(x)");
        assert.ok(e[1].indexOf("бесконечный цикл") !== -1);
        e = err("a = [1]\nprint(a[3])");
        assert.ok(e[1].indexOf("Индекс 3") !== -1);
      }
    },
    {
      name: "Полевые операции: эталонные решения проходят при любой раскладке, стартовый код — нет",
      run(assert, env) {
        const L = env.Levels;
        assert.strictEqual(L.LIST.length, 5);
        assert.deepStrictEqual(L.LIST.map((l) => l.topic), env.bank.TOPICS.map((t) => t.id), "по одной операции на тему");
        L.LIST.forEach((level) => {
          for (let seed = 1; seed <= 25; seed++) {
            const r = L.runAll(level, level.solution, L.rng(seed));
            assert.ok(r.ok, level.id + " seed " + seed + ": " + r.message);
          }
          assert.ok(!L.runAll(level, level.starter, L.rng(3)).ok, level.id + ": стартовый код не должен проходить");
        });
      }
    },
    {
      name: "Полевые операции: типичные ошибки в коде получают диагноз из каталога заблуждений",
      run(assert, env) {
        const L = env.Levels;
        const lv = (id) => L.LIST.find((x) => x.id === id);
        const mis = (id, src, seed) => {
          const r = L.runAll(lv(id), src, L.rng(seed || 3));
          assert.ok(!r.ok, id + " должен провалиться");
          return r.diagnosis && r.diagnosis.misconception;
        };
        assert.strictEqual(mis("op_loops", "for i in range(7):\n    move(RIGHT)\n    ring()"), "off_by_one");
        assert.strictEqual(mis("op_loops", "for i in range(8):\n    move(RIGHT)\nring()"), "loop_once");
        assert.strictEqual(mis("op_vars", "n = read()\ncode = n * 2\nfor i in range(4):\n    move(RIGHT)\nunlock(code)"), "step_order");
        assert.strictEqual(mis("op_cond", "for i in range(8):\n    fix()\n    if i < 7:\n        move(RIGHT)"), "else_both");
        assert.strictEqual(mis("op_funcs", "def row():\n    for i in range(5):\n        fix()\n        move(RIGHT)\nrow()"), "off_by_one");
        // Захардкоженный код ломается на другой раскладке
        const hard = "boxes = shelf()\nfor i in range(" + L.runAll(lv("op_arrays"), lv("op_arrays").solution, L.rng(1)).world.flags.best + "):\n    move(RIGHT)\ncollect()";
        const results = [1, 2, 3, 4, 5, 6].map((sd) => L.runAll(lv("op_arrays"), hard, L.rng(sd)).ok);
        assert.ok(results.indexOf(false) !== -1, "жёстко заданный индекс не проходит все раскладки");
        // Условие уровня 3: не больше 5 строк
        const long = Array.from({ length: 8 }, () => "move(RIGHT)\nring()").join("\n");
        const r = L.runAll(lv("op_loops"), long, L.rng(1));
        assert.ok(!r.ok && r.message.indexOf("не больше 5") !== -1);
      }
    },
    {
      name: "Наглядный показ: код каждого вопроса проигрывается по шагам и сходится с проверенной базой",
      run(assert, env) {
        env.bank.QUESTIONS.forEach((q) => {
          const b = env.Viz.build(q.code);
          assert.ok(b && b.frames.length >= 2, q.id + ": показ собран");
          const n = q.code.split("\n").length;
          b.frames.forEach((f) => assert.ok(f.line >= 1 && f.line <= n && f.after, q.id + ": шаг в пределах кода"));
          // Последний шаг показывает весь вывод программы
          assert.strictEqual(b.frames[b.frames.length - 1].after.out, b.output.length, q.id + ": весь вывод показан");
          // Где программа печатает одно значение, оно совпадает с верным вариантом из базы
          if (q.text === "Что напечатает программа?" && b.output.length === 1) {
            assert.strictEqual(b.output[0], q.options[q.correct], q.id + ": вывод = верный ответ");
          }
        });
        // Функция без return: локальная переменная видна внутри вызова
        const f3 = env.Viz.build(env.bank.QUESTIONS.find((q) => q.id === "f3").code);
        assert.ok(f3.frames.some((f) => f.after.frames.some((fr) => fr.vars.some(([k, v]) => k === "n" && v === 6))));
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
        const e3 = env.createEngine(env.bank, { saved: { v: 2, phase: "question", round: { queue: ["zz"] } } });
        assert.strictEqual(e3.getState().phase, "idle");
      }
    }
  ];
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { TEST_CASES };
}
