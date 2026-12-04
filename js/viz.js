/*
 * NEUROTRACE — «Покажи наглядно»: пошаговая анимация кода вопроса.
 *
 * Код вопроса исполняется нашим интерпретатором (PyRun) в режиме трассировки,
 * поэтому у каждого вопроса своя анимация: подсветка строки, ячейки переменных,
 * массивы с индексами, кадры вызовов функций, результат условий и вывод print.
 *
 *   Viz.build(code)            → { frames, output } или null, если код не исполняется
 *   Viz.html(answer, built)    → разметка панели
 *   Viz.play(root, built)      → запуск; управление: ◀ ⏸/▶ ▶ ⟲
 *
 * Правильность ответа здесь не вычисляется и не меняется: показ только проигрывает код.
 */
const Viz = (function () {
  "use strict";

  const STEP_MS = 900;

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // Значение как в Python-коде: строки в кавычках, True/False/None
  function repr(v) {
    if (Array.isArray(v)) return "[" + v.map(repr).join(", ") + "]";
    if (typeof v === "string") return '"' + v + '"';
    if (v === true) return "True";
    if (v === false) return "False";
    if (v === null || v === undefined) return "None";
    return String(v);
  }

  function noteOf(e, src) {
    const text = (src[e.line - 1] || "").trim();
    if (e.type === "test") {
      const m = text.match(/^(?:if|elif|while)\s+(.+?):\s*(?:#.*)?$/);
      return { kind: e.value ? "yes" : "no", text: (m ? m[1] : L("условие")) + " → " + (e.value ? "True" : "False") };
    }
    if (e.type === "iter") return { kind: "iter", text: e.name + " = " + repr(e.value) + " · " + L("проход {i} из {n}", { i: e.i + 1, n: e.n }) };
    if (e.type === "return") return { kind: "ret", text: e.implicit ? L("функция закончилась без return → None") : "return " + repr(e.value) };
    return null;
  }

  function lineNote(text) {
    const d = text.match(/^def\s+(\w+)/);
    if (d) return { kind: "def", text: L("функция {f} запомнена — выполнится при вызове", { f: d[1] }) };
    return null;
  }

  function build(code) {
    if (typeof PyRun === "undefined" || !code) return null;
    const src = code.split("\n");
    const output = [];
    let events;
    try {
      events = Array.from(PyRun.run(PyRun.compile(code), { trace: true, maxSteps: 3000, onPrint: (s) => output.push(s) }));
    } catch (e) {
      return null;
    }
    const frames = [];
    let last = null;
    const close = (snap) => {
      if (!last || last.after) return;
      // Шаг возврата: если сразу начинается новый вызов, его кадр покажем на следующем шаге
      last.after = last.back !== undefined && snap.frames.length > last.back
        ? { vars: snap.vars, frames: snap.frames.slice(0, last.back), out: snap.out }
        : snap;
    };
    // Где была вызвана функция: строка последнего шага на внешнем уровне
    const callSites = [];
    let depth = 0, lineAtDepth = {};
    events.forEach((e) => {
      if (e.type === "line") {
        const d = e.snap.frames.length;
        if (d > depth) callSites.push(lineAtDepth[depth]);
        depth = d;
        lineAtDepth[d] = e.line;
        close(e.snap);
        last = { line: e.line, note: lineNote((src[e.line - 1] || "").trim()) };
        frames.push(last);
      } else if (e.type === "end") {
        close(e.snap);
      } else if (e.type === "test" || e.type === "iter" || e.type === "return") {
        const note = noteOf(e, src);
        if (last && last.line === e.line && !last.note && !last.after) last.note = note;
        else {
          close(e.snap);
          last = { line: e.line, note };
          frames.push(last);
        }
        if (e.type === "return") {
          // Память — изнутри функции, затем шаг возврата в строку вызова
          last.after = e.snap;
          const site = callSites.pop();
          depth = Math.max(0, depth - 1);
          if (site) {
            const val = e.implicit ? "None" : repr(e.value);
            last = { line: site, back: depth, note: { kind: "back", text: L("результат {v} вернулся в строку {n}", { v: val, n: site }) } };
            frames.push(last);
          }
        }
      }
    });
    if (last && !last.after) last.after = events.length ? events[events.length - 1].snap : { vars: [], frames: [], out: 0 };
    if (!frames.length) return null;
    return { src, frames, output };
  }

  function html(answer, built) {
    const lines = built.src.map((l, i) =>
      '<li data-ln="' + (i + 1) + '"><span class="vz-n" aria-hidden="true">' + (i + 1) + '</span><code>' + (esc(l) || " ") + "</code></li>").join("");
    return (
      L('<section class="viz" aria-label="Наглядный показ">') +
      '<div class="vz-head"><span class="vz-step" aria-live="off">' + L("Шаг {i} из {n}", { i: '<b class="vz-i">1</b>', n: built.frames.length }) + "</span>" +
      L('<div class="vz-ctl" role="group" aria-label="Управление показом">') +
      L('<button type="button" class="vz-btn" data-vz="prev" aria-label="Шаг назад">←</button>') +
      L('<button type="button" class="vz-btn" data-vz="toggle" aria-label="Пауза">❚❚</button>') +
      L('<button type="button" class="vz-btn" data-vz="next" aria-label="Шаг вперёд">→</button>') +
      L('<button type="button" class="vz-btn" data-vz="restart" aria-label="Сначала">⟲</button>') +
      "</div></div>" +
      '<div class="vz-body">' +
      '<div class="vz-code"><div class="vz-bar" aria-hidden="true"></div><ol>' + lines + "</ol>" +
      '<p class="vz-note" role="status" aria-live="polite"></p></div>' +
      '<div class="vz-side">' +
      L('<div class="vz-box"><span class="vz-title">Память</span><div class="vz-mem"><p class="vz-empty">пока пусто</p></div></div>') +
      L('<div class="vz-box"><span class="vz-title">Вывод</span><div class="vz-out"><p class="vz-empty">ничего не напечатано</p></div></div>') +
      "</div></div>" +
      L('<p class="vz-answer" hidden>Ответ: <b>') + esc(answer) + "</b></p>" +
      "</section>"
    );
  }

  // ───────── Отрисовка шага ─────────

  function pulse(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth; // перезапуск анимации
    el.classList.add(cls);
  }

  function valueHTML(v, prev, read) {
    if (Array.isArray(v)) {
      return '<span class="vz-arr">' + v.map((x, i) => {
        const changed = Array.isArray(prev) && JSON.stringify(prev[i]) !== JSON.stringify(x);
        const isRead = read && read.indexOf(i) !== -1;
        return '<span class="vz-cell' + (changed ? " is-changed" : "") + (isRead ? " is-read" : "") + '"><span class="vz-cv">' + esc(repr(x)) + '</span><span class="vz-ci">' + i + "</span></span>";
      }).join("") + "</span>";
    }
    return '<span class="vz-val">' + esc(repr(v)) + "</span>";
  }

  function renderVars(box, vars, reads, scopeKey) {
    const seen = {};
    vars.forEach(([name, v]) => {
      const key = scopeKey + ":" + name;
      seen[key] = true;
      let el = box.querySelector('[data-k="' + key + '"]');
      const json = JSON.stringify(v);
      const read = (reads || []).filter((r) => r[0] === name).map((r) => r[1]);
      const readKey = read.join(",");
      if (el && Array.isArray(v) && el.dataset.json === json && el.dataset.read !== readKey) {
        // Значение то же, но программа читает другую ячейку — перерисуем подсветку
        el.innerHTML = '<span class="vz-name">' + esc(name) + "</span>" + valueHTML(v, null, read);
        el.dataset.read = readKey;
      }
      if (!el) {
        el = document.createElement("div");
        el.className = "vz-var is-new";
        el.setAttribute("data-k", key);
        el.innerHTML = '<span class="vz-name">' + esc(name) + "</span>" + valueHTML(v, null, read);
        el.dataset.json = json;
        el.dataset.read = readKey;
        box.appendChild(el);
      } else if (el.dataset.json !== json) {
        const prev = JSON.parse(el.dataset.json);
        el.innerHTML = '<span class="vz-name">' + esc(name) + "</span>" + valueHTML(v, prev, read);
        el.dataset.json = json;
        el.dataset.read = readKey;
        if (!Array.isArray(v)) pulse(el, "is-changed");
      }
    });
    box.querySelectorAll(":scope > .vz-var").forEach((el) => { if (!seen[el.getAttribute("data-k")]) el.remove(); });
  }

  function renderMemory(mem, snap) {
    const empty = mem.querySelector(".vz-empty");
    const has = snap.vars.length || snap.frames.length;
    if (empty) empty.hidden = !!has;
    let g = mem.querySelector(".vz-globals");
    if (!g) { g = document.createElement("div"); g.className = "vz-globals"; mem.appendChild(g); }
    renderVars(g, snap.vars, snap.reads, "g");
    // Кадры вызовов функций — вложенные коробки со своими переменными
    const frames = mem.querySelectorAll(":scope > .vz-frame");
    snap.frames.forEach((f, i) => {
      let fr = frames[i];
      if (!fr || fr.getAttribute("data-f") !== f.name) {
        if (fr) fr.remove();
        fr = document.createElement("div");
        fr.className = "vz-frame is-new";
        fr.setAttribute("data-f", f.name);
        fr.innerHTML = '<span class="vz-ftitle">' + L("вызов {f}", { f: esc(f.name) + "(…)" }) + "</span>";
        mem.appendChild(fr);
      }
      renderVars(fr, f.vars, snap.reads, "f" + i);
    });
    mem.querySelectorAll(":scope > .vz-frame").forEach((fr, i) => { if (i >= snap.frames.length) fr.remove(); });
  }

  function renderOut(out, lines) {
    const empty = out.querySelector(".vz-empty");
    if (empty) empty.hidden = lines.length > 0;
    const have = out.querySelectorAll(".vz-line");
    if (have.length > lines.length) { out.querySelectorAll(".vz-line").forEach((l) => l.remove()); }
    for (let i = out.querySelectorAll(".vz-line").length; i < lines.length; i++) {
      const p = document.createElement("p");
      p.className = "vz-line is-new";
      p.textContent = lines[i];
      out.appendChild(p);
    }
  }

  function play(root, built) {
    const frames = built.frames;
    const code = root.querySelector(".vz-code");
    const mem = root.querySelector(".vz-mem");
    const out = root.querySelector(".vz-out");
    const note = root.querySelector(".vz-note");
    const counter = root.querySelector(".vz-i");
    const answer = root.querySelector(".vz-answer");
    const toggle = root.querySelector('[data-vz="toggle"]');
    let i = -1, timer = null, playing = true;

    function show(k, fromScratch) {
      if (fromScratch) {
        mem.querySelectorAll(".vz-globals, .vz-frame").forEach((el) => el.remove());
        out.querySelectorAll(".vz-line").forEach((el) => el.remove());
      }
      i = k;
      const f = frames[k];
      code.style.setProperty("--ln", f.line);
      code.querySelectorAll("li").forEach((li) => li.classList.toggle("is-on", Number(li.getAttribute("data-ln")) === f.line));
      note.className = "vz-note" + (f.note ? " is-" + f.note.kind : "");
      note.textContent = f.note ? f.note.text : "";
      if (f.note) pulse(note, "is-shown");
      renderMemory(mem, f.after);
      renderOut(out, built.output.slice(0, f.after.out));
      counter.textContent = String(k + 1);
      answer.hidden = k < frames.length - 1;
    }

    function setPlaying(on) {
      playing = on;
      toggle.textContent = on ? "❚❚" : "▶";
      toggle.setAttribute("aria-label", on ? L("Пауза") : L("Продолжить"));
      clearTimeout(timer);
      if (on) schedule();
    }

    function schedule() {
      timer = setTimeout(() => {
        if (!root.isConnected) return; // экран сменился — показ останавливается
        if (i + 1 < frames.length) { show(i + 1); schedule(); }
        else setPlaying(false);
      }, STEP_MS);
    }

    root.addEventListener("click", (e) => {
      const b = e.target.closest("[data-vz]");
      if (!b) return;
      const a = b.getAttribute("data-vz");
      if (a === "toggle") {
        if (!playing && i >= frames.length - 1) { show(0, true); setPlaying(true); }
        else setPlaying(!playing);
      } else if (a === "next") { setPlaying(false); if (i + 1 < frames.length) show(i + 1); }
      else if (a === "prev") { setPlaying(false); if (i > 0) replayTo(i - 1); }
      else if (a === "restart") { show(0, true); setPlaying(true); }
    });

    // Назад: память собирается заново до нужного шага, без анимаций
    function replayTo(k) {
      root.classList.add("is-rewind");
      show(0, true);
      for (let j = 1; j <= k; j++) show(j);
      root.classList.remove("is-rewind");
    }

    show(0, true);
    setPlaying(true);
    return { stop: () => clearTimeout(timer) };
  }

  return { build, html, play, repr };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { Viz };
}
