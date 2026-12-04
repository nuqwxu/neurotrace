/*
 * NEUROTRACE — интерфейс.
 * Каждый экран строится функцией render() по engine.getState() и нейропрофилю.
 */
(function () {
  "use strict";

  // Короткий SHA коммита сборки — показывается в подвале.
  const VERSION = "2c8e349";

  // Перевод: L("русская фраза", { подстановки }); названия тем и мест — на текущем языке
  const locOf = (id) => I18N.localize("locations", id, LOCATIONS[id]);
  const topicName = (id) => I18N.localize("topics", id, TOPICS.find((x) => x.id === id)).name;

  const BANK = { TOPICS, TOPIC_LINKS, LOCATIONS, MISCONCEPTIONS, QUESTIONS, CASE_ORDER, EXPRESS_ORDER };
  const stored = Store.load();
  const OPS = Levels.LIST.filter((l) => CASE_OPS.indexOf(l.id) !== -1).map((l) => ({ id: l.id, topic: l.topic }));
  const engine = createEngine(BANK, { saved: stored.session, ops: OPS });
  let profile = stored.profile;

  let view = "home";        // home | case | profile
  let briefing = false;     // экран CASE OPENED перед стартом раунда
  let lastKey = null;
  let forceEnter = false;   // новое дело: экран входит заново, даже если ключ совпал
  let feedback = null;      // ответ только что зафиксирован: показываем вердикт на том же экране
  let locked = false;
  const scanned = {};       // раунды, для которых анимация анализа уже показана
  let scanTimers = [];
  const explanations = {};  // кэш разборов: "дело:раунд:задача" → результат AI.explain
  const openedHints = {};   // подсказки, открытые на экране разбора (только по нажатию)

  const reduceMotion = () =>
    !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  const $ = (sel) => document.querySelector(sel);
  const esc = (v) =>
    String(v).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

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

  const heading = (html, cls) =>
    '<h1 id="screen-title" class="screen-title ' + (cls || "") + '" tabindex="-1">' + html + "</h1>";

  // ───────── Подсветка кода ─────────

  function highlight(line) {
    const re = /("[^"]*"|'[^']*')|(#.*$)|\b(def|return|if|elif|else|for|in|while|and|or|not|True|False)\b|\b(print|range|len)\b|\b(\d+)\b/g;
    let out = "", last = 0, m;
    while ((m = re.exec(line))) {
      out += esc(line.slice(last, m.index));
      const cls = m[1] ? "tk-str" : m[2] ? "tk-com" : m[3] ? "tk-kw" : m[4] ? "tk-fn" : "tk-num";
      out += '<span class="' + cls + '">' + esc(m[0]) + "</span>";
      last = re.lastIndex;
    }
    return out + esc(line.slice(last));
  }

  function codeBlock(code) {
    if (!code) return "";
    const lines = code.split("\n").map((l, i) =>
      '<span class="cl"><span class="ln" aria-hidden="true">' + (i + 1) + '</span><span class="lc">' +
      (highlight(l) || " ") + "</span></span>").join("");
    return L('<pre class="code" aria-label="Код"><code>') + lines + "</code></pre>";
  }

  // ───────── Общие куски ─────────

  const STAGES = [
    ["CASE OPENED", L("Дело открыто")],
    ["EVIDENCE COLLECTION", L("Сбор улик")],
    ["NEURAL ANALYSIS", L("Анализ")],
    ["ERROR AUTOPSY", L("Разбор ошибок")],
    ["REINVESTIGATION", L("Повтор")],
    ["CASE CLOSED", L("Дело закрыто")]
  ];

  function stageIndex(st) {
    if (briefing) return 0;
    if (st.phase === "question" || st.phase === "operation") return st.round.type === "evidence" ? 1 : 4;
    if (st.phase === "analysis") return 2;
    if (st.phase === "autopsy") return 3;
    if (st.phase === "closed") return 5;
    return 0;
  }

  function stageTag(i, extra) {
    return '<p class="stage-tag"><span class="stage-dot"></span>' + STAGES[i][0] +
      (extra ? ' <span class="stage-extra">· ' + esc(extra) + "</span>" : "") + "</p>";
  }

  function caseActive(st) {
    return st.phase === "question" || st.phase === "operation" || st.phase === "analysis" || st.phase === "autopsy";
  }

  const TOPIC_DESC = {}, TOPIC_SHORT = {};
  TOPICS.forEach((t) => { TOPIC_DESC[t.id] = t.desc; TOPIC_SHORT[t.id] = t.short; });

  // Где остановилось расследование: подпись и доля пройденного раунда
  function caseProgress(st) {
    if (briefing) return { text: L("вступление"), pct: 0 };
    if (st.phase === "question" || st.phase === "operation") {
      const r = st.round;
      const step = st.phase === "operation" ? L("выезд дрона") : L("улика {n} из {m}", { n: r.qIndex + 1, m: r.qTotal });
      return { text: (r.type === "evidence" ? (st.mode === "express" ? L("экспресс-дело") : L("сбор улик")) : L("повтор № {n}", { n: r.number })) + " · " + step, pct: Math.round((r.index / r.total) * 100) };
    }
    if (st.phase === "analysis") return { text: L("анализ результатов"), pct: 100 };
    if (st.phase === "autopsy") return { text: L("разбор ошибок · {n} из {m}", { n: st.autopsy.index + 1, m: st.autopsy.total }), pct: Math.round((st.autopsy.index / st.autopsy.total) * 100) };
    return { text: "", pct: 0 };
  }

  function resumeButton(st, focus) {
    const p = caseProgress(st);
    return '<button type="button" class="btn btn-primary btn-resume" data-action="resume" data-focus="' + focus + '">' +
      L('<span class="rs-main">Возобновить расследование</span>') +
      '<span class="rs-sub">' + (st.mode === "express" ? L("Экспресс-дело") : L("Дело № {n}", { n: profile.casesOpened })) + (p.text ? " · " + esc(p.text) : "") + "</span>" +
      '<span class="rs-bar" aria-hidden="true"><i style="width:' + p.pct + '%"></i></span>' +
      "</button>";
  }

  // «Экспресс-дело»: 3 вопроса из первого задания, повтор — только ошибки раунда
  function expressButton(focus) {
    return '<button type="button" class="btn btn-ghost btn-express" data-action="express" data-focus="' + (focus || "express") + '">' +
      L("Экспресс-дело") + ' <span class="btn-note">' + L("3 вопроса") + "</span></button>";
  }

  function topicMastery() {
    return Analyzer.mastery(profile.attempts, BANK);
  }

  function mapCard(title, opts) {
    return (
      '<section class="card map-card" aria-label="' + esc(title || L("Карта знаний")) + '">' +
      '<div class="card-head"><h2 class="card-title">' + esc(title || L("Карта знаний")) + "</h2>" +
      '<span class="card-kicker">NEURAL PROFILE</span></div>' +
      KnowledgeMap.render(topicMastery(), TOPIC_LINKS, Object.assign({ desc: TOPIC_DESC, short: TOPIC_SHORT }, opts)) +
      KnowledgeMap.legend() +
      "</section>"
    );
  }

  // Неверный ответ = штамп «✗ ЛОЖНЫЙ СЛЕД»: отличается от акцента формой, а не только цветом
  function falseStamp(sm) {
    return '<span class="false-stamp' + (sm ? ' sm' : '') + L('"><span class="fx" aria-hidden="true">✗</span>ЛОЖНЫЙ СЛЕД</span>');
  }

  function scoreRing(correct, total) {
    const r = 52, c = 2 * Math.PI * r;
    const pct = total ? correct / total : 0;
    return (
      '<svg class="ring" viewBox="0 0 128 128" aria-hidden="true">' +
      '<circle cx="64" cy="64" r="' + r + '" fill="none" stroke="#2E2925" stroke-width="10"/>' +
      '<circle class="ring-val" cx="64" cy="64" r="' + r + '" fill="none" stroke="var(--accent)" stroke-width="10" stroke-linecap="round"' +
      ' stroke-dasharray="' + (c * pct).toFixed(1) + " " + c.toFixed(1) + '" transform="rotate(-90 64 64)"/>' +
      '<text x="64" y="62" text-anchor="middle" class="ring-num">' + correct + "/" + total + "</text>" +
      '<text x="64" y="84" text-anchor="middle" class="ring-sub">' + Math.round(pct * 100) + "%</text>" +
      "</svg>"
    );
  }

  // ───────── Сюжет ─────────

  function adaBlock(text) {
    if (!text) return "";
    return L('<div class="ada" role="note"><span class="ada-avatar" aria-hidden="true">А</span>') +
      L('<div><span class="ada-name">Ада · аналитик</span><p>') + esc(text) + "</p></div></div>";
  }

  // Сюжетный блок «из материалов дела»: место, подозреваемый, крупный текст истории
  function caseFile(o) {
    return '<article class="case-file' + (o.topic ? " has-place" : "") + '">' +
      (o.topic ? '<div class="cf-art">' + Art.place(o.topic) + "</div>" : "") +
      '<p class="cf-meta"><span class="cf-icon" aria-hidden="true">' + Art.icon(o.topic) + "</span>" +
      '<span class="cf-place">' + esc(o.place) + "</span>" +
      (o.suspect ? L('<span class="cf-suspect">подозреваемый: <b>') + esc(o.suspect) + "</b>" + (o.role ? ", " + esc(o.role) : "") + "</span>" : "") +
      (o.note ? '<span class="scene-note">' + esc(o.note) + "</span>" : "") + "</p>" +
      '<p class="story-lead">' + esc(o.story) + "</p>" +
      (o.speaker ? '<p class="cf-speaker">— ' + esc(o.speaker) + "</p>" : "") +
      (o.extra || "") +
      "</article>";
  }

  function cityStrip(st) {
    const city = Story.city(st, BANK);
    const fixed = city.filter((c) => c.status === "restored").length;
    const label = { restored: L("✓ версия проверена"), broken: L("✗ версия не сходится"), unchecked: L("? не проверено") };
    return (
      L('<section class="card city" aria-label="Доска подозреваемых">') +
      L('<div class="card-head"><h2 class="card-title">Доска подозреваемых</h2>') +
      '<span class="card-kicker">' + L("ПРОВЕРЕНО {n} / 5", { n: fixed }) + "</span></div>" +
      '<ul class="city-list">' + city.map((c) =>
        '<li class="city-item c-' + c.status + '"><span class="c-icon" aria-hidden="true">' + Art.icon(c.topic) + "</span>" +
        '<span class="c-body"><span class="c-place">' + esc(c.suspect) + '</span><span class="c-role">' + esc(c.role) + " · " + esc(c.place) +
        '</span><span class="c-state">' + (c.status === "broken" ? falseStamp(true) : label[c.status]) +
        '</span><span class="c-text">' + esc(c.text) + "</span></span></li>").join("") +
      "</ul></section>"
    );
  }

  // ───────── Экраны ─────────

  // ───────── Главная: доска улик ─────────

  const pin = (name) => '<span class="pin" data-pin="' + name + '" aria-hidden="true"></span>';
  // Нити между булавками: рисуются по реальным координатам после раскладки
  // Нить идёт сверху вниз по порядку блоков
  const BOARD_LINKS = [["hero", "tower"], ["tower", "n2352"], ["n2352", "clip"], ["clip", "door"], ["door", "nwho"],
    ["nwho", "sus"], ["sus", "code"], ["code", "map"], ["map", "growth"], ["growth", "mechs"], ["mechs", "final"]];

  // Предмет на доске появляется, когда до него доходит прокрутка (класс b-rev)
  function boardItem(cls, r, i, pinName, inner, label) {
    return '<div class="b-item b-rev ' + cls + '" style="--r:' + r + "deg;--i:" + i + '"' + (label ? "" : ' aria-hidden="true"') + ">" +
      pin(pinName) + inner + "</div>";
  }
  const chapter = (num, title) => '<p class="b-chapter b-rev"><span>' + num + "</span>" + esc(L(title)) + "</p>";

  function homeView(st) {
    const active = caseActive(st);
    const hasProfile = profile.attempts.length > 0;
    const mechanics = [
      ["TRACE SCANNER", L("ищет повторяющиеся ошибки")],
      ["NEURAL PROFILE", L("карта сильных и слабых тем")],
      ["ERROR AUTOPSY", L("шаг, где свернуло рассуждение")],
      ["SMART INVESTIGATION", L("повтор только ошибок")],
      ["MASTERY TRACKER", L("освоение между сессиями")]
    ];
    const caseNo = Math.max(1, profile.casesOpened + (active ? 0 : 1));
    const mainCta = active
      ? resumeButton(st, "resume") + '<button type="button" class="btn btn-ghost" data-action="new-case" data-focus="new-case">' + L("Новое дело") + "</button>" + expressButton()
      : '<button type="button" class="btn btn-primary" data-action="new-case" data-focus="new-case">' + L("Открыть дело") + "</button>" + expressButton();
    return (
      '<section class="screen home board">' +
      '<svg class="threads" aria-hidden="true"></svg>' +
      '<div class="board-flow">' +

      // 1. Папка дела с главным текстом
      '<div class="b-row b-row-hero"><div class="b-item b-rev b-hero folder" style="--r:-0.6deg;--i:0">' + pin("hero") +
      '<span class="folder-tab">' + L("ДЕЛО № {n} · ВОРОНОВ", { n: caseNo }) + "</span>" +
      '<p class="eyebrow">Adaptive learning · ' + L("алгоритмы") + " · IT FEST 2026</p>" +
      heading('Every mistake<br><span class="grad">tells a story.</span>', "hero-title") +
      '<p class="lead">' + L("Раскрой дело, читая код. Каждая ошибка — ложный след.") + "</p>" +
      '<div class="cta-row">' + mainCta +
      (hasProfile ? '<button type="button" class="btn btn-ghost" data-action="nav-profile" data-focus="hero-profile">' + L("Нейропрофиль") + "</button>" : "") +
      "</div>" +
      '<p class="micro">' + L("9 улик · выезд дрона · 5 подозреваемых · ~20 минут") + "</p>" +
      '<span class="stamp hero-stamp" aria-hidden="true">' + L("секретно") + "</span>" +
      '<span class="b-scroll" aria-hidden="true">' + L("листай вниз — материалы дела") + " ↓</span>" +
      "</div></div>" +

      // 2. Ночь 23:52
      chapter("01", L("Ночь 23:52")) +
      '<div class="b-row b-row-night">' +
      boardItem("b-tower polaroid", -2, 1, "tower", '<div class="photo">' + Art.scene("time") + '</div><span class="caption">' + L("башня «Нейрон»") + "</span>") +
      boardItem("b-n2352 sticky", 3, 2, "n2352", '<span class="hand">' + L("23:52<br>кто был<br>в башне?") + "</span>") +
      "</div>" +
      '<div class="b-row b-row-news">' +
      boardItem("b-clip clipping", 1, 3, "clip",
        '<span class="news-name">' + L("ВЕСТНИК НЕЙРОПОЛИСА") + '</span><b class="news-head">' + L("Тайна башни «Нейрон»") + "</b>" +
        '<span class="news-text">' + L("В 23:52 остановились часы башни. Профессора Игната Воронова, создателя городской нейросети, нашли в кабинете, запертом изнутри. Камеры отключены, журналы стёрты. У следствия пять подозреваемых и только код, который они оставили.") + "</span>", true) +
      "</div>" +

      // 3. Место преступления
      chapter("02", L("Место преступления")) +
      '<div class="b-row b-row-scene">' +
      boardItem("b-nwho sticky", -3, 4, "nwho", '<span class="hand">' + L("кто запер<br>дверь?") + "</span>") +
      boardItem("b-door polaroid", 2, 5, "door", '<div class="photo">' + Art.scene("line1") + '</div><span class="caption">' + L("заперто изнутри") + "</span>") +
      "</div>" +

      // 4. Подозреваемые
      chapter("03", L("Подозреваемые")) +
      '<div class="b-row b-row-sus">' +
      boardItem("b-sus paper", 0, 6, "sus",
        '<span class="sus-row">' + TOPICS.map((tp) => {
          const loc = locOf(tp.id);
          return '<span class="sus-one">' + Art.portrait(tp.id) + "<b aria-hidden=\"true\">?</b>" +
            '<span class="sus-name">' + esc(loc.suspect.split(" ")[0]) + '</span><span class="sus-role">' + esc(loc.role) + "</span></span>";
        }).join("") + "</span>", true) +
      "</div>" +

      // 5. Как читается ошибка
      chapter("04", L("Каждая ошибка — ложный след")) +
      '<div class="b-row b-row-code">' +
      boardItem("b-code index-card", -1.5, 7, "code", '<pre>x = 3\nx = x + 2\n<span class="strike">x == 6</span>  ← ' + L("ложный след") + "</pre>", true) +
      '<p class="b-item b-rev b-explain typed" style="--r:1deg;--i:8">' +
      L("Неверный ответ — не провал, а улика: по нему видно, на каком шаге свернуло рассуждение. Здесь 3 + 2 спутали с 3 · 2. Система запомнит это и вернёт похожую задачу.") + "</p>" +
      "</div>" +

      // 6. Карта знаний
      chapter("05", L("Карта знаний")) +
      '<div class="b-row b-row-map"><div class="b-item b-rev b-map paper" style="--r:0deg;--i:9">' + pin("map") +
      mapCard(hasProfile ? L("Твоя карта знаний") : L("Карта знаний · 5 тем для расследования")) + "</div></div>" +

      // 7. Траектория знаний
      chapter("06", L("Как меняются знания")) +
      '<div class="b-row b-row-growth"><div class="b-item b-rev b-growth paper" style="--r:0deg;--i:10">' + pin("growth") +
      '<div class="card-head"><h2 class="card-title">' + L("Траектория знаний") + '</h2><span class="card-kicker">MASTERY TRACKER</span></div>' +
      Growth.html(profile.attempts, BANK, { topicName: (tp) => topicName(tp.id) }) + "</div></div>" +

      // 8. Механики
      chapter("07", L("Как это устроено")) +
      '<div class="b-row b-row-mechs"><section class="b-item b-rev b-mechs paper" style="--i:11" aria-label="' + L("Механики") + '">' + pin("mechs") +
      mechanics.map((m, i) =>
        '<article class="b-mech"><span class="mech-num">0' + (i + 1) + '</span><h2 class="mech-title">' + m[0] + "</h2><p>" + L(m[1]) + "</p></article>").join("") +
      "</section></div>" +

      // 9. Финал: ещё раз к делу
      '<div class="b-row b-row-final"><div class="b-item b-rev b-final folder" style="--r:0.4deg;--i:12">' + pin("final") +
      '<p class="b-final-t">' + L(active ? L("Дело ждёт. Улики не остынут сами.") : L("Готов взяться за дело?")) + "</p>" +
      '<button type="button" class="btn btn-ghost" data-action="' + (active ? "resume" : "new-case") + '" data-focus="final-cta">' +
      L(active ? L("Возобновить расследование") : L("Открыть дело")) + " →</button>" +
      '<p class="b-honesty">' + L("Анализируются только наблюдаемые ответы. Правильность проверяет код по проверенной базе задач.") + "</p>" +
      "</div></div>" +

      "</div></section>"
    );
  }

  // Красные нити между булавками доски
  function drawThreads(animate) {
    const board = $("#screen .board");
    if (!board) return;
    const svgEl = board.querySelector(".threads");
    const br = { width: board.offsetWidth, height: board.offsetHeight };
    // Координаты по раскладке (без анимаций), с учётом наклона листа вокруг его центра
    const pos = {};
    board.querySelectorAll(".pin").forEach((p) => {
      const item = p.parentElement;
      if (!item.offsetParent) return;
      let ox = 0, oy = 0, el = item;
      while (el && el !== board) { ox += el.offsetLeft; oy += el.offsetTop; el = el.offsetParent; }
      const w = item.offsetWidth, h = item.offsetHeight;
      const dx = p.offsetLeft + p.offsetWidth / 2 - w / 2, dy = p.offsetTop + p.offsetHeight / 2 - h / 2;
      const r = (parseFloat(item.style.getPropertyValue("--r")) || 0) * Math.PI / 180;
      pos[p.getAttribute("data-pin")] = [ox + w / 2 + dx * Math.cos(r) - dy * Math.sin(r), oy + h / 2 + dx * Math.sin(r) + dy * Math.cos(r)];
    });
    svgEl.setAttribute("viewBox", "0 0 " + Math.round(br.width) + " " + Math.round(br.height));
    let k = 0;
    svgEl.innerHTML = BOARD_LINKS.filter((l) => pos[l[0]] && pos[l[1]]).map((l) => {
      const a = pos[l[0]], b = pos[l[1]];
      const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 + Math.min(60, dist * 0.12);
      return '<path class="thread-line" data-to="' + l[1] + '" pathLength="1" style="--k:' + (k++) + '" d="M' + a[0].toFixed(1) + " " + a[1].toFixed(1) +
        " Q" + mx.toFixed(1) + " " + my.toFixed(1) + " " + b[0].toFixed(1) + " " + b[1].toFixed(1) + '"/>';
    }).join("");
    svgEl.classList.toggle("is-static", !animate);
    // Точки вдоль каждой нити — по ним нить «дотягивается» до линии чтения при прокрутке
    threadSamples = [...svgEl.querySelectorAll(".thread-line")].map((el) => {
      let len = 0;
      try { len = el.getTotalLength(); } catch (e) { /* path без геометрии */ }
      const ys = [];
      for (let i = 0; i <= 48; i++) ys.push(len ? el.getPointAtLength((len * i) / 48).y : 0);
      return { el, ys };
    });
    updateThreads();
  }

  // Красная нить растёт ровно с прокруткой: кончик нити — на линии 65% высоты окна
  let threadSamples = [];
  function updateThreads() {
    const board = $("#screen .board");
    if (!board || !threadSamples.length) return;
    if (reduceMotion()) { threadSamples.forEach((t) => { t.el.style.strokeDashoffset = "0"; }); return; }
    const tip = window.innerHeight * 0.65 - board.getBoundingClientRect().top;
    threadSamples.forEach((t) => {
      const n = t.ys.length - 1;
      let i = 0;
      while (i < n && t.ys[i + 1] <= tip) i++;
      let p = i / n;
      if (i < n && t.ys[0] <= tip) {
        const y0 = t.ys[i], y1 = t.ys[i + 1];
        if (y1 > y0) p += Math.min(1, Math.max(0, (tip - y0) / (y1 - y0))) / n;
      }
      if (t.ys[0] > tip) p = 0;
      t.el.style.strokeDashoffset = (1 - p).toFixed(4);
    });
  }
  let threadsRaf = 0;
  window.addEventListener("scroll", () => {
    if (threadsRaf) return;
    threadsRaf = requestAnimationFrame(() => { threadsRaf = 0; updateThreads(); });
  }, { passive: true });

  let threadsTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(threadsTimer);
    threadsTimer = setTimeout(() => drawThreads(false), 120);
  });

  function briefingView() {
    const express = engine.getState().mode === "express";
    const scenes = Story.SCENES.map((sc, i) => {
      if (express && sc.kind === "task") sc = Object.assign({}, sc, { steps: Story.EXPRESS_STEPS });
      let body = "";
      if (sc.kind === "time") {
        body = heading('<span class="sc-time">' + esc(sc.big) + "</span>", "sc-title") +
          '<p class="sc-small">' + esc(sc.small) + "</p>" +
          '<p class="sc-case">' + (express ? L("Экспресс-дело") : L("Дело № {n}", { n: profile.casesOpened })) + "</p>" +
          L('<button type="button" class="scroll-hint" data-action="story-next" aria-label="Дальше по сюжету"><span>листай вниз</span><i aria-hidden="true">↓</i></button>');
      } else if (sc.kind === "line") {
        body = '<p class="sc-line">' + esc(sc.text) + "</p>" + (sc.sub ? '<p class="sc-sub">' + esc(sc.sub) + "</p>" : "");
      } else if (sc.kind === "accent") {
        body = '<p class="sc-line sc-accent">' + esc(sc.text) + "</p>";
      } else if (sc.kind === "suspects") {
        body = '<p class="sc-sub sc-lead">' + esc(sc.text) + "</p>" +
          '<ul class="suspects">' + TOPICS.map((t, k) => {
            const loc = LOCATIONS[t.id];
            return '<li class="suspect" style="--i:' + k + '">' + Art.portrait(t.id) +
              '<b class="sp-name">' + esc(loc.suspect) + '</b><span class="sp-role">' + esc(loc.role) + "</span>" +
              '<span class="sp-topic">' + esc(t.name) + "</span></li>";
          }).join("") + "</ul>";
      } else if (sc.kind === "task") {
        body = L('<p class="sc-sub sc-lead">Как идёт расследование</p>') +
          '<ol class="sc-steps">' + sc.steps.map((x, k) => '<li style="--i:' + k + '">' + esc(x) + "</li>").join("") + "</ol>" +
          L('<div class="actions sc-go"><button type="button" class="btn btn-primary" data-action="begin" data-focus="begin">Выехать на место →</button></div>') +
          L('<p class="micro">Клавиши 1–4 — выбор, Enter — ответ. Подсказки — только по кнопке.</p>');
      }
      const art = sc.art ? '<div class="sc-art">' + Art.scene(sc.art) + "</div>" : "";
      return '<div class="scene-block sk-' + sc.kind + (art ? " has-art" : "") + '" data-scene="' + i + '">' + body + art + "</div>";
    }).join("");
    return (
      '<section class="screen briefing story-scroll">' +
      '<span class="thread" aria-hidden="true"><span class="thread-fill"></span></span>' +
      L('<button type="button" class="skip-story" data-action="story-skip">Пропустить сюжет ↓</button>') +
      scenes +
      "</section>"
    );
  }

  function verdictHTML(fb, q, st) {
    const ph = engine.getState().phase;
    if (st.mode === "express") return expressVerdictHTML(fb, q, ph);
    const next = ph === "operation" ? L("На выезд с дроном →") : ph === "question" ? L("Следующая улика →") : L("К анализу раунда →");
    return (
      '<section class="verdict ' + (fb.correct ? "is-right" : "is-wrong") + '" role="status" aria-live="polite">' +
      (fb.correct
        ? '<div class="verdict-head"><span class="ok-seal" aria-hidden="true">✓</span><h2 class="verdict-title">' + L("Верно — улика подтверждена") + "</h2></div>"
        : '<div class="verdict-head">' + falseStamp(false) + '<h2 class="verdict-title">' + L("Верный ответ: {a}", { a: esc(q.options[fb.correctOption]) }) + "</h2></div>" +
          (fb.diagnosis ? '<p class="verdict-why">' + esc(fb.diagnosis) + "</p>" : "")) +
      '<p class="verdict-rule">' + esc(fb.explanation) + "</p>" +
      (fb.correct ? "" : L('<p class="micro">Подробный разбор по шагам — в конце раунда, а задача вернётся в повторном расследовании.</p>')) +
      '<div id="viz-area"></div>' +
      '<div class="actions"><button type="button" class="btn btn-primary" data-action="fb-next" data-focus="fb-next">' + next + "</button>" +
      (typeof Viz !== "undefined" && Viz.build(q.code)
        ? L('<button type="button" class="btn btn-ghost" data-action="viz" data-focus="viz" aria-controls="viz-area">▶ Покажи наглядно</button>')
        : "") +
      "</div>" +
      "</section>"
    );
  }

  // Экспресс: «Верно!»/«Неверно» + пояснение из задания + диагноз NEUROTRACE для неверного варианта
  function expressVerdictHTML(fb, q, ph) {
    const next = ph === "operation" ? L("На выезд с дроном →") : ph === "question" ? L("Следующий вопрос →") : L("К итогам раунда →");
    return (
      '<section class="verdict ' + (fb.correct ? "is-right" : "is-wrong") + '" role="status" aria-live="polite">' +
      (fb.correct
        ? '<div class="verdict-head"><span class="ok-seal" aria-hidden="true">✓</span><h2 class="verdict-title">' + L("Верно!") + "</h2></div>"
        : '<div class="verdict-head">' + falseStamp(false) + '<h2 class="verdict-title">' + L("Неверно. Верный ответ: {a}", { a: esc(q.options[fb.correctOption]) }) + "</h2></div>") +
      '<p class="verdict-rule"><b>' + L("Пояснение.") + "</b> " + esc(fb.explanation) + "</p>" +
      (!fb.correct && fb.diagnosis ? '<p class="verdict-why"><b>' + L("Диагноз NEUROTRACE.") + "</b> " + esc(fb.diagnosis) + "</p>" : "") +
      (fb.correct ? "" : '<p class="micro">' + L("Этот вопрос вернётся в повторе — в нём будут только ошибки этого раунда.") + "</p>") +
      '<div id="viz-area"></div>' +
      '<div class="actions"><button type="button" class="btn btn-primary" data-action="fb-next" data-focus="fb-next">' + next + "</button>" +
      (typeof Viz !== "undefined" && Viz.build(q.code)
        ? L('<button type="button" class="btn btn-ghost" data-action="viz" data-focus="viz" aria-controls="viz-area">▶ Покажи наглядно</button>')
        : "") +
      "</div></section>"
    );
  }

  // Журнал раундов: «Экспресс-дело 2/3», «Повтор № 1 0/1»…
  function journalHTML(rounds) {
    return '<ol class="journal">' + rounds.map((r) =>
      '<li class="' + (r.wrong.length ? "j-bad" : "j-ok") + '"><span class="j-label">' + esc(r.label) +
      '</span><span class="j-score">' + r.correct + "/" + r.total + "</span></li>").join("") + "</ol>";
  }

  // Итог раунда экспресс-дела: счёт, журнал, повтор только ошибок
  function expressResultView(st) {
    const r = st.lastRound;
    const errors = r.wrong.length;
    const wrongQ = r.wrong.map((id) => st.attempts.filter((a) => a.qid === id && a.round === r.number).pop()).filter(Boolean);
    return (
      '<section class="screen analysis express-result">' +
      stageTag(2, r.label) +
      heading(L("Итог раунда: {n} из {m}", { n: r.correct, m: r.total })) +
      '<div class="grid-2">' +
      L('<section class="card score-card" aria-label="Результат раунда">') +
      '<div class="score-row">' + scoreRing(r.correct, r.total) +
      '<div><p class="score-big">' + (errors ? errors + " " + plural(errors, L("ошибка"), L("ошибки"), L("ошибок")) : L("Без ошибок")) + "</p>" +
      '<p class="muted">' + (errors
        ? L("В повтор пойдут только вопросы с ошибкой из этого раунда. Верные не повторяются.")
        : L("Все ответы совпали с проверенной базой.")) + "</p></div></div>" +
      (errors ? L('<h3 class="sub">На повтор</h3><ul class="mis-list">') + wrongQ.map((a) => {
        const q = BANK.QUESTIONS.find((x) => x.id === a.qid);
        return '<li><span class="bad">✗</span> ' + esc(q.text) + "</li>";
      }).join("") + "</ul>" : "") +
      opsSummary(r) +
      "</section>" +
      L('<section class="card"><div class="card-head"><h2 class="card-title">История попыток</h2><span class="card-kicker">EXPRESS</span></div>') +
      journalHTML(st.rounds) + "</section>" +
      "</div>" +
      '<div class="actions"><button type="button" class="btn btn-primary" data-action="proceed" data-focus="proceed">' +
      (errors ? L("Повторить ошибки ({n})", { n: errors }) : L("Закрыть экспресс-дело")) + "</button></div>" +
      "</section>"
    );
  }

  function expressClosedView(st) {
    const first = st.rounds[0];
    return (
      '<section class="screen closed express-closed">' +
      stageTag(5, L("Экспресс-дело")) +
      heading(L("Экспресс-дело закрыто"), "closed-title") +
      '<p class="lead">' + (st.rounds.length === 1
        ? L("Все 3 вопроса — верно с первой попытки.")
        : L("С первой попытки: {n} из {m}. Ошибки исправлены за {r}.", {
            n: first.correct, m: first.total,
            r: (st.rounds.length - 1) + " " + plural(st.rounds.length - 1, L("повтор"), L("повтора"), L("повторов")) })) + "</p>" +
      '<div class="grid-2">' +
      L('<section class="card"><div class="card-head"><h2 class="card-title">История попыток</h2><span class="card-kicker">MASTERY TRACKER</span></div>') +
      journalHTML(st.rounds) + "</section>" +
      mapCard(L("Карта знаний")) +
      "</div>" +
      '<div class="actions">' +
      '<button type="button" class="btn btn-primary" data-action="new-case" data-focus="new-case">' + L("Открыть полное дело") + "</button>" +
      expressButton("express-again") +
      "</div></section>"
    );
  }

  function questionView(st, fb) {
    const q = st.question;
    const isEvidence = st.round.type === "evidence";
    const pct = Math.round((st.round.index / st.round.total) * 100);
    const levelDots = [1, 2, 3].map((l) => '<i class="' + (l <= q.level ? "on" : "") + '"></i>').join("");
    const options = q.options.map((opt, i) => {
      const sel = st.selected === i;
      if (fb) {
        // После ответа варианты заблокированы: верный — ✓, выбранный неверный — ✗ и пунктир
        const right = i === fb.correctOption, wrong = sel && !fb.correct;
        return (
          '<div class="option is-locked' + (right ? " is-right" : "") + (wrong ? " is-wrong" : "") + (sel ? " is-chosen" : "") + '">' +
          '<span class="opt-key" aria-hidden="true">' + (right ? "✓" : wrong ? "✗" : i + 1) + "</span>" +
          '<span class="opt-text">' + esc(opt) + "</span>" +
          (right ? L('<span class="opt-tag">верный ответ</span>') : wrong ? L('<span class="opt-tag">твой ответ</span>') : "") +
          "</div>"
        );
      }
      return (
        '<button type="button" class="option' + (sel ? " is-selected" : "") + '" data-action="select" data-index="' + i + '"' +
        ' data-focus="opt-' + i + '" aria-pressed="' + sel + '" aria-keyshortcuts="' + (i + 1) + '">' +
        '<span class="opt-key" aria-hidden="true">' + (i + 1) + "</span>" +
        '<span class="opt-text">' + esc(opt) + "</span>" +
        "</button>"
      );
    }).join("");

    const loc = LOCATIONS[q.topic];
    return (
      '<section class="screen question">' +
      stageTag(isEvidence ? 1 : 4, st.round.label) +
      '<div class="q-head">' +
      heading(L("Улика {n}", { n: st.round.qIndex + 1 }) + ' <span class="of">' + L("из {m}", { m: st.round.qTotal }) + "</span>") +
      L('<div class="progress" role="progressbar" aria-label="Прогресс раунда" aria-valuemin="0" aria-valuemax="') + st.round.total +
      '" aria-valuenow="' + st.round.index + '"><span style="width:' + pct + '%"></span></div>' +
      "</div>" +
      caseFile({ topic: q.topic, icon: loc.icon, place: loc.place, suspect: loc.suspect, role: loc.role, story: q.story,
        note: q.isRepeat ? L("повторный осмотр") : "", extra: adaBlock(Story.ada(st, null, BANK)) }) +
      '<article class="card evidence">' +
      L('<span class="task-label">Улика · что нужно установить</span>') +
      '<div class="chips">' +
      '<span class="chip chip-topic">' + esc(q.topicName) + "</span>" +
      '<span class="chip chip-level"><span class="dots" aria-hidden="true">' + levelDots + "</span>" + L("Уровень {n}", { n: q.level }) + "</span>" +
      (q.isFresh ? L('<span class="chip chip-fresh">✦ Новое задание · по слабой теме</span>') : "") +
      (q.isRepeat ? L('<span class="chip chip-repeat">↻ Повтор · в прошлом раунде ошибка</span>') : "") +
      "</div>" +
      '<p class="q-text">' + esc(q.text) + "</p>" +
      codeBlock(q.code) +
      "</article>" +
      L('<div class="options" role="group" aria-label="Варианты ответа">') + options + "</div>" +
      (fb ? verdictHTML(fb, q, st) : (q.hint
        ? '<div class="hint-box" role="note"><span class="hint-icon" aria-hidden="true">' + Art.icon("hint") + L('</span><p><b>Подсказка.</b> ') + esc(q.hint) + "</p></div>"
        : "") +
      '<div class="actions">' +
      '<button type="button" class="btn btn-primary" data-action="confirm" data-focus="confirm"' + (st.selected === null ? " disabled" : "") +
      L(">Зафиксировать ответ</button>") +
      (q.hint ? "" : '<button type="button" class="btn btn-ghost" data-action="hint" data-focus="hint">' + Art.icon("hint") + L(' Подсказка</button>')) +
      "</div>" +
      L('<p class="micro">Ответ проверится сразу<span class="kbd-only"> · клавиши 1–') + q.options.length + ", Enter</span></p>") +
      "</section>"
    );
  }

  // Итоги выездов на место (операций с кодом) в раунде
  function opsSummary(r) {
    if (!r.ops || !r.ops.length) return "";
    const first = r.ops.filter((o) => o.firstTry).length;
    return L('<h3 class="sub">Выезды на место · программы для дрона</h3><ul class="op-sum">') + r.ops.map((o) => {
      const l = Levels.byId(o.id);
      return '<li class="' + (o.firstTry ? "ok" : o.skipped ? "skip" : "warn") + '"><span>' + (l ? Art.icon(l.topic) + " " + esc(l.title) : esc(o.id)) + "</span><span>" +
        (o.skipped ? L("пропущено") : o.firstTry ? L("с первого запуска") : o.revealed ? L("по эталону") : L("запусков: {n}", { n: o.runs })) + "</span></li>";
    }).join("") + '</ul><p class="micro">' + L("С первого запуска: {n} из {m}. Это учитывается в освоении темы.", { n: first, m: r.ops.length }) + "</p>";
  }

  function analysisView(st) {
    const r = st.lastRound;
    const key = st.caseNumber + ":" + r.number;
    if (st.mode === "express" && scanned[key]) return expressResultView(st);
    if (!scanned[key]) {
      const steps = [
        L("Сопоставляю ответы с проверенной базой"),
        L("Ищу повторяющиеся заблуждения"),
        L("Сравниваю время ответов и смены выбора"),
        L("Обновляю нейропрофиль")
      ];
      return (
        '<section class="screen analysis">' +
        stageTag(2, r.label) +
        heading(L("Анализ раунда")) +
        '<div class="card scanner" aria-busy="true">' +
        '<div class="scanner-visual" aria-hidden="true"><span class="scan-beam"></span>' +
        Array.from({ length: 24 }, (_, i) => '<i style="--i:' + i + '"></i>').join("") + "</div>" +
        '<ol class="scan-steps">' + steps.map((s) => "<li>" + s + "</li>").join("") + "</ol>" +
        "</div>" +
        L('<div class="actions"><button type="button" class="btn btn-ghost" data-action="skip-scan" data-focus="skip-scan">Показать результат</button></div>') +
        "</section>"
      );
    }

    const roundAttempts = st.attempts.filter((a) => a.round === r.number && a.kind !== "op");
    const topics = Analyzer.roundTopics(roundAttempts, BANK);
    const patterns = Analyzer.scan(st.attempts, BANK);
    const wrongTopics = roundAttempts.filter((a) => !a.correct).map((a) => a.topic);
    const plan = st.nextPlan;
    const errors = r.wrong.length;

    const bars = topics.map((t) => {
      const p = Math.round((t.correct / t.total) * 100);
      return '<li><span class="bar-name">' + esc(t.name) + '</span><span class="bar"><span class="' +
        (t.correct === t.total ? "ok" : "bad") + '" style="width:' + p + '%"></span></span>' +
        '<span class="bar-val">' + t.correct + "/" + t.total + "</span></li>";
    }).join("");

    const patternHtml = patterns.length
      ? '<ul class="patterns">' + patterns.map((p) =>
          '<li class="pattern p-' + p.kind + '"><span class="p-sev" aria-hidden="true"></span><div><h3>' + esc(p.title) +
          "</h3><p>" + esc(p.text) + '</p><p class="p-evidence">' + L("Улики:") + " " +
          p.evidence.map((id) => "<code>" + esc(id.toUpperCase()) + "</code>").join(" ") + "</p></div></li>").join("") +
        "</ul>"
      : '<p class="empty">' + (errors ? L("Закономерностей в ошибках не найдено — ошибки единичные.") : L("Закономерностей в ошибках не найдено — ошибок нет.")) + "</p>";

    return (
      '<section class="screen analysis">' +
      stageTag(2, r.label) +
      heading(L("Анализ: раскрыто {n} из {m}", { n: r.correct, m: r.total })) +
      adaBlock(Story.ada(st, patterns, BANK)) +
      cityStrip(st) +
      '<div class="grid-2">' +
      L('<section class="card score-card" aria-label="Результат раунда">') +
      '<div class="score-row">' + scoreRing(r.correct, r.total) +
      '<div><p class="score-big">' + (errors ? errors + " " + plural(errors, L("ошибка"), L("ошибки"), L("ошибок")) + " — " + plural(errors, L("это след"), L("это следы"), L("это следы")) : L("Чистый раунд")) + "</p>" +
      '<p class="muted">' + (errors ? L("Каждая ошибка указывает на конкретное заблуждение. Разберём их по шагам.") : L("Все ответы совпали с проверенной базой.")) + "</p></div></div>" +
      '<ul class="bars">' + bars + "</ul>" +
      opsSummary(r) +
      "</section>" +
      mapCard(L("Карта знаний после раунда"), { highlight: wrongTopics }) +
      "</div>" +
      L('<section class="card" aria-label="Найденные закономерности">') +
      L('<div class="card-head"><h2 class="card-title">Найденные закономерности</h2><span class="card-kicker">TRACE SCANNER</span></div>') +
      patternHtml +
      L('<p class="micro">Выводы основаны только на ответах, времени, сменах выбора и подсказках.</p>') +
      "</section>" +
      (plan
        ? '<section class="card plan"><span class="card-kicker">SMART INVESTIGATION</span><p>' +
          L("Дальше: разбор {e}, затем повторное расследование — {r}", {
            e: errors + " " + plural(errors, L("ошибки"), L("ошибок"), L("ошибок")),
            r: "<b>" + L("{n} на повтор", { n: plan.repeat + " " + plural(plan.repeat, L("задача"), L("задачи"), L("задач")) }) + "</b>"
          }) +
          (plan.fresh ? " " + L("и {n} по слабым темам", { n: "<b>" + plan.fresh + " " + plural(plan.fresh, L("новое задание"), L("новых задания"), L("новых заданий")) + "</b>" }) : "") +
          ". " + L("Верно решённые задачи не повторяются.") + "</p></section>"
        : "") +
      '<div class="actions">' +
      '<button type="button" class="btn btn-primary" data-action="proceed" data-focus="proceed">' +
      (errors ? L("Начать разбор ошибок") : L("Закрыть дело")) + "</button>" +
      "</div>" +
      "</section>"
    );
  }

  function autopsyView(st) {
    const a = st.autopsy;
    const q = a.question;
    const key = st.caseNumber + ":" + st.lastRound.number + ":" + q.id;
    const ex = explanations[key];
    const steps = a.trace.map((s, i) => {
      const cls = i < a.diagnosis.failedStep ? "ok" : i === a.diagnosis.failedStep ? "fail" : "rest";
      const mark = cls === "ok" ? "✓" : cls === "fail" ? "!" : String(i + 1);
      return '<li class="step step-' + cls + '"><span class="step-mark" aria-hidden="true">' + mark + "</span><div><p>" + esc(s) + "</p>" +
        (cls === "fail" ? L('<p class="step-note">Здесь твой ответ разошёлся с верным ходом рассуждения.</p>') : "") +
        "</div></li>";
    }).join("");

    const source = !ex
      ? L('<p class="source">Формирую разбор…</p>')
      : '<p class="source">' + L("Источник: {src}", { src: ex.source === "llm" ? L("ИИ-разбор на основе проверенной базы") : L("проверенная база NEUROTRACE") }) +
        (ex.fallback ? " " + L("(ИИ недоступен — показан разбор из базы)") : "") + "</p>";

    return (
      '<section class="screen autopsy">' +
      stageTag(3, L("ошибка {n} из {m}", { n: a.index + 1, m: a.total })) +
      heading(L("Разбор ошибки: {place}", { place: esc(LOCATIONS[q.topic].place) })) +
      adaBlock(Story.ada(st, null, BANK)) +
      '<article class="card evidence">' +
      '<div class="chips"><span class="chip chip-topic">' + esc(q.topicName) + L('</span><span class="chip">Улика ') + esc(q.id.toUpperCase()) + "</span>" +
      (a.timesWrong > 1 ? '<span class="chip chip-repeat">' + L("Ошибка повторяется {n}-й раз", { n: a.timesWrong }) + "</span>" : "") +
      "</div>" +
      '<p class="q-text">' + esc(q.text) + "</p>" + codeBlock(q.code) +
      '<div class="compare">' +
      '<div class="cmp cmp-bad">' + falseStamp(false) + L('<span class="cmp-label">Твой ответ</span><span class="cmp-val">') + esc(q.options[a.chosen]) + "</span></div>" +
      L('<div class="cmp cmp-ok"><span class="cmp-label">✓ Верный ответ</span><span class="cmp-val">') + esc(q.options[a.correctOption]) + "</span></div>" +
      "</div></article>" +
      '<div class="grid-2">' +
      L('<section class="card" aria-label="Где свернуло рассуждение"><div class="card-head"><h2 class="card-title">Где свернуло рассуждение</h2><span class="card-kicker">ERROR AUTOPSY</span></div>') +
      '<ol class="steps">' + steps + "</ol></section>" +
      '<div class="stack">' +
      L('<section class="card diag" aria-label="Возможная причина"><h2 class="card-title">Возможная причина</h2>') +
      (ex
        ? '<p class="mis-chip">' + esc(ex.misconceptionTitle) + "</p><p>" + esc(ex.diagnosis) + "</p>" +
          (ex.aiText ? '<p class="ai-text">' + esc(ex.aiText) + "</p>" : "")
        : '<div class="skeleton"></div><div class="skeleton short"></div>') +
      source + "</section>" +
      (ex && ex.analogy
        ? L('<section class="card analogy"><h2 class="card-title">Бытовая аналогия</h2><p>') + esc(ex.analogy) + "</p></section>"
        : "") +
      L('<section class="card"><h2 class="card-title">Правило</h2><p>') + esc(a.explanation) + "</p>" +
      (openedHints[key]
        ? '<div class="hint-box" role="note"><span class="hint-icon" aria-hidden="true">' + Art.icon("hint") + L('</span><p><b>Подсказка.</b> ') + esc(a.hint) + "</p></div>"
        : '<button type="button" class="btn btn-ghost btn-sm" data-action="autopsy-hint" data-focus="autopsy-hint">' + Art.icon("hint") + L(' Показать подсказку</button>')) +
      "</section>" +
      "</div></div>" +
      L('<p class="micro">Эта задача вернётся в повторном расследовании.</p>') +
      '<div class="actions"><button type="button" class="btn btn-primary" data-action="proceed" data-focus="proceed">' +
      (a.index + 1 < a.total ? L("Следующая ошибка") : L("Начать повторное расследование")) + "</button></div>" +
      "</section>"
    );
  }

  function closedView(st) {
    if (st.mode === "express") return expressClosedView(st);
    const stats = Analyzer.misconceptionStats(st.attempts, BANK);
    const fixed = st.rounds.reduce((n, r) => n + r.wrong.length, 0);
    const journal = st.rounds.map((r) =>
      '<li class="' + (r.wrong.length ? "j-bad" : "j-ok") + '"><span class="j-label">' + esc(r.label) +
      '</span><span class="j-score">' + r.correct + "/" + r.total + "</span></li>").join("");
    return (
      '<section class="screen closed">' +
      stageTag(5) +
      '<div class="closed-hero">' +
      heading(L("Дело № {n} закрыто", { n: profile.casesOpened }), "closed-title") +
      '<ol class="final-clues">' + Story.FINAL_CLUES.map((c, i) => '<li style="--i:' + i + '">' + esc(c) + "</li>").join("") + "</ol>" +
      '<p class="killer" style="--i:' + Story.FINAL_CLUES.length + '">' +
      '<span class="killer-art">' + Art.portrait(TOPICS.find((t) => LOCATIONS[t.id].suspect === Story.KILLER).id, "is-killer") + "</span>" +
      L('<span class="killer-label">Убийца</span>') +
      '<span class="killer-name">' + esc(Story.KILLER) + L('</span><span class="stamp" aria-hidden="true">виновна</span></p>') +
      '<p class="final-motive" style="--i:' + (Story.FINAL_CLUES.length + 1) + '">' + esc(Story.MOTIVE) + " " + esc(Story.finaleSummary(st)) + "</p>" +
      '<p class="sr-only">' + esc(Story.finale(st, BANK)) + "</p>" +
      "</div>" +
      cityStrip(st) +
      '<div class="grid-2">' +
      L('<section class="card"><div class="card-head"><h2 class="card-title">Журнал расследования</h2><span class="card-kicker">MASTERY TRACKER</span></div>') +
      '<ol class="journal">' + journal + "</ol>" +
      (stats.length
        ? L('<h3 class="sub">Заблуждения этого дела</h3><ul class="mis-list">') + stats.map((m) =>
            '<li><span class="' + (m.resolved ? "ok" : "bad") + '">' + (m.resolved ? "✓" : "✗") + "</span> " + esc(m.title) + "</li>").join("") + "</ul>"
        : "") +
      '<p class="muted">' + L("Ошибок найдено и исправлено: {n}.", { n: fixed }) + "</p>" +
      "</section>" +
      mapCard(L("Карта знаний")) +
      "</div>" +
      L('<div class="actions"><button type="button" class="btn btn-primary" data-action="new-case" data-focus="new-case">Новое дело</button>') +
      L('<button type="button" class="btn btn-ghost" data-action="nav-profile" data-focus="closed-profile">Нейропрофиль</button></div>') +
      "</section>"
    );
  }

  function profileView() {
    const m = topicMastery();
    const all = profile.attempts;
    const correct = all.filter((a) => a.correct).length;
    const stats = Analyzer.misconceptionStats(all, BANK);
    const weakest = m.filter((t) => t.status !== "unseen").sort((a, b) => a.mastery - b.mastery)[0];
    const st = engine.getState();
    const active = caseActive(st);
    const rows = m.map((t) =>
      '<li class="mt-row"><span class="mt-name">' + esc(t.name) + "</span>" +
      '<span class="bar"><span style="width:' + t.mastery + "%;background:" + KnowledgeMap.COLORS[t.status] + '"></span></span>' +
      '<span class="mt-val">' + (t.status === "unseen" ? "—" : t.mastery + "%") + "</span>" +
      '<span class="mt-status">' + KnowledgeMap.STATUS_TEXT[t.status] + (t.attempts ? " · " + L("верно {n} из {m}", { n: t.correct, m: t.attempts }) : "") + "</span></li>").join("");

    return (
      '<section class="screen profile">' +
      '<p class="stage-tag"><span class="stage-dot"></span>NEURAL PROFILE</p>' +
      heading(L("Нейропрофиль")) +
      '<div class="stats">' +
      '<div class="stat"><b>' + profile.casesOpened + L("</b><span>дел открыто</span></div>") +
      '<div class="stat"><b>' + profile.casesClosed + L("</b><span>дел закрыто</span></div>") +
      '<div class="stat"><b>' + all.length + L("</b><span>ответов</span></div>") +
      '<div class="stat"><b>' + profile.attempts.filter((a) => a.kind === "op").length + L("</b><span>программ для дрона</span></div>") +
      '<div class="stat"><b>' + (all.length ? Math.round((correct / all.length) * 100) : 0) + L("%</b><span>точность</span></div>") +
      "</div>" +
      '<section class="card growth-card" aria-label="' + L("Траектория знаний") + '"><div class="card-head"><h2 class="card-title">' + L("Траектория знаний") +
      '</h2><span class="card-kicker">MASTERY TRACKER</span></div>' + Growth.html(profile.attempts, BANK, { topicName: (tp) => topicName(tp.id) }) + "</section>" +
      '<div class="grid-2">' + mapCard(L("Карта знаний")) +
      L('<section class="card" aria-label="Освоение тем"><div class="card-head"><h2 class="card-title">Освоение тем</h2><span class="card-kicker">MASTERY TRACKER</span></div>') +
      '<ul class="mastery">' + rows + "</ul>" +
      (weakest && weakest.status !== "mastered"
        ? L('<p class="focus-note">Фокус: <b>') + esc(weakest.name) + L("</b> — здесь освоение ниже всего.</p>")
        : "") +
      L('<p class="micro">Верный ответ поднимает освоение на половину оставшегося пути (с подсказкой — на четверть), ошибка снижает вдвое.</p>') +
      "</section></div>" +
      L('<section class="card" aria-label="Заблуждения за всё время"><div class="card-head"><h2 class="card-title">Заблуждения за всё время</h2><span class="card-kicker">TRACE SCANNER</span></div>') +
      (stats.length
        ? '<ul class="mis-table">' + stats.map((x) =>
            '<li><span class="mis-count">' + x.count + "×</span><span>" + esc(x.title) + '</span><span class="' +
            (x.resolved ? "ok" : "bad") + '">' + (x.resolved ? L("✓ исправлено") : L("✗ активно")) + "</span></li>").join("") + "</ul>"
        : L('<p class="empty">Пока нет данных — открой первое дело.</p>')) +
      "</section>" +
      '<div class="actions">' +
      (active ? resumeButton(st, "pf-go") : L('<button type="button" class="btn btn-primary" data-action="new-case" data-focus="pf-go">Открыть дело</button>')) +
      (all.length ? L('<button type="button" class="btn btn-danger" data-action="reset-profile" data-focus="reset">Сбросить профиль</button>') : "") +
      "</div>" +
      L('<p class="honesty">Данные хранятся только в этом браузере (LocalStorage) и никуда не отправляются.</p>') +
      "</section>"
    );
  }

  // ───────── Рендер ─────────

  function renderStepper(st) {
    const el = $("#stepper");
    if (view !== "case") { el.hidden = true; return; }
    el.hidden = false;
    const cur = stageIndex(st);
    // Экспресс-дело: без разбора ошибок по шагам — 5 этапов
    const shown = STAGES.map((s, i) => i).filter((i) => st.mode !== "express" || i !== 3);
    el.innerHTML = shown.map((i, n) =>
      '<li class="' + (i < cur ? "done" : i === cur ? "now" : "") + '"' + (i === cur ? ' aria-current="step"' : "") + ">" +
      '<span class="st-n" aria-hidden="true">' + (i < cur ? "✓" : n + 1) + '</span><span class="st-label">' + STAGES[i][0] + "</span></li>").join("");
  }

  // Статичные надписи страницы и переключатель языка
  function applyStatic() {
    document.documentElement.lang = I18N.get();
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      if (!el.hasAttribute("data-ru")) el.setAttribute("data-ru", el.textContent);
      el.textContent = L(el.getAttribute("data-ru"));
    });
    document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
      el.setAttribute("aria-label", L(el.getAttribute("data-i18n-aria")));
    });
    const desc = document.querySelector('meta[name="description"]');
    if (desc) {
      if (!desc.hasAttribute("data-ru")) desc.setAttribute("data-ru", desc.content);
      desc.content = L(desc.getAttribute("data-ru"));
    }
    const sw = $("#lang-switch");
    if (sw) {
      sw.innerHTML = I18N.LANGS.map((l) =>
        '<button type="button" class="lang-btn' + (l.id === I18N.get() ? " is-active" : "") + '" data-lang="' + l.id +
        '" lang="' + l.html + '" aria-pressed="' + (l.id === I18N.get()) + '" title="' + l.name + '">' + l.label + "</button>").join("");
    }
  }

  // Смена языка: сохраняем выбор и перезагружаем страницу — дело и профиль хранятся в браузере
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".lang-btn");
    if (!b || b.classList.contains("is-active")) return;
    I18N.set(b.getAttribute("data-lang"));
    document.body.classList.add("is-switching");
    setTimeout(() => location.reload(), 180);
  });

  function renderChrome() {
    $("#nav-case").classList.toggle("is-active", view === "case");
    $("#nav-profile").classList.toggle("is-active", view === "profile");
    const chip = $("#ai-chip");
    if (AI.isConnected()) {
      chip.textContent = L("ИИ-разбор подключён");
      chip.className = "ai-chip is-on";
    } else {
      chip.textContent = L("ИИ: локальная база");
      chip.className = "ai-chip";
      chip.title = L("Серверная функция ИИ не подключена — разборы берутся из проверенной базы");
    }
  }

  // Тот же экран в другом состоянии (код сработал, сканирование закончилось) — без перехода
  function pageKey(key) {
    return String(key).replace(/:(solved|res|scan)$/, "");
  }

  function screenKey(st) {
    if (view !== "case") return view;
    if (feedback) return feedback.key; // вердикт — тот же экран, без перехода
    if (briefing) return "briefing";
    const parts = [st.phase, st.caseNumber];
    if (st.round) parts.push(st.round.number, st.round.index);
    if (st.operation && st.operation.solved) parts.push("solved");
    if (st.autopsy) parts.push(st.autopsy.index);
    if (st.phase === "analysis") parts.push(scanned[st.caseNumber + ":" + st.lastRound.number] ? "res" : "scan");
    return parts.join(":");
  }

  // Переход между экранами: старый уходит (opacity + сдвиг), прокрутка наверх, пока его не видно,
  // затем новый въезжает. Перерисовка того же экрана — мгновенная.
  const LEAVE_MS = 200;
  let leaving = null; // { focusId } пока старый экран уходит

  function render(focusId) {
    if (leaving) { if (focusId) leaving.focusId = focusId; return; } // отрисуем свежее состояние после ухода
    const old = $("#screen .screen");
    const next = engine.getState();
    const nextKey = view === "case" && !briefing && next.phase === "idle" ? "home" : screenKey(next);
    if (old && lastKey !== null && (forceEnter || pageKey(nextKey) !== pageKey(lastKey)) && !reduceMotion()) {
      leaving = { focusId };
      old.classList.remove("is-entering");
      old.classList.add("is-leaving");
      old.inert = true; // уходящий экран не реагирует ни на касания, ни на клавиатуру
      document.body.classList.add("is-switching");
      setTimeout(() => {
        const f = leaving.focusId;
        leaving = null;
        document.body.classList.remove("is-switching");
        paint(f);
      }, LEAVE_MS);
      return;
    }
    paint(focusId);
  }

  function paint(focusId) {
    const tip = document.querySelector(".km-tip");
    if (tip) tip.classList.remove("is-on");
    const st = engine.getState();
    const active = document.activeElement;
    const keep = focusId || (active && active.getAttribute && active.getAttribute("data-focus"));

    clearScan();
    OpsUI.unmount();
    let html;
    if (view === "profile") html = profileView();
    else if (view === "case" && briefing) html = briefingView();
    else if (view === "case" && feedback) html = questionView(feedback.st, feedback);
    else if (view === "case" && st.phase !== "idle") {
      html = { question: questionView, operation: OpsUI.view, analysis: analysisView, autopsy: autopsyView, closed: closedView }[st.phase](st);
    } else {
      view = "home";
      html = homeView(st);
    }
    $("#screen").innerHTML = html;
    if (view === "case" && !briefing && st.phase === "operation") OpsUI.mount();
    document.querySelectorAll("#screen .growth").forEach((g) => Growth.mount(g, { startAtZero: !reduceMotion() && view === "home" }));
    if (view === "home") {
      const animate = (forceEnter || screenKey(st) !== lastKey) && !reduceMotion();
      drawThreads(animate);
      // Шрифты и раскладка могут сдвинуть булавки — перерисуем нити без анимации
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (view === "home") drawThreads(animate); });
    }
    renderStepper(st);
    renderChrome();
    if (view === "home") Rain.start(); else Rain.stop();

    const key = screenKey(st);
    const scr = $("#screen .screen");
    if (key !== lastKey || forceEnter) {
      lastKey = key;
      forceEnter = false;
      if (scr) scr.classList.add("is-entering");
      setupReveal();
      if (view === "profile" && !reduceMotion()) document.querySelectorAll("#screen .growth").forEach((g) => { g._full(); setTimeout(() => g._play(), 300); });
      const h = $("#screen-title");
      if (h) h.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      onEnter(st);
    } else {
      if (scr) scr.classList.add("reveal-done"); // перерисовка того же экрана — без повторной анимации
      document.querySelectorAll("#screen .b-rev").forEach((el) => el.classList.add("is-in"));
      document.querySelectorAll("#screen .growth").forEach((g) => g._full && g._full());
      if (keep) {
        const el = document.querySelector('[data-focus="' + keep + '"]');
        if (el && !el.disabled) el.focus({ preventScroll: true });
      }
      // Анализ ещё «сканирует» — продолжаем анимацию после перерисовки
      if (view === "case" && st.phase === "analysis" && !scanned[st.caseNumber + ":" + st.lastRound.number]) {
        runScan(st.caseNumber + ":" + st.lastRound.number);
      }
    }
  }

  // ───────── Анимации появления ─────────

  let revealObserver = null;
  let onStoryScroll = null;

  // Предмет доски показан: дотягиваем к нему нить, график — проигрываем
  function onRevealed(el) {
    const g = el.querySelector(".growth");
    if (g && g._play && !reduceMotion()) setTimeout(() => g._play(), 350);
  }

  function setupReveal() {
    if (revealObserver) { revealObserver.disconnect(); revealObserver = null; }
    if (onStoryScroll) { window.removeEventListener("scroll", onStoryScroll); window.removeEventListener("resize", onStoryScroll); onStoryScroll = null; }
    const items = document.querySelectorAll("#screen .reveal, #screen .scene-block, #screen .b-rev");
    if (!items.length) return;
    if (reduceMotion() || !("IntersectionObserver" in window)) {
      items.forEach((el) => { el.classList.add("is-in"); onRevealed(el); });
    } else {
      revealObserver = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add("is-in");
            onRevealed(en.target);
            revealObserver.unobserve(en.target);
          }
        });
      }, { threshold: 0.12, rootMargin: "0px 0px -4% 0px" });
      items.forEach((el) => revealObserver.observe(el));
    }
    // Красная нить сюжета растёт по мере прокрутки
    const story = $("#screen .story-scroll");
    if (story) {
      onStoryScroll = () => {
        const r = story.getBoundingClientRect();
        const total = r.height - window.innerHeight * 0.5;
        const p = Math.min(1, Math.max(0, (window.innerHeight * 0.5 - r.top) / Math.max(1, total)));
        story.style.setProperty("--p", p.toFixed(3));
      };
      window.addEventListener("scroll", onStoryScroll, { passive: true });  // без CSS-перехода: нить идёт ровно с прокруткой
      window.addEventListener("resize", onStoryScroll);
      onStoryScroll();
    }
  }

  function scrollToScene(el, focusSel) {
    if (!el) return;
    el.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
    el.classList.add("is-in");
    if (focusSel) {
      const f = el.querySelector(focusSel);
      if (f) setTimeout(() => f.focus({ preventScroll: true }), reduceMotion() ? 0 : 500);
    }
  }

  function announce(text) {
    const live = $("#live");
    live.textContent = "";
    setTimeout(() => { live.textContent = text; }, 60);
  }

  function clearScan() {
    scanTimers.forEach(clearTimeout);
    scanTimers = [];
  }

  function onEnter(st) {
    if (view !== "case" || briefing) return;
    if (st.phase === "analysis") {
      const key = st.caseNumber + ":" + st.lastRound.number;
      if (!scanned[key]) runScan(key);
      else announce(L("Раскрыто улик: {n} из {m}", { n: st.lastRound.correct, m: st.lastRound.total }));
    } else if (st.phase === "autopsy") {
      loadExplanation(st);
    } else if (st.phase === "closed") {
      announce(L("Дело закрыто."));
    }
  }

  function runScan(key) {
    const items = document.querySelectorAll(".scan-steps li");
    const delay = reduceMotion() ? 0 : 420;
    announce(L("Анализирую ответы…"));
    items.forEach((li, i) => {
      scanTimers.push(setTimeout(() => li.classList.add("done"), delay * (i + 1)));
    });
    scanTimers.push(setTimeout(() => {
      scanned[key] = true;
      render();
    }, delay * (items.length + 1) + (reduceMotion() ? 0 : 250)));
  }

  function loadExplanation(st) {
    const a = st.autopsy;
    const key = st.caseNumber + ":" + st.lastRound.number + ":" + a.question.id;
    if (explanations[key]) return;
    AI.explain({
      bank: BANK,
      question: a.question,
      chosen: a.chosen,
      correctOption: a.correctOption,
      diagnosis: a.diagnosis,
      trace: a.trace,
      hint: a.hint
    }).then((res) => {
      explanations[key] = res;
      const cur = engine.getState();
      if (view === "case" && cur.phase === "autopsy" && cur.autopsy.question.id === a.question.id) {
        render();
        announce(L("Возможная причина: {text}", { text: res.diagnosis }));
      }
    });
  }

  // ───────── Действия ─────────

  function persist() {
    Store.save(engine.exportState(), profile);
  }

  function act(fn, opts) {
    opts = opts || {};
    if (opts.guard !== false) {
      if (locked) return;
      locked = true;
      setTimeout(() => { locked = false; }, 350);
    }
    fn();
    persist();
    render(opts.focus);
  }

  function confirmAnswer() {
    const shown = engine.getState();
    const before = shown.attempts.length;
    engine.confirm();
    const after = engine.getState().attempts;
    if (after.length > before) {
      const a = after[after.length - 1];
      profile.attempts.push(Object.assign({}, a, { caseNo: profile.casesOpened, at: Date.now() }));
      // Правильность уже проверил движок по проверенной базе; здесь только показываем её
      const src = BANK.QUESTIONS.find((x) => x.id === a.qid);
      const d = !a.correct && src.diagnoses ? src.diagnoses[a.chosen] : null;
      feedback = {
        st: Object.assign({}, shown, { selected: a.chosen }),
        key: lastKey,
        correct: a.correct,
        chosen: a.chosen,
        correctOption: src.correct,
        explanation: src.explanation,
        diagnosis: d ? d.text : ""
      };
    }
  }

  // Вердикт мог оказаться ниже края экрана (телефон) — докручиваем ровно до него
  function showVerdict() {
    const v = $(".verdict");
    if (!v) return;
    const r = v.getBoundingClientRect();
    if (r.bottom > window.innerHeight || r.top < 0) v.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "nearest" });
  }

  // «Покажи наглядно»: код вопроса проигрывается по шагам прямо под вердиктом
  function showViz() {
    if (!feedback) return;
    const area = $("#viz-area");
    const q = feedback.st.question;
    const built = Viz.build(q.code);
    if (!area || !built) return;
    area.innerHTML = Viz.html(q.options[feedback.correctOption], built);
    Viz.play(area.firstElementChild, built);
    const btn = document.querySelector('[data-action="viz"]');
    if (btn) btn.textContent = L("⟲ Показать ещё раз");
    area.firstElementChild.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "nearest" });
  }

  function closeFeedback() {
    feedback = null;
  }

  function proceed() {
    const st0 = engine.getState();
    const before = st0.phase;
    if (before === "operation" && !st0.operation.solved) engine.opSkip();
    else engine.proceed();
    if (before === "operation") {
      const after = engine.getState().attempts;
      if (after.length > st0.attempts.length) {
        profile.attempts.push(Object.assign({}, after[after.length - 1], { caseNo: profile.casesOpened, at: Date.now() }));
        delete profile.opsDrafts[st0.operation.id];
      }
    }
    if (before !== "closed" && engine.getState().phase === "closed" && engine.getState().mode !== "express") profile.casesClosed += 1;
  }

  // ───────── Папка с досье: анимация открытия дела ─────────
  // Папка опускается, обложка раскрывается в 3D, камера въезжает в страницу.
  // Действие выполняется, когда обложка открыта, — под папкой уже нужный экран.
  let dossierBusy = false;
  function dossier(caseNo, status, then) {
    if (reduceMotion() || dossierBusy) { then(); return; }
    dossierBusy = true;
    const lines = [
      [L("Дело"), "№ " + caseNo],
      [L("Объект"), L("проф. И. Воронов")],
      [L("Место"), L("башня «Нейрон», 23:52")],
      [L("Подозреваемых"), "5"],
      [L("Статус"), status]
    ];
    const el = document.createElement("div");
    el.className = "dossier";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML =
      '<div class="ds-stage"><div class="ds-folder">' +
      '<div class="ds-inside">' +
      '<span class="ds-clip"></span>' +
      '<div class="ds-photo">' + Art.scene("line0") + "</div>" +
      '<dl class="ds-lines">' + lines.map((l, i) => '<div style="--l:' + i + '"><dt>' + l[0] + "</dt><dd>" + esc(l[1]) + "</dd></div>").join("") + "</dl>" +
      '<span class="ds-bars"><i></i><i></i><i></i></span>' +
      "</div>" +
      '<div class="ds-cover">' +
      '<div class="ds-front"><span class="ds-tab">' + L("ДЕЛО № {n} · ВОРОНОВ", { n: caseNo }) + "</span>" +
      '<span class="ds-title">' + L("Дело № {n}", { n: caseNo }) + '</span><span class="ds-sub">' + L("Нейрополис · отдел расследований") + "</span>" +
      L('<span class="ds-stamp">секретно</span><span class="ds-string"></span></div>') +
      '<div class="ds-back"><span class="ds-pocket"></span></div>' +
      "</div></div></div>";
    document.body.appendChild(el);
    document.body.classList.add("has-dossier");
    let done = false, acted = false;
    const doAct = () => { if (!acted) { acted = true; then(); } };
    const finish = () => {
      if (done) return;
      done = true;
      doAct();
      el.remove();
      document.body.classList.remove("has-dossier");
      dossierBusy = false;
    };
    // Нажатие — пропустить
    el.addEventListener("click", finish);
    setTimeout(() => { if (!done) { doAct(); el.classList.add("is-out"); } }, 1150);
    setTimeout(finish, 1650);
  }

  function openNewCase() {
    if (caseActive(engine.getState()) &&
        !window.confirm(L("Текущее дело не завершено. Открыть новое? Уже данные ответы останутся в нейропрофиле."))) return;
    dossier(profile.casesOpened + 1, L("открыто"), startNewCase);
  }

  function openExpress() {
    if (caseActive(engine.getState()) &&
        !window.confirm(L("Текущее дело не завершено. Открыть экспресс-дело? Уже данные ответы останутся в нейропрофиле."))) return;
    act(() => {
      engine.start({ express: true });
      briefing = true;
      view = "case";
      forceEnter = true;
      feedback = null;
    });
  }

  function startNewCase() {
    act(() => {
      profile.casesOpened += 1;
      engine.start();
      briefing = true;
      view = "case";
      forceEnter = true;
      feedback = null;
    });
  }

  // Подсказка темы на карте знаний: наведение, фокус с клавиатуры или касание
  let kmTip = null;
  function showTopicTip(node) {
    if (!kmTip) {
      kmTip = document.createElement("div");
      kmTip.className = "km-tip";
      kmTip.setAttribute("role", "tooltip");
      document.body.appendChild(kmTip);
    }
    kmTip.innerHTML = "<b>" + esc(node.getAttribute("data-tip-title")) + '</b><span class="kt-status">' +
      esc(node.getAttribute("data-tip-status")) + "</span>" + esc(node.getAttribute("data-tip"));
    const r = node.getBoundingClientRect();
    const w = kmTip.offsetWidth, h = kmTip.offsetHeight;
    const x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    const y = r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8;
    kmTip.style.left = x + "px";
    kmTip.style.top = y + "px";
    kmTip.classList.add("is-on");
  }
  function hideTopicTip() { if (kmTip) kmTip.classList.remove("is-on"); }
  const tipNode = (e) => e.target.closest && e.target.closest(".km-node[data-tip]");
  document.addEventListener("pointerover", (e) => { const n = tipNode(e); if (n) showTopicTip(n); });
  document.addEventListener("pointerout", (e) => { const n = tipNode(e); if (n && !n.contains(e.relatedTarget)) hideTopicTip(); });
  document.addEventListener("focusin", (e) => { const n = tipNode(e); if (n) showTopicTip(n); else hideTopicTip(); });
  document.addEventListener("focusout", (e) => { if (tipNode(e)) hideTopicTip(); });
  window.addEventListener("scroll", hideTopicTip, { passive: true });

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn || btn.disabled) return;
    const action = btn.getAttribute("data-action");
    if (action.indexOf("op-") === 0) { OpsUI.handle(action, btn); return; }
    switch (action) {
      case "home": act(() => { view = "home"; briefing = false; }); break;
      case "nav-case":
        act(() => { view = caseActive(engine.getState()) || briefing ? "case" : "home"; });
        break;
      case "nav-profile": act(() => { view = "profile"; }); break;
      case "resume": dossier(profile.casesOpened, L("в работе"), () => act(() => { view = "case"; })); break;
      case "new-case": openNewCase(); break;
      case "express": openExpress(); break;
      case "begin": act(() => { briefing = false; }); break;
      case "story-next": scrollToScene(document.querySelector('.scene-block[data-scene="1"]')); break;
      case "story-skip": {
        document.querySelectorAll(".scene-block").forEach((el) => el.classList.add("is-in"));
        scrollToScene(document.querySelector(".scene-block.sk-task"), '[data-action="begin"]');
        break;
      }
      case "select": {
        const i = Number(btn.getAttribute("data-index"));
        act(() => engine.select(i), { guard: false, focus: "opt-" + i });
        break;
      }
      case "hint": act(() => engine.useHint(), { focus: "confirm" }); break;
      case "autopsy-hint": {
        const st = engine.getState();
        if (st.phase !== "autopsy") break;
        act(() => { openedHints[st.caseNumber + ":" + st.lastRound.number + ":" + st.autopsy.question.id] = true; }, { guard: false });
        break;
      }
      case "confirm": act(confirmAnswer, { focus: "fb-next" }); showVerdict(); break;
      case "fb-next": act(closeFeedback); break;
      case "viz": showViz(); break;
      case "proceed": act(proceed); break;
      case "skip-scan": {
        const st = engine.getState();
        clearScan();
        act(() => { scanned[st.caseNumber + ":" + st.lastRound.number] = true; });
        break;
      }
      case "reset-profile":
        if (window.confirm(L("Удалить нейропрофиль и текущее дело из этого браузера?"))) {
          Store.clear();
          window.location.reload();
        }
        break;
    }
  });

  document.addEventListener("keydown", (e) => {
    if (view !== "case" || briefing || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    if (feedback) {
      const tag0 = e.target && e.target.tagName;
      if (e.key === "Enter" && tag0 !== "BUTTON" && tag0 !== "A") { e.preventDefault(); act(closeFeedback); }
      return;
    }
    const st = engine.getState();
    if (st.phase === "question" && /^[1-9]$/.test(e.key)) {
      const i = Number(e.key) - 1;
      if (i < st.question.options.length) {
        e.preventDefault();
        act(() => engine.select(i), { guard: false, focus: "opt-" + i });
      }
      return;
    }
    if (e.key !== "Enter") return;
    const card = e.target.closest && e.target.closest('[data-action="select"]');
    if (card && st.phase === "question") {
      e.preventDefault();
      const i = Number(card.getAttribute("data-index"));
      act(() => { engine.select(i); confirmAnswer(); }, { focus: "fb-next" }); showVerdict();
      return;
    }
    const tag = e.target && e.target.tagName;
    if (tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "TEXTAREA") return;
    if (st.phase === "question" && st.selected !== null) {
      e.preventDefault();
      act(confirmAnswer, { focus: "fb-next" }); showVerdict();
    } else if (st.phase === "autopsy" || (st.phase === "analysis" && scanned[st.caseNumber + ":" + st.lastRound.number])) {
      e.preventDefault();
      act(proceed);
    }
  });

  OpsUI.init({
    esc,
    caseFile,
    locations: LOCATIONS,
    adaBlock,
    heading,
    stageTag,
    announce,
    drafts: profile.opsDrafts,
    persist,
    misTitle: (k) => (MISCONCEPTIONS[k] ? MISCONCEPTIONS[k].title : k),
    operation: () => engine.getState().operation,
    onRun(ok, misconception) { engine.opRun({ ok, misconception }); persist(); },
    onHint() { engine.useHint(); persist(); },
    onReveal() { engine.opReveal(); persist(); },
    onSkip() { act(proceed); }
  });

  $("#build").textContent = L("сборка {v}", { v: VERSION });
  applyStatic();
  render();
})();
