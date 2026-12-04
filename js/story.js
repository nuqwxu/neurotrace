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

  const KILLER = L("Лиза Гром");

  // Вступление — короткими сценами: интерфейс показывает их по одной при прокрутке
  const SCENES = [
    { kind: "time", art: "time", big: "23:52", small: L("Нейрополис · башня «Нейрон»") },
    { kind: "line", art: "line0", text: L("Профессор Игнат Воронов найден мёртвым."), sub: L("Создатель городской нейросети.") },
    { kind: "line", art: "line1", text: L("Дверь заперта изнутри."), sub: L("Камеры отключены программно.") },
    { kind: "accent", art: "accent", text: L("Убийца заметал следы в коде.") },
    { kind: "suspects", text: L("Пятеро подозреваемых. У каждого — мотив.") },
    { kind: "task", art: "task", steps: [L("улики по пяти темам"), L("выезд с дроном: пишешь код"), L("ошибка = ложный след")] }
  ];

  // Экспресс-дело: короче — три улики и необязательный выезд
  const EXPRESS_STEPS = [L("три улики: переменные, циклы, условия"), L("выезд с дроном — можно пропустить"), L("ошибка = ложный след")];

  // Улики, которые в финале складываются в имя убийцы
  const FINAL_CLUES = [
    L("Время смерти — 23:40."),
    L("Пропуск Лизы в 22:05 использовал робот-курьер."),
    L("Орудие сдано в архив по её карте."),
    L("Дверь запер код с её ноутбука.")
  ];
  const MOTIVE = L("Мотив: Воронов собирался вычеркнуть её из патента на нейросеть.");

  function plural(n, one, few, many) {
    const lang = typeof I18N !== "undefined" ? I18N.get() : "ru";
    if (lang === "kk") return one;
    if (lang === "en") return n === 1 ? one : many;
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
        text: status === "restored" ? loc.fixed : status === "broken" ? loc.glitch : L("версия ещё не проверена")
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
          ? L("Ни одного ложного следа. Все пять версий проверены — у меня есть имя. Пора закрывать дело.")
          : L("Повторная проверка подтвердила твои выводы. Последние версии сходятся — я знаю, кто убийца.");
      }
      const cross = (patterns || []).find((p) => p.kind === "cross");
      if (cross) {
        return L("Смотри: одна и та же ошибка сразу в нескольких местах — «{m}». Убийца рассчитывал, что следствие на ней споткнётся.", { m: bank.MISCONCEPTIONS[cross.misconception].title }) +
          " " + L("Проверено версий: {n} из 5.", { n: fixed });
      }
      const stubborn = (patterns || []).find((p) => p.kind === "stubborn");
      if (stubborn) {
        return L("Нас водят по кругу: некоторые улики снова дали ложный след. Разберём их медленнее, шаг за шагом.");
      }
      return L("{n}. Каждый ведёт к конкретному заблуждению — разберём по очереди.", { n: errors + " " + plural(errors, L("ложный след"), L("ложных следа"), L("ложных следов")) }) +
        " " + L("Проверено версий: {n} из 5.", { n: fixed });
    }
    if (state.phase === "autopsy" && state.autopsy) {
      const loc = bank.LOCATIONS[state.autopsy.question.topic];
      return L("Восстанавливаю ход рассуждения: {place}, версия против подозреваемого — {who}. Ищу шаг, где она ушла в сторону.", { place: loc.place, who: loc.suspect });
    }
    if (state.phase === "question" && state.round && state.question) {
      const loc = bank.LOCATIONS[state.question.topic];
      if (state.mode === "express" && state.round.type === "reinvestigation" && state.round.index === 0) {
        return L("Повторяем только то, где в этом раунде был ложный след. Остальное уже проверено.");
      }
      if (state.round.type === "reinvestigation" && state.round.index === 0) {
        return L("Возвращаемся туда, где остались ложные следы. Там же нашлись и новые улики — проверим, что убийца больше нас не запутает.");
      }
      if (state.round.type === "evidence" && state.question.firstOfTopic) {
        return (state.round.index === 0 ? L("Начнём") : L("Едем дальше")) + ": " +
          L("{place}. Подозреваемый — {who}, {role}. Проверим показания.", { place: loc.place, who: loc.suspect, role: loc.role });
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
    const reveal = L("Все улики указывают на одного человека: убийца — ассистентка профессора {who}. Её пропуск в 22:05 использовал робот-курьер, орудие сдано в архив по её карте, а программу, запершую дверь, загрузили с её ноутбука.", { who: KILLER }) + " " +
      L("Мотив — новое завещание: Воронов собирался вычеркнуть её из патента на нейросеть.");
    if (!mis.length) {
      return reveal + L("Ни один ложный след не сработал — убийца на это не рассчитывал.");
    }
    return reveal + L("По дороге следствие отбросило {v} за {r}: на каждом из этих заблуждений убийца рассчитывал запутать следствие. Каждая ошибка рассказала свою историю.", {
      v: mis.length + " " + plural(mis.length, L("ложную версию"), L("ложные версии"), L("ложных версий")),
      r: rounds + " " + plural(rounds, L("раунд"), L("раунда"), L("раундов"))
    });
  }

  // Короткая итоговая строка для экрана «Дело закрыто»
  function finaleSummary(state) {
    const rounds = (state.rounds || []).length;
    const mis = [];
    (state.attempts || []).forEach((a) => {
      if (!a.correct && a.misconception && mis.indexOf(a.misconception) === -1) mis.push(a.misconception);
    });
    return mis.length
      ? L("Отброшено {v} за {r}.", {
        v: mis.length + " " + plural(mis.length, L("ложная версия"), L("ложные версии"), L("ложных версий")),
        r: rounds + " " + plural(rounds, L("раунд"), L("раунда"), L("раундов"))
      })
      : L("Ни один ложный след не сработал.");
  }

  return { SCENES, EXPRESS_STEPS, FINAL_CLUES, MOTIVE, KILLER, city, ada, finale, finaleSummary, restoredCount };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { Story };
}
