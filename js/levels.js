/*
 * NEUROTRACE — полевые операции: уровни, где игрок пишет код для дрона-криминалиста.
 * Без DOM, работает в браузере и в Node.
 *
 *   Levels.LIST                         — уровни по порядку
 *   Levels.prepare(level, source, rng)  — компиляция + мир + генератор выполнения
 *   Levels.finish(level, run, error)    — итог: { ok, message, diagnosis }
 *   Levels.runAll(level, source, rng)   — выполнить целиком (для тестов)
 *   Levels.rng(seed)                    — детерминированный генератор случайных чисел
 *
 * Раскладка поля случайна при каждом запуске: решение должно работать
 * для любой раскладки, а не для одной увиденной.
 */
const Levels = (function () {
  "use strict";

  const PY = typeof PyRun !== "undefined" ? PyRun : require("./pyrun.js").PyRun;

  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const CONSTANTS = { UP: "up", DOWN: "down", LEFT: "left", RIGHT: "right" };
  const MAX_ACTIONS = 400;

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const randInt = (r, a, b) => a + Math.floor(r() * (b - a + 1));

  function shuffle(r, list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function makeWorld(w, h, x, y) {
    const cells = [];
    for (let j = 0; j < h; j++) {
      const row = [];
      for (let i = 0; i < w; i++) row.push({ type: "empty" });
      cells.push(row);
    }
    return { w, h, cells, drone: { x, y }, actions: 0, events: [], flags: {} };
  }

  const at = (world) => world.cells[world.drone.y][world.drone.x];
  const pos = (world) => "(" + world.drone.x + ", " + world.drone.y + ")";

  function countAction(world) {
    world.actions += 1;
    if (world.actions > MAX_ACTIONS) throw new Error("Дрон выполнил больше " + MAX_ACTIONS + " действий — батарея села. Похоже, программа делает лишнюю работу");
  }

  function noArgs(name, args) {
    if (args.length) throw new Error(name + "() вызывается без аргументов: " + name + "()");
  }

  // Команды, общие для всех уровней
  function common(world) {
    return {
      move: {
        action: true,
        fn: (args) => {
          const d = args[0];
          if (typeof d !== "string" || !DIRS[d]) {
            throw new Error("move ждёт направление: move(UP), move(DOWN), move(LEFT) или move(RIGHT)");
          }
          const nx = world.drone.x + DIRS[d][0], ny = world.drone.y + DIRS[d][1];
          if (nx < 0 || ny < 0 || nx >= world.w || ny >= world.h) {
            world.flags.hitWall = { x: world.drone.x, y: world.drone.y, dir: d };
            throw new Error("Дрон упёрся в край участка: из клетки " + pos(world) + " нельзя сдвинуться " +
              { up: "вверх", down: "вниз", left: "влево", right: "вправо" }[d]);
          }
          countAction(world);
          world.drone.x = nx;
          world.drone.y = ny;
          return null;
        }
      },
      get_x: { fn: () => world.drone.x },
      get_y: { fn: () => world.drone.y }
    };
  }

  // ───────── Уровни ─────────

  const LIST = [
    {
      id: "op1",
      topic: "vars",
      icon: "🔍",
      title: "Первый выезд",
      place: "Двор банка «Ячейка»",
      story: "Ночной инкассатор обронил улику во дворе банка. Дрон-криминалист Т-9 ждёт твоих команд — он выполняет программу строка за строкой.",
      goal: "Доведи дрона до улики и подбери её командой collect().",
      api: [
        ["move(RIGHT)", "сдвинуться на клетку: UP, DOWN, LEFT, RIGHT"],
        ["collect()", "подобрать улику под дроном"]
      ],
      starter: "# Улика лежит правее и выше дрона.\n# Каждая команда — одна строка. Нажми «Запустить».\nmove(RIGHT)\n",
      hint: "Улика на 3 клетки правее и на 2 клетки выше. move(UP) поднимает дрона на одну клетку.",
      solution: "for i in range(3):\n    move(RIGHT)\nmove(UP)\nmove(UP)\ncollect()\n",
      create() {
        const w = makeWorld(5, 3, 0, 2);
        w.cells[0][3] = { type: "clue" };
        w.flags.clue = { x: 3, y: 0 };
        return w;
      },
      builtins(world) {
        return {
          collect: {
            action: true,
            fn: (args) => {
              noArgs("collect", args);
              const c = at(world);
              if (c.type !== "clue" || c.done) throw new Error("В клетке " + pos(world) + " улики нет — она в клетке (3, 0)");
              countAction(world);
              c.done = true;
              return null;
            }
          }
        };
      },
      check(world) {
        return world.cells[0][3].done
          ? { ok: true, message: "Улика у дрона. Т-9 доставит её в лабораторию." }
          : { ok: false, message: "Программа закончилась, а улика всё ещё лежит на месте." };
      },
      diagnose(world) {
        const d = world.drone, c = world.flags.clue;
        const dist = Math.abs(d.x - c.x) + Math.abs(d.y - c.y);
        if (dist === 1) return { misconception: "off_by_one", text: "Дрон остановился в одной клетке от улики. Пересчитай шаги — частая ошибка «на единицу»." };
        return null;
      }
    },

    {
      id: "op2",
      topic: "vars",
      icon: "🔐",
      title: "Код от сейфа",
      place: "Хранилище банка «Ячейка»",
      story: "Сейф с журналом ночных операций заперт. Код каждую ночь новый: на терминале горит число, а код сейфа — это число × 2 + 1.",
      goal: "Прочитай число с терминала, вычисли код и открой сейф командой unlock(code).",
      api: [
        ["read()", "прочитать число с терминала (дрон стоит на нём)"],
        ["move(RIGHT)", "сдвинуться на клетку"],
        ["unlock(code)", "ввести код в сейф под дроном"]
      ],
      starter: "# Код сейфа = число с терминала × 2 + 1.\n# Число меняется при каждом запуске — его нужно прочитать.\nn = read()\ncode = n\n# дойди до сейфа и введи код: unlock(code)\n",
      hint: "Переменная code должна получить значение n * 2 + 1. Сейф — в 4 клетках правее.",
      solution: "n = read()\ncode = n * 2 + 1\nfor i in range(4):\n    move(RIGHT)\nunlock(code)\n",
      create(r) {
        const w = makeWorld(5, 1, 0, 0);
        const n = randInt(r, 3, 9);
        w.cells[0][0] = { type: "terminal", value: n, shown: false };
        w.cells[0][4] = { type: "vault", open: false };
        w.flags.n = n;
        return w;
      },
      builtins(world) {
        return {
          read: {
            action: true,
            fn: (args) => {
              noArgs("read", args);
              const c = at(world);
              if (c.type !== "terminal") throw new Error("Терминал в клетке (0, 0), а дрон в " + pos(world));
              countAction(world);
              c.shown = true;
              world.flags.readCalled = true;
              return c.value;
            }
          },
          unlock: {
            action: true,
            fn: (args) => {
              const c = at(world);
              if (c.type !== "vault") throw new Error("Сейф в клетке (4, 0), а дрон в " + pos(world));
              if (args.length !== 1) throw new Error("unlock ждёт один аргумент — код: unlock(code)");
              countAction(world);
              world.flags.got = args[0];
              const expected = world.flags.n * 2 + 1;
              if (args[0] !== expected) {
                c.wrong = true;
                throw new Error("Сейф не открылся: введён код " + PY.format(args[0]) + ". Код = число с терминала × 2 + 1");
              }
              c.open = true;
              return null;
            }
          }
        };
      },
      check(world) {
        return world.cells[0][4].open
          ? { ok: true, message: "Сейф открыт, журнал ночных операций у нас. Код сработает при любом числе на терминале." }
          : { ok: false, message: "Программа закончилась, а сейф всё ещё заперт." };
      },
      diagnose(world) {
        const n = world.flags.n, got = world.flags.got;
        if (!world.flags.readCalled && got !== undefined) {
          return { misconception: "assign_no_change", text: "Код введён без чтения терминала. Число меняется при каждом запуске — сохрани его: n = read()." };
        }
        if (got === undefined) return null;
        if (got === n) return { misconception: "assign_no_change", text: "В code осталось само число n. Присвой code новое значение: code = n * 2 + 1." };
        if (got === n * 2) return { misconception: "step_order", text: "Код = n × 2, но не хватает шага «+ 1»." };
        if (got === n * 3 || got === (n + 1) * 2) return { misconception: "op_confusion", text: "Похоже, перепутан порядок действий: сначала умножение n * 2, потом + 1." };
        if (got === n + 2 + 1) return { misconception: "op_confusion", text: "Похоже, умножение на 2 спутано с прибавлением 2." };
        return null;
      }
    },

    {
      id: "op3",
      topic: "loops",
      icon: "🔔",
      title: "Восемь звонков",
      place: "Коридор школы № 7",
      story: "Звонарь Бим сломался, а утром первый урок. Вдоль коридора висят 8 колоколов — нужно проверить каждый.",
      goal: "Позвони в каждый из 8 колоколов: ring(). Условие — не больше 5 строк кода.",
      api: [
        ["move(RIGHT)", "сдвинуться на клетку"],
        ["ring()", "позвонить в колокол под дроном"],
        ["for i in range(n):", "повторить блок n раз"]
      ],
      maxLines: 5,
      starter: "# 8 колоколов справа от дрона. Позвони в каждый: ring().\n# Не больше 5 строк кода — используй цикл.\nmove(RIGHT)\nring()\n",
      hint: "Шаг вправо и звонок повторяются 8 раз. Оба действия — внутри цикла, с отступом 4 пробела.",
      solution: "for i in range(8):\n    move(RIGHT)\n    ring()\n",
      create() {
        const w = makeWorld(9, 1, 0, 0);
        for (let x = 1; x <= 8; x++) w.cells[0][x] = { type: "bell", rung: 0 };
        return w;
      },
      builtins(world) {
        return {
          ring: {
            action: true,
            fn: (args) => {
              noArgs("ring", args);
              const c = at(world);
              if (c.type !== "bell") throw new Error("Под дроном в клетке " + pos(world) + " нет колокола");
              countAction(world);
              c.rung += 1;
              return null;
            }
          }
        };
      },
      check(world, info) {
        const rung = world.cells[0].filter((c) => c.type === "bell" && c.rung > 0).length;
        if (rung < 8) return { ok: false, message: "Прозвучало колоколов: " + rung + " из 8." };
        if (info.lines > 5) return { ok: false, message: "Все 8 колоколов звонят, но в программе " + info.lines + " строк кода, а нужно не больше 5. Сверни повторы в цикл." };
        return { ok: true, message: "Все 8 колоколов в строю. Первый урок начнётся вовремя." };
      },
      diagnose(world, error) {
        const rung = world.cells[0].filter((c) => c.type === "bell" && c.rung > 0).length;
        if (error && world.flags.hitWall && rung === 8) {
          return { misconception: "off_by_one", text: "Все колокола прозвенели, но цикл сделал лишний шаг и дрон упёрся в стену. Повторов нужно ровно 8." };
        }
        if (rung === 7) return { misconception: "off_by_one", text: "Не хватило одного колокола. Проверь число в range — частая ошибка «на единицу»." };
        if (rung === 1) return { misconception: "loop_once", text: "Прозвенел только один колокол. Проверь, что ring() стоит внутри цикла — с отступом." };
        return null;
      }
    },

    {
      id: "op4",
      topic: "cond",
      icon: "🚇",
      title: "Сломанные турникеты",
      place: "Станция метро «Центральная»",
      story: "Часть турникетов пропускает кого попало. Чинить исправные нельзя — дрон их разберёт. Какие сломаны, меняется при каждом запуске.",
      goal: "Пройди 8 турникетов и почини только сломанные: если scan() == \"broken\", вызови fix().",
      api: [
        ["scan()", "вернёт \"ok\" или \"broken\""],
        ["fix()", "починить турникет под дроном"],
        ["if условие:", "выполнить блок, только если условие истинно"]
      ],
      starter: "# Под дроном 8 турникетов. scan() вернёт \"ok\" или \"broken\".\n# Почини только сломанные: fix().\nfor i in range(8):\n    # проверь турникет под дроном\n    if i < 7:\n        move(RIGHT)\n",
      hint: "Внутри цикла перед шагом добавь проверку: if scan() == \"broken\": и под ней, с отступом, fix().",
      solution: "for i in range(8):\n    if scan() == \"broken\":\n        fix()\n    if i < 7:\n        move(RIGHT)\n",
      create(r) {
        const w = makeWorld(8, 1, 0, 0);
        let states;
        do {
          states = Array.from({ length: 8 }, () => (r() < 0.5 ? "broken" : "ok"));
        } while (states.filter((s) => s === "broken").length < 3 || states.filter((s) => s === "ok").length < 3);
        states.forEach((s, x) => { w.cells[0][x] = { type: "gate", state: s }; });
        return w;
      },
      builtins(world) {
        return {
          scan: {
            fn: (args) => {
              noArgs("scan", args);
              const c = at(world);
              return c.state === "fixed" ? "ok" : c.state === "damaged" ? "broken" : c.state;
            }
          },
          fix: {
            action: true,
            fn: (args) => {
              noArgs("fix", args);
              const c = at(world);
              countAction(world);
              if (c.state === "ok") {
                c.state = "damaged";
                world.flags.damaged = (world.flags.damaged || 0) + 1;
                throw new Error("Дрон разобрал исправный турникет в клетке " + pos(world) + "! Чинить нужно только сломанные");
              }
              if (c.state === "broken") c.state = "fixed";
              return null;
            }
          }
        };
      },
      check(world) {
        const left = world.cells[0].filter((c) => c.state === "broken").length;
        return left === 0
          ? { ok: true, message: "Все сломанные турникеты починены, исправные не тронуты. Программа сработает при любой раскладке." }
          : { ok: false, message: "Осталось сломанных турникетов: " + left + "." };
      },
      diagnose(world) {
        const cells = world.cells[0];
        if (world.flags.damaged) {
          return { misconception: "else_both", text: "fix() сработал на исправном турникете. Похоже, починка выполняется без проверки или не в той ветке условия." };
        }
        const broken = cells.map((c, i) => (c.state === "broken" ? i : -1)).filter((i) => i >= 0);
        if (broken.length === 1 && broken[0] === 7) {
          return { misconception: "off_by_one", text: "Не проверен только последний турникет. Посмотри, сколько раз выполняется цикл." };
        }
        if (broken.length && cells.every((c) => c.state !== "fixed")) {
          return { misconception: null, text: "Ни один турникет не починен. Проверь условие: сравнение пишется через ==, а строка — точно \"broken\"." };
        }
        return null;
      }
    },

    {
      id: "op5",
      topic: "arrays",
      icon: "📦",
      title: "Самая тяжёлая коробка",
      place: "Архив вещдоков",
      story: "В одной из шести коробок спрятан главный вещдок — она самая тяжёлая. Брать можно только одну: архивариус Лев следит строго. Веса меняются при каждом запуске.",
      goal: "Получи список весов shelf(), найди индекс самой тяжёлой коробки, доведи дрона и возьми её: collect().",
      api: [
        ["shelf()", "список весов коробок слева направо"],
        ["boxes[i]", "вес коробки с индексом i (с нуля)"],
        ["len(boxes)", "сколько коробок"],
        ["collect()", "взять коробку под дроном"]
      ],
      starter: "boxes = shelf()      # например [7, 3, 12, 5, 9, 1]\nbest = 0             # индекс самой тяжёлой коробки\n# найди best: пройди по индексам for i in range(len(boxes)):\n\nfor i in range(best):\n    move(RIGHT)\ncollect()\n",
      hint: "Сравнивай boxes[i] с boxes[best]: если текущая тяжелее — запомни best = i. Индексы начинаются с 0, и дрон тоже стоит на коробке 0.",
      solution: "boxes = shelf()\nbest = 0\nfor i in range(len(boxes)):\n    if boxes[i] > boxes[best]:\n        best = i\nfor i in range(best):\n    move(RIGHT)\ncollect()\n",
      create(r) {
        const w = makeWorld(6, 1, 0, 0);
        const weights = shuffle(r, Array.from({ length: 30 }, (_, i) => i + 1)).slice(0, 6);
        weights.forEach((v, x) => { w.cells[0][x] = { type: "box", value: v }; });
        w.flags.weights = weights;
        w.flags.best = weights.indexOf(Math.max.apply(null, weights));
        return w;
      },
      builtins(world) {
        return {
          shelf: { fn: (args) => { noArgs("shelf", args); return world.flags.weights.slice(); } },
          collect: {
            action: true,
            fn: (args) => {
              noArgs("collect", args);
              const c = at(world);
              if (world.flags.picked !== undefined) throw new Error("Брать можно только одну коробку");
              countAction(world);
              world.flags.picked = world.drone.x;
              c.taken = true;
              if (world.drone.x !== world.flags.best) {
                c.wrong = true;
                throw new Error("Это коробка весом " + c.value + " (индекс " + world.drone.x + "), а на полке есть тяжелее");
              }
              return null;
            }
          }
        };
      },
      check(world) {
        return world.flags.picked === world.flags.best
          ? { ok: true, message: "Главный вещдок у нас: коробка весом " + world.flags.weights[world.flags.best] + ". Алгоритм поиска максимума работает при любых весах." }
          : { ok: false, message: "Коробка не взята." };
      },
      diagnose(world) {
        const best = world.flags.best, picked = world.flags.picked;
        if (world.flags.hitWall) {
          return { misconception: "index_value", text: "Дрон уехал за край полки. Похоже, он шёл на расстояние, равное весу, а не индексу коробки." };
        }
        if (picked === undefined) return null;
        if (Math.abs(picked - best) === 1) {
          return { misconception: "index_from_one", text: "Взята соседняя коробка. Индексы начинаются с 0 — проверь, на сколько шагов двигается дрон." };
        }
        if (picked === 0) return { misconception: "assign_no_change", text: "Взята коробка с индексом 0 — похоже, best так и не изменился. Внутри цикла нужно присваивание best = i." };
        return { misconception: "loop_final_value", text: "Взята не самая тяжёлая коробка. Сравнивай с boxes[best], а не запоминай последнее значение." };
      }
    },

    {
      id: "op6",
      topic: "funcs",
      icon: "🔧",
      title: "Мастерская роботов",
      place: "Мастерская роботов",
      story: "Двадцать роботов в мастерской выполняют команды наполовину. Инженер Мира просит починить всех — и написать для этого свою функцию, чтобы утром повторить ремонт.",
      goal: "Почини всех роботов на участке 5 × 4: fix(). Условие — опиши функцию через def и вызови её несколько раз.",
      api: [
        ["def имя():", "описать свою функцию"],
        ["fix()", "починить робота под дроном"],
        ["move(DOWN)", "вниз на ряд; LEFT — влево"]
      ],
      requireFunction: true,
      starter: "# 20 роботов на участке 5 × 4. Почини всех: fix().\n# Опиши свою функцию через def и вызови её несколько раз.\ndef fix_row():\n    # почини ряд из 5 роботов, двигаясь вправо\n    pass\n\nfix_row()\n",
      hint: "Внутри fix_row: 4 раза «fix() и шаг вправо», потом fix() на последнем. После ряда вернись влево и спустись вниз — и так 4 ряда.",
      solution: "def fix_row():\n    for i in range(4):\n        fix()\n        move(RIGHT)\n    fix()\n\ndef back():\n    for i in range(4):\n        move(LEFT)\n\nfor r in range(4):\n    fix_row()\n    back()\n    if r < 3:\n        move(DOWN)\n",
      create() {
        const w = makeWorld(5, 4, 0, 0);
        for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) w.cells[y][x] = { type: "robot", fixed: false };
        return w;
      },
      builtins(world) {
        return {
          fix: {
            action: true,
            fn: (args) => {
              noArgs("fix", args);
              countAction(world);
              at(world).fixed = true;
              return null;
            }
          }
        };
      },
      check(world, info) {
        const left = [].concat.apply([], world.cells).filter((c) => !c.fixed).length;
        const calls = info.stats.calls || {};
        const reused = Object.keys(calls).some((k) => calls[k] >= 2);
        if (left) return { ok: false, message: "Осталось неисправных роботов: " + left + " из 20." };
        if (!reused) return { ok: false, message: "Все роботы починены, но нужна своя функция (def), вызванная хотя бы два раза." };
        return { ok: true, message: "Все 20 роботов в строю, а функцию можно вызвать снова завтра утром." };
      },
      diagnose(world, error, info) {
        const rows = world.cells.map((row) => row.filter((c) => c.fixed).length);
        const calls = (info && info.stats && info.stats.calls) || {};
        if (error && world.flags.hitWall && world.flags.hitWall.dir === "right") {
          return { misconception: "off_by_one", text: "Дрон уехал за правый край. В ряду 5 роботов, но шагов вправо между ними только 4." };
        }
        if (rows[0] === 5 && rows.slice(1).every((n) => n === 0)) {
          return { misconception: "loop_once", text: "Починен только первый ряд. Функцию нужно вызвать для каждого из 4 рядов — например, в цикле." };
        }
        if (rows.slice(0, 3).every((n) => n === 5) && rows[3] < 5) {
          return { misconception: "off_by_one", text: "Не хватило одного ряда. Проверь, сколько раз вызывается функция." };
        }
        if (rows.every((n) => n === 4)) {
          return { misconception: "off_by_one", text: "В каждом ряду пропущен последний робот: после 4 шагов вправо нужен ещё один fix()." };
        }
        if (!Object.keys(calls).length) {
          return { misconception: "call_substitution", text: "Функция описана, но ни разу не вызвана. def только объявляет функцию — вызов пишется как fix_row()." };
        }
        return null;
      }
    }
  ];

  function prepare(level, source, r) {
    const program = PY.compile(source);
    const world = level.create(r || Math.random);
    const stats = { calls: {} };
    const out = [];
    const builtins = Object.assign({}, common(world), level.builtins(world));
    const gen = PY.run(program, {
      builtins,
      constants: CONSTANTS,
      maxSteps: 60000,
      stats,
      onPrint: (s) => out.push(s)
    });
    return { world, gen, stats, out, lines: PY.countLines(source) };
  }

  function finish(level, run, error) {
    const info = { lines: run.lines, stats: run.stats };
    if (error) {
      return { ok: false, error, message: error.message, diagnosis: level.diagnose(run.world, error, info) };
    }
    const res = level.check(run.world, info);
    if (!res.ok) res.diagnosis = level.diagnose(run.world, null, info);
    return res;
  }

  function runAll(level, source, r) {
    let run;
    try {
      run = prepare(level, source, r);
    } catch (e) {
      if (e.pyError) return { ok: false, error: e, message: e.message, diagnosis: null, compileError: true };
      throw e;
    }
    let err = null;
    try {
      for (const ev of run.gen) { /* выполняем до конца */ void ev; }
    } catch (e) {
      if (!e.pyError) throw e;
      err = e;
    }
    return Object.assign(finish(level, run, err), { world: run.world, out: run.out, actions: run.world.actions, lines: run.lines });
  }

  return { LIST, prepare, finish, runAll, rng, CONSTANTS };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { Levels };
}
