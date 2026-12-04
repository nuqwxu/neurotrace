/*
 * NEUROTRACE — анализ ответов (без DOM, браузер + Node).
 *
 * Анализируются только наблюдаемые данные: выбранные варианты, время ответа,
 * смены выбора и использование подсказок. Никаких выводов «о мыслях».
 *
 *   Analyzer.scan(attempts, bank)         → TRACE SCANNER: паттерны ошибок
 *   Analyzer.mastery(attempts, bank)      → NEURAL PROFILE / MASTERY TRACKER по темам
 *   Analyzer.roundTopics(attempts, bank)  → точность по темам в наборе попыток
 *   Analyzer.misconceptionStats(attempts, bank) → частота заблуждений
 */
const Analyzer = (function () {
  "use strict";

  const RUSH_MS = 6000;      // «поспешный» ответ — быстрее 6 секунд
  // Прирост освоения за верный ответ: без подсказки 0.5; в операциях — по уровню
  // подсказки (направление 0.4, план 0.3, заготовка 0.2); в викторине с подсказкой 0.25.
  const OP_GAIN = [0.5, 0.4, 0.3, 0.2, 0.15];
  const gain = (a) => (a.kind === "op" ? OP_GAIN[Math.min(a.hintLevel || 0, 4)] : a.hintUsed ? 0.25 : 0.5);
  const MASTERED = 75;       // % освоения, после которого тема «освоена»
  const WEAK = 40;

  function names(bank) {
    const m = {};
    bank.TOPICS.forEach((t) => { m[t.id] = t.name; });
    return m;
  }

  function uniq(list) {
    return list.filter((x, i) => list.indexOf(x) === i);
  }

  function quoteList(items) {
    return items.map((x) => "«" + x + "»").join(", ");
  }

  // Казахский: после числа — единственное число; английский: one / many (форма «many»)
  function plural(n, one, few, many) {
    const lang = typeof I18N !== "undefined" ? I18N.get() : "ru";
    if (lang === "kk") return one;
    if (lang === "en") return n === 1 ? one : many;
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  // ───────── MASTERY TRACKER ─────────
  // Освоение темы обновляется после каждой попытки:
  //   верно  → m += (1 − m) · 0.5   (с подсказкой — · 0.25)
  //   неверно → m −= m · 0.5
  // Старт — 0. Две верные подряд дают 75%, ошибка откатывает вдвое.
  function mastery(attempts, bank) {
    const nm = names(bank);
    return bank.TOPICS.map((t) => {
      const list = attempts.filter((a) => a.topic === t.id);
      let m = 0;
      list.forEach((a) => {
        if (a.correct) m += (1 - m) * gain(a);
        else m -= m * 0.5;
      });
      const pct = Math.round(m * 100);
      const correct = list.filter((a) => a.correct).length;
      let status = "unseen";
      if (list.length) status = pct >= MASTERED ? "mastered" : pct >= WEAK ? "learning" : "weak";
      return {
        topic: t.id,
        name: nm[t.id],
        attempts: list.length,
        correct,
        accuracy: list.length ? Math.round((correct / list.length) * 100) : 0,
        mastery: pct,
        status
      };
    });
  }

  function roundTopics(attempts, bank) {
    const nm = names(bank);
    return bank.TOPICS
      .map((t) => {
        const list = attempts.filter((a) => a.topic === t.id);
        return { topic: t.id, name: nm[t.id], total: list.length, correct: list.filter((a) => a.correct).length };
      })
      .filter((x) => x.total > 0);
  }

  function misconceptionStats(attempts, bank) {
    const counts = {};
    attempts.forEach((a) => {
      if (!a.correct && a.misconception) counts[a.misconception] = (counts[a.misconception] || 0) + 1;
    });
    return Object.keys(counts)
      .map((k) => ({
        key: k,
        title: bank.MISCONCEPTIONS[k] ? bank.MISCONCEPTIONS[k].title : k,
        count: counts[k],
        // Исправлено, если после последней ошибки этого типа были верные ответы в тех же задачах
        resolved: isResolved(attempts, k)
      }))
      .sort((a, b) => b.count - a.count);
  }

  function isResolved(attempts, key) {
    const wrongIds = uniq(attempts.filter((a) => !a.correct && a.misconception === key).map((a) => a.qid));
    return wrongIds.every((id) => {
      const last = attempts.filter((a) => a.qid === id).pop();
      return last && last.correct;
    });
  }

  // ───────── TRACE SCANNER ─────────
  function scan(attempts, bank) {
    const nm = names(bank);
    const wrong = attempts.filter((a) => !a.correct);
    const patterns = [];

    // 1. Повторяющееся заблуждение (особенно в разных темах)
    const byMis = {};
    wrong.forEach((a) => {
      if (!a.misconception) return;
      (byMis[a.misconception] = byMis[a.misconception] || []).push(a);
    });
    Object.keys(byMis).forEach((key) => {
      const list = byMis[key];
      const qids = uniq(list.map((a) => a.qid));
      if (list.length < 2) return;
      const topics = uniq(list.map((a) => a.topic));
      const title = bank.MISCONCEPTIONS[key] ? bank.MISCONCEPTIONS[key].title : key;
      const cross = topics.length > 1;
      patterns.push({
        kind: cross ? "cross" : "repeat",
        severity: cross ? 3 : 2,
        misconception: key,
        title: cross ? L("Сквозной паттерн: {t}", { t: title }) : L("Повторяющийся паттерн: {t}", { t: title }),
        text: cross
          ? L("Одно и то же заблуждение встретилось в темах {list}. Значит, дело не в конкретной задаче, а в общем правиле.", { list: quoteList(topics.map((t) => nm[t])) })
          : L("Заблуждение встретилось {n} в теме «{topic}».", { n: list.length + " " + plural(list.length, L("раз"), L("раза"), L("раз")), topic: nm[topics[0]] }),
        evidence: qids
      });
    });

    // 2. Стойкая ошибка: одна и та же задача неверно в нескольких раундах
    const wrongByQ = {};
    wrong.forEach((a) => { (wrongByQ[a.qid] = wrongByQ[a.qid] || []).push(a.round); });
    const stubborn = Object.keys(wrongByQ).filter((id) => uniq(wrongByQ[id]).length >= 2);
    if (stubborn.length) {
      patterns.push({
        kind: "stubborn",
        severity: 3,
        title: L("Стойкая ошибка"),
        text: L("Задача ошибочно решена в нескольких раундах подряд ({n}). Стоит пройти разбор шаг за шагом и воспользоваться подсказкой.", {
          n: stubborn.length + " " + plural(stubborn.length, L("задача"), L("задачи"), L("задач")) }),
        evidence: stubborn
      });
    }

    // 3. Сомнение: выбирал верный вариант, но сменил его на неверный
    const doubts = wrong.filter((a) => a.sawCorrect);
    if (doubts.length) {
      patterns.push({
        kind: "doubt",
        severity: 1,
        title: L("Сомнение в верной версии"),
        text: L("В {n} ты сначала выбрал верный вариант, а потом сменил его. Первая версия была правильной — доверяй проверке по шагам.", {
          n: doubts.length + " " + plural(doubts.length, L("задаче"), L("задачах"), L("задачах")) }),
        evidence: uniq(doubts.map((a) => a.qid))
      });
    }

    // 4. Поспешность: неверные ответы быстрее порога
    const rushed = wrong.filter((a) => a.kind !== "op" && a.timeMs < RUSH_MS); // скорость важна только для выбора варианта
    if (rushed.length >= 2) {
      patterns.push({
        kind: "rush",
        severity: 1,
        title: L("Поспешные ответы"),
        text: L("{n} быстрее {s} секунд. Попробуй проходить код построчно, прежде чем выбирать.", {
          n: rushed.length + " " + plural(rushed.length, L("неверный ответ дан"), L("неверных ответа даны"), L("неверных ответов даны")), s: RUSH_MS / 1000 }),
        evidence: uniq(rushed.map((a) => a.qid))
      });
    }

    // 5. Корневая причина: слабые темы, которые опираются на другие слабые темы
    const weakTopics = uniq(wrong.map((a) => a.topic));
    const isWeak = (t) => weakTopics.indexOf(t) !== -1;
    const chains = bank.TOPIC_LINKS.filter((l) => isWeak(l[0]) && isWeak(l[1]));
    if (chains.length) {
      const dependents = chains.map((l) => l[1]);
      // Начинать стоит с тем, которые сами не зависят от других слабых тем
      const roots = uniq(chains.map((l) => l[0]).filter((t) => dependents.indexOf(t) === -1));
      const involved = uniq([].concat.apply([], chains));
      patterns.push({
        kind: "root",
        severity: 2,
        title: L("Возможная корневая причина"),
        text: L("Слабые темы связаны: {chains}. Ошибки в зависимых темах могут идти от базовых — начни с {roots}.", {
          chains: chains.map((l) => L("«{a}» опирается на «{b}»", { a: nm[l[1]], b: nm[l[0]] })).join(", "),
          roots: quoteList((roots.length ? roots : [chains[0][0]]).map((t) => nm[t])) }),
        evidence: uniq(wrong.filter((a) => involved.indexOf(a.topic) !== -1).map((a) => a.qid))
      });
    }

    return patterns.sort((a, b) => b.severity - a.severity);
  }

  return { scan, mastery, roundTopics, misconceptionStats, RUSH_MS };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { Analyzer };
}
