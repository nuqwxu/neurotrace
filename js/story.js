/*
 * NEUROTRACE — сюжет «Ночь в Нейрополисе» (без DOM, браузер + Node).
 *
 * За одну ночь в городе сломались пять систем — по одной на тему.
 * Детектив восстанавливает их, раскрывая улики. Напарница — аналитик Ада.
 *
 *   Story.city(state, bank)              → статус пяти систем города
 *   Story.ada(state, patterns, bank)     → реплика Ады для текущего экрана
 *   Story.finale(state, bank)            → развязка дела
 *
 * Статус системы считается только по ЗАВЕРШЁННЫМ раундам: во время раунда
 * сюжет не подсказывает, верно ли ответил игрок.
 */
const Story = (function () {
  "use strict";

  const INTRO = [
    "Нейрополис, 02:14. За одну ночь в городе одновременно сломались пять систем: банк путает суммы, школьный звонок сбился со счёта, турникеты метро пропускают не тех, архив выдаёт чужие коробки, а роботы в мастерской бросают работу на полпути.",
    "Взлома не было. Кто-то — или что-то — оставил в алгоритмах ложные следы. В отделе их прозвали «Призраком Бага».",
    "Ты — детектив отдела цифровой криминалистики. На каждом месте происшествия есть свидетель и улика — фрагмент кода. Твоя напарница, аналитик Ада, сопоставит ответы и найдёт почерк."
  ];

  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  function city(state, bank) {
    const done = (state.rounds || []).map((r) => r.number);
    const attempts = (state.attempts || []).filter((a) => done.indexOf(a.round) !== -1);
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
        witness: loc.witness,
        status,
        text: status === "restored" ? loc.fixed : status === "broken" ? loc.glitch : "ещё не проверено"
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
          ? "Ни одного ложного следа. Все пять систем проверены и работают — дело можно закрывать."
          : "Повторный осмотр подтвердил твои версии. Последние системы снова в строю — закрываем дело.";
      }
      const cross = (patterns || []).find((p) => p.kind === "cross");
      if (cross) {
        return "Смотри: один и тот же почерк сразу в нескольких местах — «" +
          bank.MISCONCEPTIONS[cross.misconception].title + "». Это не совпадение, это след Призрака. " +
          "Восстановлено систем: " + fixed + " из 5.";
      }
      const stubborn = (patterns || []).find((p) => p.kind === "stubborn");
      if (stubborn) {
        return "Призрак водит нас по кругу: некоторые улики снова дали ложный след. Разберём их медленнее, шаг за шагом.";
      }
      return errors + " " + plural(errors, "ложный след", "ложных следа", "ложных следов") +
        ". Каждый ведёт к конкретному заблуждению — разберём по очереди. Восстановлено систем: " + fixed + " из 5.";
    }
    if (state.phase === "autopsy" && state.autopsy) {
      const loc = bank.LOCATIONS[state.autopsy.question.topic];
      return "Восстанавливаю ход рассуждения на месте: " + loc.place + ". Ищу шаг, где версия ушла в сторону.";
    }
    if (state.phase === "question" && state.round && state.round.type === "reinvestigation" && state.round.index === 0) {
      return "Возвращаемся туда, где остались ложные следы. В тех же местах я нашла и новые улики — проверим, что почерк Призрака больше не сработает.";
    }
    return "";
  }

  function finale(state, bank) {
    const rounds = (state.rounds || []).length;
    const mis = [];
    (state.attempts || []).forEach((a) => {
      if (!a.correct && a.misconception && mis.indexOf(a.misconception) === -1) mis.push(a.misconception);
    });
    if (!mis.length) {
      return "Призрак Бага не оставил тебе ни одного шанса: все версии подтвердились с первого раза. Нейрополис просыпается — и даже не знает, что ночью был на грани.";
    }
    return "Призраком Бага оказался не человек. Это были " + mis.length + " " +
      plural(mis.length, "заблуждение", "заблуждения", "заблуждений") +
      " — и ты нашёл каждое за " + rounds + " " + plural(rounds, "раунд", "раунда", "раундов") +
      ". К утру все пять систем Нейрополиса работают. Каждая ошибка рассказала свою историю.";
  }

  return { INTRO, city, ada, finale, restoredCount };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { Story };
}
