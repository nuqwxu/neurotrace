/*
 * NEUROTRACE — сюжет «Дело Воронова» (без DOM, браузер + Node).
 *
 * Создатель городской нейросети найден мёртвым в запертом кабинете.
 * Пять подозреваемых — по одному на тему. Каждая тема — место, где проверяют
 * алиби: понял код — получил улику. Напарница — аналитик Ада.
 *
 *   Story.city(state, bank)              → доска подозреваемых (статус по темам)
 *   Story.ada(state, patterns, bank)     → реплика Ады для текущего экрана
 *   Story.finale(state, bank)            → развязка дела
 *
 * Статус считается только по ЗАВЕРШЁННЫМ раундам и только по задачам викторины:
 * во время раунда сюжет не подсказывает, верно ли ответил игрок.
 */
const Story = (function () {
  "use strict";

  const KILLER = "Лиза Гром";

  // Вступление — короткими сценами: интерфейс показывает их по одной при прокрутке
  const SCENES = [
    { kind: "time", art: "time", big: "23:52", small: "Нейрополис · башня «Нейрон»" },
    { kind: "line", art: "line0", text: "Профессор Игнат Воронов найден мёртвым.", sub: "Создатель городской нейросети." },
    { kind: "line", art: "line1", text: "Дверь заперта изнутри.", sub: "Камеры отключены программно." },
    { kind: "accent", art: "accent", text: "Убийца заметал следы в коде." },
    { kind: "suspects", text: "Пятеро подозреваемых. У каждого — мотив." },
    { kind: "task", art: "task", steps: ["2 улики по теме", "выезд с дроном: пишешь код", "ошибка = ложный след"] }
  ];

  // Улики, которые в финале складываются в имя убийцы
  const FINAL_CLUES = [
    "Время смерти — 23:40.",
    "Пропуск Лизы в 22:05 использовал робот-курьер.",
    "Орудие сдано в архив по её карте.",
    "Дверь запер код с её ноутбука."
  ];
  const MOTIVE = "Мотив: Воронов собирался вычеркнуть её из патента на нейросеть.";

  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  function city(state, bank) {
    const done = (state.rounds || []).map((r) => r.number);
    const attempts = (state.attempts || []).filter((a) => a.kind !== "op" && done.indexOf(a.round) !== -1);
    return bank.TOPICS.map((t) => {
      const loc = bank.LOCATIONS[t.id];
      const list = attempts.filter((a) => a.topic === t.id);
      let status = "unchecked";
      if (list.length) {
        const last = {};
        list.forEach((a) => { last[a.qid] = a.correct; });
        status = Object.keys(last).every((id) => last[id]) ? "restored" : "broken";
      }
      return {
        topic: t.id,
        place: loc.place,
        icon: loc.icon,
        suspect: loc.suspect,
        role: loc.role,
        status,
        text: status === "restored" ? loc.fixed : status === "broken" ? loc.glitch : "версия ещё не проверена"
      };
    });
  }

  function restoredCount(state, bank) {
    return city(state, bank).filter((c) => c.status === "restored").length;
  }

  function ada(state, patterns, bank) {
    const r = state.lastRound;
    if (state.phase === "analysis" && r) {
      const errors = r.wrong.length;
      const fixed = restoredCount(state, bank);
      if (!errors) {
        return r.number === 0
          ? "Ни одного ложного следа. Все пять версий проверены — у меня есть имя. Пора закрывать дело."
          : "Повторная проверка подтвердила твои выводы. Последние версии сходятся — я знаю, кто убийца.";
      }
      const cross = (patterns || []).find((p) => p.kind === "cross");
      if (cross) {
        return "Смотри: одна и та же ошибка сразу в нескольких местах — «" +
          bank.MISCONCEPTIONS[cross.misconception].title + "». Убийца рассчитывал, что следствие на ней споткнётся. " +
          "Проверено версий: " + fixed + " из 5.";
      }
      const stubborn = (patterns || []).find((p) => p.kind === "stubborn");
      if (stubborn) {
        return "Нас водят по кругу: некоторые улики снова дали ложный след. Разберём их медленнее, шаг за шагом.";
      }
      return errors + " " + plural(errors, "ложный след", "ложных следа", "ложных следов") +
        ". Каждый ведёт к конкретному заблуждению — разберём по очереди. Проверено версий: " + fixed + " из 5.";
    }
    if (state.phase === "autopsy" && state.autopsy) {
      const loc = bank.LOCATIONS[state.autopsy.question.topic];
      return "Восстанавливаю ход рассуждения: " + loc.place + ", версия против подозреваемого — " + loc.suspect + ". Ищу шаг, где она ушла в сторону.";
    }
    if (state.phase === "question" && state.round && state.question) {
      const loc = bank.LOCATIONS[state.question.topic];
      if (state.round.type === "reinvestigation" && state.round.index === 0) {
        return "Возвращаемся туда, где остались ложные следы. Там же нашлись и новые улики — проверим, что убийца больше нас не запутает.";
      }
      if (state.round.type === "evidence" && state.question.firstOfTopic) {
        return (state.round.index === 0 ? "Начнём" : "Едем дальше") + ": " + loc.place + ". Подозреваемый — " +
          loc.suspect + ", " + loc.role + ". Две улики, потом выезд на место с дроном.";
      }
    }
    return "";
  }

  function finale(state, bank) {
    const rounds = (state.rounds || []).length;
    const mis = [];
    (state.attempts || []).forEach((a) => {
      if (!a.correct && a.misconception && mis.indexOf(a.misconception) === -1) mis.push(a.misconception);
    });
    const reveal = "Все улики указывают на одного человека: убийца — ассистентка профессора " + KILLER +
      ". Её пропуск в 22:05 использовал робот-курьер, орудие сдано в архив по её карте, а программу, запершую дверь, загрузили с её ноутбука. " +
      "Мотив — новое завещание: Воронов собирался вычеркнуть её из патента на нейросеть.";
    if (!mis.length) {
      return reveal + " Ни один ложный след не сработал — убийца на это не рассчитывал.";
    }
    return reveal + " По дороге следствие отбросило " + mis.length + " " +
      plural(mis.length, "ложную версию", "ложные версии", "ложных версий") + " за " + rounds + " " +
      plural(rounds, "раунд", "раунда", "раундов") + ": на каждом из этих заблуждений убийца рассчитывал запутать следствие. Каждая ошибка рассказала свою историю.";
  }

  // Короткая итоговая строка для экрана «Дело закрыто»
  function finaleSummary(state) {
    const rounds = (state.rounds || []).length;
    const mis = [];
    (state.attempts || []).forEach((a) => {
      if (!a.correct && a.misconception && mis.indexOf(a.misconception) === -1) mis.push(a.misconception);
    });
    return mis.length
      ? "Отброшено " + mis.length + " " + plural(mis.length, "ложная версия", "ложные версии", "ложных версий") +
        " за " + rounds + " " + plural(rounds, "раунд", "раунда", "раундов") + "."
      : "Ни один ложный след не сработал.";
  }

  return { SCENES, FINAL_CLUES, MOTIVE, KILLER, city, ada, finale, finaleSummary, restoredCount };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { Story };
}
