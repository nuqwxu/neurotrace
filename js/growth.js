/*
 * NEUROTRACE — «Траектория знаний»: как менялось освоение тем ответ за ответом.
 *
 * Growth.html(attempts, bank, opts)  → разметка (SVG-график + панель «было → стало» + ползунок)
 * Growth.mount(root)                → проигрывание, ползунок, наведение
 *
 * Освоение после каждого ответа считается той же функцией Analyzer.mastery, что и карта знаний,
 * поэтому график честно повторяет её значения. Без ответов показывается пример — он подписан.
 */
const Growth = (function () {
  "use strict";
  const t = (s, v) => (typeof I18N !== "undefined" ? I18N.t(s, v) : s);
  const COLORS = { vars: "#D9B36C", loops: "#6FA8C9", cond: "#8DBF7F", arrays: "#B98BC4", funcs: "#E08A5B" };
  const W = 760, H = 330, X0 = 44, X1 = 620, Y0 = 24, Y1 = 262;
  const MASTERED = 75, WEAK = 40;
  const store = new WeakMap();

  function esc(v) {
    return String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  // Пример для пустого профиля: два дела, ошибки в циклах и массивах, исправление на повторе.
  function demo() {
    const seq = [
      ["vars", 1], ["loops", 0], ["cond", 1], ["vars", 1], ["loops", 0], ["loops", 1], ["cond", 0], ["arrays", 0], ["arrays", 1], ["funcs", 1],
      ["loops", 1], ["loops", 1], ["cond", 1], ["arrays", 0], ["arrays", 1],
      ["vars", 1], ["loops", 1], ["cond", 1], ["vars", 1], ["loops", 1], ["cond", 1], ["arrays", 1], ["arrays", 1], ["funcs", 0], ["funcs", 1], ["funcs", 1]
    ];
    return seq.map((x, i) => ({ topic: x[0], correct: !!x[1], kind: "q", hintUsed: false, caseNo: i < 15 ? 1 : 2, qid: x[0][0] + "?" }));
  }

  function build(attempts, bank) {
    const series = {};
    bank.TOPICS.forEach((tp) => { series[tp.id] = [0]; });
    const seen = {};
    const firstSeen = {};
    for (let k = 1; k <= attempts.length; k++) {
      const m = Analyzer.mastery(attempts.slice(0, k), bank);
      m.forEach((x) => { series[x.topic].push(x.mastery); });
      const tp = attempts[k - 1].topic;
      if (!seen[tp]) { seen[tp] = true; firstSeen[tp] = k; }
    }
    return { series, firstSeen, n: attempts.length };
  }

  const xAt = (k, n) => X0 + (n ? (k / n) * (X1 - X0) : 0);
  const yAt = (v) => Y1 - (v / 100) * (Y1 - Y0);

  function html(attempts, bank, opts) {
    opts = opts || {};
    const isDemo = !attempts.length;
    const list = isDemo ? demo() : attempts;
    const data = build(list, bank);
    const n = data.n;
    const names = {};
    bank.TOPICS.forEach((tp) => { names[tp.id] = opts.topicName ? opts.topicName(tp) : tp.name; });

    // Полосы зон и сетка
    const grid = [0, 25, 50, 75, 100].map((v) =>
      '<line class="gr-grid" x1="' + X0 + '" x2="' + X1 + '" y1="' + yAt(v) + '" y2="' + yAt(v) + '"/>' +
      '<text class="gr-ax" x="' + (X0 - 8) + '" y="' + (yAt(v) + 4) + '" text-anchor="end">' + v + "%</text>").join("");
    const zones =
      '<rect class="gr-zone gr-zone-ok" x="' + X0 + '" y="' + Y0 + '" width="' + (X1 - X0) + '" height="' + (yAt(MASTERED) - Y0) + '"/>' +
      '<rect class="gr-zone gr-zone-weak" x="' + X0 + '" y="' + yAt(WEAK) + '" width="' + (X1 - X0) + '" height="' + (Y1 - yAt(WEAK)) + '"/>' +
      '<text class="gr-zl gr-zl-ok" x="' + (X0 + 8) + '" y="' + (Y0 + 14) + '">' + esc(t("освоено · от {p}%", { p: MASTERED })) + "</text>" +
      '<text class="gr-zl gr-zl-weak" x="' + (X0 + 8) + '" y="' + (Y1 - 8) + '">' + esc(t("слабое место · ниже {p}%", { p: WEAK })) + "</text>";

    // Границы дел
    let cases = "";
    for (let k = 1; k < n; k++) {
      if (list[k].caseNo !== list[k - 1].caseNo) {
        const x = xAt(k, n);
        cases += '<line class="gr-case" x1="' + x + '" x2="' + x + '" y1="' + (Y0 - 8) + '" y2="' + Y1 + '"/>' +
          '<text class="gr-case-l" x="' + (x + 5) + '" y="' + (Y0 - 10) + '">' + esc(t("дело № {n}", { n: list[k].caseNo })) + "</text>";
      }
    }
    if (n && list[0].caseNo) cases += '<text class="gr-case-l" x="' + (X0 + 2) + '" y="' + (Y0 - 10) + '">' + esc(t("дело № {n}", { n: list[0].caseNo })) + "</text>";

    // Кривые: область под линией + линия; рисуются только с первого ответа по теме
    const curves = bank.TOPICS.map((tp) => {
      const s = data.series[tp.id];
      const from = data.firstSeen[tp.id];
      if (!from) return "";
      const pts = [];
      for (let k = from - 1; k <= n; k++) pts.push([xAt(k, n), yAt(s[k])]);
      const d = "M" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L");
      const area = d + " L" + pts[pts.length - 1][0].toFixed(1) + " " + Y1 + " L" + pts[0][0].toFixed(1) + " " + Y1 + " Z";
      return '<g class="gr-topic" data-topic="' + tp.id + '" style="--c:' + COLORS[tp.id] + '">' +
        '<path class="gr-area" d="' + area + '"/><path class="gr-line" d="' + d + '"/></g>';
    }).join("");

    // Лента ответов: каждый ответ — штрих цвета темы, ошибка — красный штрих с ✗
    const tickW = Math.max(2, Math.min(10, (X1 - X0) / Math.max(n, 1) - 2));
    const ticks = list.map((a, i) => {
      const x = xAt(i + 0.5, n) - tickW / 2;
      return '<rect class="gr-tick' + (a.correct ? "" : " is-wrong") + '" x="' + x.toFixed(1) + '" y="' + (Y1 + 14) + '" width="' + tickW.toFixed(1) +
        '" height="14" rx="1.5" style="--c:' + COLORS[a.topic] + '"/>';
    }).join("");

    const heads = bank.TOPICS.map((tp) =>
      '<g class="gr-head" data-topic="' + tp.id + '" style="--c:' + COLORS[tp.id] + '"><circle class="gr-halo" r="9"/><circle r="4.5"/>' +
      '<text class="gr-hl" x="12" y="4"></text></g>').join("");

    const svg =
      '<svg class="gr-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' +
      esc(t("График освоения тем по ответам") + ". " + bank.TOPICS.map((tp) => names[tp.id] + ": " + data.series[tp.id][n] + "%").join("; ")) + '">' +
      '<defs><clipPath id="gr-clip"><rect class="gr-cliprect" x="0" y="0" width="' + W + '" height="' + H + '"/></clipPath></defs>' +
      zones + grid + cases +
      '<g clip-path="url(#gr-clip)">' + curves + "</g>" +
      '<text class="gr-ax" x="' + X0 + '" y="' + (Y1 + 46) + '">' + esc(t("ответы по порядку →")) + "</text>" +
      ticks +
      '<line class="gr-play" x1="' + X1 + '" x2="' + X1 + '" y1="' + (Y0 - 4) + '" y2="' + (Y1 + 30) + '"/>' +
      heads + "</svg>";

    // Панель «было → стало»
    const side = bank.TOPICS.map((tp) =>
      '<li class="gr-row" data-topic="' + tp.id + '" style="--c:' + COLORS[tp.id] + '">' +
      '<span class="gr-name"><i></i>' + esc(names[tp.id]) + "</span>" +
      '<b class="gr-val">0%</b><span class="gr-delta"></span>' +
      '<span class="gr-bar"><i></i></span></li>').join("");

    const wrong = list.filter((a) => !a.correct).length;
    const casesN = new Set(list.map((a) => a.caseNo)).size;
    return (
      '<div class="growth' + (isDemo ? " is-demo" : "") + '" data-n="' + n + '">' +
      (isDemo ? '<p class="gr-demo"><span class="gr-demo-tag">' + esc(t("пример")) + "</span>" +
        esc(t("Так будет выглядеть твоя траектория после первых дел. Сейчас ответов ещё нет.")) + "</p>" : "") +
      '<p class="gr-sum">' + esc(t("{n} ответов · {w} ложных следов · дел: {c}", { n: n, w: wrong, c: casesN })) + "</p>" +
      '<div class="gr-body"><div class="gr-chart">' + svg + '<div class="gr-tip" hidden></div></div>' +
      '<div class="gr-side-wrap"><p class="gr-side-h">' + esc(t("освоение · изменение за дело")) + "</p>" +
      '<ul class="gr-side" aria-label="' + esc(t("Освоение по темам")) + '">' + side + "</ul></div></div>" +
      '<div class="gr-ctrl">' +
      '<button type="button" class="btn btn-ghost gr-replay" aria-label="' + esc(t("Проиграть заново")) + '">⟲ ' + esc(t("Проиграть")) + "</button>" +
      '<input class="gr-range" type="range" min="0" max="' + n + '" step="0.01" value="' + n + '" aria-label="' + esc(t("Момент на графике")) + '">' +
      '<span class="gr-at"></span></div>' +
      '<script type="application/json" class="gr-data">' +
      JSON.stringify({ s: data.series, f: data.firstSeen, l: list.map((a) => [a.topic, a.correct ? 1 : 0, a.caseNo || 0]), names }).replace(/</g, "\\u003c") +
      "</script></div>"
    );
  }

  function mount(root, opts) {
    if (!root || store.has(root)) return;
    opts = opts || {};
    const data = JSON.parse(root.querySelector(".gr-data").textContent);
    const n = +root.getAttribute("data-n");
    const topics = Object.keys(data.s);
    const clip = root.querySelector(".gr-cliprect");
    const play = root.querySelector(".gr-play");
    const range = root.querySelector(".gr-range");
    const at = root.querySelector(".gr-at");
    const tip = root.querySelector(".gr-tip");
    const svg = root.querySelector(".gr-svg");
    const ticks = Array.from(root.querySelectorAll(".gr-tick"));
    const heads = {}, rows = {};
    topics.forEach((tp) => {
      heads[tp] = root.querySelector('.gr-head[data-topic="' + tp + '"]');
      rows[tp] = root.querySelector('.gr-row[data-topic="' + tp + '"]');
    });
    const val = (tp, p) => {
      const s = data.s[tp];
      const k = Math.floor(p), f = p - k;
      return k >= n ? s[n] : s[k] + (s[k + 1] - s[k]) * f;
    };
    // Начало дела для каждого ответа: изменение в панели считается «за это дело»
    const caseStart = [];
    data.l.forEach((a, i) => { caseStart.push(i && a[2] === data.l[i - 1][2] ? caseStart[i - 1] : i); });
    let p = n, raf = 0;

    function draw(pos) {
      p = Math.max(0, Math.min(n, pos));
      const x = xAt(p, n);
      clip.setAttribute("width", x.toFixed(1));
      play.setAttribute("x1", x.toFixed(1));
      play.setAttribute("x2", x.toFixed(1));
      range.value = p;
      ticks.forEach((tk, i) => tk.classList.toggle("is-past", i < p));
      const shown = topics.filter((tp) => data.f[tp] && p >= data.f[tp] - 1);
      // Подписи у голов не должны налезать друг на друга
      const labels = shown.map((tp) => ({ tp, y: yAt(val(tp, p)) })).sort((a, b) => a.y - b.y);
      for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 13) labels[i].y = labels[i - 1].y + 13;
      const ly = {};
      labels.forEach((l) => { ly[l.tp] = l.y; });
      topics.forEach((tp) => {
        const h = heads[tp];
        const on = shown.indexOf(tp) !== -1;
        h.style.opacity = on ? 1 : 0;
        const v = val(tp, p);
        h.setAttribute("transform", "translate(" + x.toFixed(1) + " " + yAt(v).toFixed(1) + ")");
        const tx = h.querySelector("text");
        tx.textContent = Math.round(v) + "%";
        tx.setAttribute("y", (ly[tp] !== undefined ? ly[tp] - yAt(v) : 0) + 4);
        // Панель: текущее значение и изменение от начала
        const r = rows[tp];
        r.querySelector(".gr-val").textContent = on ? Math.round(v) + "%" : "—";
        r.querySelector(".gr-bar i").style.width = (on ? v : 0) + "%";
        const base = n ? caseStart[Math.min(n - 1, Math.floor(p))] : 0;
        const d = Math.round(v) - Math.round(val(tp, base));
        const dEl = r.querySelector(".gr-delta");
        dEl.textContent = on && d ? (d > 0 ? "+" : "") + d : "";
        dEl.toggleAttribute("data-neg", d < 0);
        r.classList.toggle("is-on", on);
        const status = !on ? "" : v >= MASTERED ? "ok" : v >= WEAK ? "mid" : "weak";
        r.setAttribute("data-status", status);
      });
      at.textContent = t("ответ {k} из {n}", { k: Math.round(p), n });
    }

    function animate() {
      cancelAnimationFrame(raf);
      const dur = Math.min(6000, 1800 + n * 120);
      const t0 = performance.now();
      root.classList.add("is-playing");
      const step = (now) => {
        const k = Math.min(1, (now - t0) / dur);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        draw(e * n);
        if (k < 1) raf = requestAnimationFrame(step);
        else root.classList.remove("is-playing");
      };
      raf = requestAnimationFrame(step);
    }

    function stop() { cancelAnimationFrame(raf); root.classList.remove("is-playing"); }

    root.querySelector(".gr-replay").addEventListener("click", animate);
    range.addEventListener("input", () => { stop(); draw(+range.value); });

    // Наведение: ответ под курсором
    svg.addEventListener("pointermove", (e) => {
      if (root.classList.contains("is-playing") || !n) return;
      const r = svg.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * W;
      if (x < X0 - 10 || x > X1 + 10) { tip.hidden = true; return; }
      const k = Math.max(1, Math.min(n, Math.ceil(((x - X0) / (X1 - X0)) * n)));
      draw(k);
      const a = data.l[k - 1];
      tip.innerHTML = "<b>" + esc(t("Ответ {k}", { k })) + "</b> · " + esc(data.names[a[0]]) + " · " +
        (a[1] ? '<span class="ok">✓ ' + esc(t("верно")) + "</span>" : '<span class="bad">✗ ' + esc(t("ложный след")) + "</span>") +
        "<br>" + esc(data.names[a[0]]) + ": " + Math.round(val(a[0], k)) + "%";
      tip.hidden = false;
      const cw = root.querySelector(".gr-chart").offsetWidth;
      tip.style.left = Math.min(cw - 200, Math.max(0, (xAt(k, n) / W) * cw - 90)) + "px";
    });
    svg.addEventListener("pointerleave", () => { tip.hidden = true; if (!root.classList.contains("is-playing")) draw(n); });

    store.set(root, true);
    draw(opts.startAtZero ? 0 : n);
    if (opts.autoplay) animate();
    root._play = animate;
    root._full = () => { stop(); draw(n); };
  }

  return { html, mount, COLORS, build };
})();

if (typeof module !== "undefined" && module.exports) module.exports = Growth;
