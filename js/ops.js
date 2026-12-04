/*
 * NEUROTRACE — выезд на место: обязательная операция с кодом внутри дела.
 * После двух задач темы игрок пишет программу, дрон-криминалист выполняет её
 * на поле, каждое действие анимируется. Дальше — только после успешного запуска.
 *
 *   OpsUI.init(ctx)   ctx: { esc, adaBlock, heading, stageTag, announce, misTitle,
 *                            drafts, persist, onRun(ok, misconception), onHint(), onReveal(), onSkip(), operation() }
 *   OpsUI.view(st)    HTML экрана для engine.getState() в фазе operation
 *   OpsUI.mount()     подключить редактор после вставки HTML
 *   OpsUI.unmount()   остановить выполнение при уходе с экрана
 *   OpsUI.handle(action, el)  действия кнопок (data-action="op-…")
 */
const OpsUI = (function () {
  "use strict";

  const SPEEDS = [[L("медленно"), 700], [L("нормально"), 340], [L("быстро"), 120], [L("мгновенно"), 0]];
  const LH = 22;      // высота строки редактора, px
  const PAD = 12;     // внутренний отступ редактора, px
  const REVEAL_AFTER = 3; // после стольких неудачных запусков можно открыть эталон

  let ctx = null;
  let current = null; // уровень на экране
  let speed = 1;
  let running = null;
  let escArmed = false;
  const randomLayout = {};

  const $ = (sel) => document.querySelector(sel);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const level = () => current;

  function init(c) {
    ctx = c;
    Levels.LIST.forEach((l) => {
      randomLayout[l.id] = JSON.stringify(l.create(Levels.rng(1)).cells) !== JSON.stringify(l.create(Levels.rng(2)).cells);
    });
  }

  // ───────── Разметка ─────────

  function droneSVG() {
    return '<svg viewBox="0 0 40 40" aria-hidden="true">' +
      '<g stroke="#0C0A09" stroke-width="4" stroke-linecap="round"><line x1="10" y1="10" x2="30" y2="30"/><line x1="30" y1="10" x2="10" y2="30"/></g>' +
      '<g stroke="#6E665C" stroke-width="1" stroke-linecap="round"><line x1="10" y1="10" x2="30" y2="30"/><line x1="30" y1="10" x2="10" y2="30"/></g>' +
      '<g class="rotors" fill="rgba(230,220,203,0.14)" stroke="rgba(230,220,203,0.55)" stroke-width="1">' +
      '<circle cx="9" cy="9" r="6.5"/><circle cx="31" cy="9" r="6.5"/><circle cx="9" cy="31" r="6.5"/><circle cx="31" cy="31" r="6.5"/></g>' +
      '<g fill="#0C0A09"><circle cx="9" cy="9" r="2"/><circle cx="31" cy="9" r="2"/><circle cx="9" cy="31" r="2"/><circle cx="31" cy="31" r="2"/></g>' +
      '<rect x="12" y="13" width="16" height="14" rx="5" fill="#2A2521" stroke="#0C0A09" stroke-width="1.5"/>' +
      '<path d="M14 15 H26" stroke="#6E665C" stroke-width="1.4" stroke-linecap="round"/>' +
      '<circle cx="20" cy="21" r="3" fill="#D90019"/><circle cx="19.2" cy="20.2" r="0.9" fill="#F5C9C9"/></svg>';
  }

  function tileContent(c) {
    switch (c.type) {
      case "clue": return c.done ? '<span class="tg ok">✓</span>' : '<span class="te">' + Art.icon("clue") + "</span>";
      case "terminal": return '<span class="te">' + Art.icon("terminal") + '</span><b class="tv">' + (c.shown ? c.value : "?") + "</b>";
      case "vault": return '<span class="te">' + Art.icon(c.open ? "open" : "vault") + "</span>" + (c.wrong ? '<b class="tv bad">✗</b>' : "");
      case "bell": return '<span class="te">' + Art.icon("loops") + "</span>" + (c.rung ? '<b class="tv">×' + c.rung + "</b>" : "");
      case "gate":
        return c.state === "ok" ? '<span class="tg">OK</span>' :
          c.state === "broken" ? '<span class="tg bad">⚠</span>' :
          c.state === "fixed" ? '<span class="tg ok">✓</span>' : '<span class="tg bad">✗</span>';
      case "box": return '<span class="te">' + Art.icon("box") + '</span><b class="tv">' + c.value + "</b>";
      case "robot": return '<span class="te">' + Art.icon("robot") + "</span>" + (c.fixed ? '<b class="tv ok">✓</b>' : "");
    }
    return "";
  }

  function tileClass(c) {
    const s = ["tile", "t-" + c.type];
    if (c.done || c.open || c.fixed || c.state === "fixed") s.push("is-ok");
    if (c.state === "broken" || (c.type === "robot" && !c.fixed)) s.push("is-alert");
    if (c.wrong || c.state === "damaged") s.push("is-bad");
    if (c.rung) s.push("is-rung");
    if (c.taken && !c.wrong) s.push("is-ok");
    return s.join(" ");
  }

  function tilesHTML(world) {
    let html = "";
    for (let y = 0; y < world.h; y++) {
      for (let x = 0; x < world.w; x++) {
        const c = world.cells[y][x];
        html += '<div class="' + tileClass(c) + '"><span class="tc" aria-hidden="true">' + x + "," + y + "</span>" + tileContent(c) + "</div>";
      }
    }
    return html;
  }

  function describe(world) {
    return L("Участок {w} на {h}. Дрон в клетке ({x}, {y}).", { w: world.w, h: world.h, x: world.drone.x, y: world.drone.y });
  }

  // Панель символов для телефона: Tab, скобки и двоеточие на экранной клавиатуре спрятаны глубоко
  const CODE_KEYS = [["⇥", "    ", L("Отступ")], ["(", "("], [")", ")"], [":", ":"], ["=", " = "], ["_", "_"], ["[", "["], ["]", "]"], ["+", " + "], ["↵", "\n", L("Новая строка")]];
  function keysHTML() {
    return L('<div class="code-keys" id="op-keys" role="toolbar" aria-label="Символы для кода">') + CODE_KEYS.map((k) =>
      '<button type="button" class="code-key" data-key="' + ctx.esc(k[1]) + '"' + (k[2] ? ' aria-label="' + k[2] + '"' : "") + ">" + ctx.esc(k[0]) + "</button>").join("") + "</div>";
  }

  function view(st) {
    const op = st.operation;
    const l = Levels.byId(op.id);
    current = l;
    const draft = ctx.drafts[l.id] !== undefined ? ctx.drafts[l.id] : l.starter;
    const preview = l.create(Levels.rng(1));
    const pct = Math.round((st.round.index / st.round.total) * 100);
    const loc = ctx.locations[l.topic];
    return (
      '<section class="screen ops">' +
      ctx.stageTag(1, st.round.label + " · " + (st.round.opTotal > 1 ? L("выезд {n} из {m}", { n: st.round.opIndex + 1, m: st.round.opTotal }) : L("выезд дрона"))) +
      '<div class="q-head">' +
      ctx.heading(L("Выезд на место: {title}", { title: ctx.esc(l.title) })) +
      L('<div class="progress" role="progressbar" aria-label="Прогресс раунда" aria-valuemin="0" aria-valuemax="') + st.round.total +
      '" aria-valuenow="' + st.round.index + '"><span style="width:' + pct + '%"></span></div>' +
      "</div>" +
      ctx.caseFile({ topic: l.topic, icon: loc.icon, place: l.place, suspect: loc.suspect, role: loc.role, story: l.story, speaker: L("Ада, аналитик") }) +
      '<div class="ops-grid">' +
      L('<section class="card ops-code" aria-label="Программа для дрона">') +
      L('<div class="task-line"><span class="task-label">Задание · закрепление темы «') + ctx.esc(op.topicName) + "»</span>" +
      '<p class="task-text">' + ctx.esc(l.goal) + "</p></div>" +
      L('<ul class="op-api" aria-label="Доступные команды">') + l.api.map((a) =>
        "<li><code>" + ctx.esc(a[0]) + "</code><span>" + ctx.esc(a[1]) + "</span></li>").join("") + "</ul>" +
      '<div class="editor">' +
      '<div class="gutter" id="op-gutter" aria-hidden="true"></div>' +
      '<div class="editor-band" id="op-band" hidden></div>' +
      '<textarea id="op-code" class="code-input" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"' +
      L(' aria-label="Код программы для дрона" aria-describedby="op-editor-help">') + ctx.esc(draft) + "</textarea>" +
      "</div>" + keysHTML() +
      L('<p class="micro kbd-only" id="op-editor-help">Tab — отступ 4 пробела · Ctrl/⌘ + Enter — запуск · Esc, затем Tab — выйти из редактора</p>') +
      '<div class="actions op-actions">' +
      '<button type="button" class="btn ' + (op.solved ? "btn-ghost" : "btn-primary") + L('" data-action="op-run" id="op-run">▶ Запустить</button>') +
      L('<button type="button" class="btn btn-ghost" data-action="op-stop" id="op-stop" disabled>■ Стоп</button>') +
      L('<button type="button" class="btn btn-ghost" data-action="op-reset" id="op-reset">↺ Исходный код</button>') +
      L('<label class="op-speed">Скорость <select id="op-speed">') + SPEEDS.map((s, i) =>
        '<option value="' + i + '"' + (i === speed ? " selected" : "") + ">" + s[0] + "</option>").join("") + "</select></label>" +
      "</div>" +
      '<div id="op-hint-area">' + hintHTML(op) + "</div>" +
      "</section>" +
      L('<section class="card ops-field" aria-label="Участок">') +
      '<div class="card-head"><h2 class="card-title">' + ctx.esc(l.place) + '</h2><span class="card-kicker" id="op-status">' +
      (op.solved ? L("УЛИКА ПОЛУЧЕНА") : L("ДРОН ГОТОВ")) + "</span></div>" +
      '<div class="field" id="op-field" style="--w:' + preview.w + ";--h:" + preview.h + '" role="img" aria-label="' + ctx.esc(describe(preview)) + '">' +
      '<div class="tiles" id="op-tiles">' + tilesHTML(preview) + "</div>" +
      '<div class="drone" id="op-drone">' + droneSVG() + "</div>" +
      "</div>" +
      (randomLayout[l.id] ? L('<p class="micro">Это пример раскладки — при каждом запуске она другая, поэтому программа должна проверять поле, а не запоминать его.</p>') : "") +
      '<div class="op-meta"><span id="op-actions">' + L("Действий: {n}", { n: 0 }) + '</span><span id="op-line">' + L("Строка: {n}", { n: "—" }) + '</span><span id="op-runs">' + L("Запусков: {n}", { n: op.runs }) + "</span></div>" +
      L('<div class="console" id="op-console" aria-label="Вывод print"><span class="console-empty">Вывод print появится здесь</span></div>') +
      "</section>" +
      "</div>" +
      '<div id="op-result" class="op-result" aria-live="polite">' +
      (op.solved ? successHTML("Программа сработала — улика получена.", null) : "") + "</div>" +
      (op.optional
        ? L('<p class="micro">Выезд необязательный: можно решить или пропустить. Решение с первого запуска засчитывается в освоение темы.</p>')
        : L('<p class="micro">Дальше по делу — после успешного запуска (или пропуска, когда открыты все подсказки). Решение с первого запуска засчитывается в освоение темы.</p>')) +
      "</section>"
    );
  }

  // Лесенка подсказок: направление → план → заготовка кода (после неудачного запуска)
  function hintHTML(op, fresh) {
    const l = level();
    const max = op.maxHint || l.hints.length;
    let html = "";
    for (let i = 0; i < op.hintLevel && i < l.hints.length; i++) {
      const isCode = i === l.hints.length - 1;
      html += '<div class="hint-box hint-l' + (i + 1) + (fresh && i === op.hintLevel - 1 ? " is-new" : "") + '" role="note">' +
        '<span class="hint-n" aria-hidden="true">' + (i + 1) + "</span><div>" +
        '<span class="hint-title">' + L("Подсказка {n} из {m}", { n: i + 1, m: max }) + " · " + Levels.HINT_TITLES[i] + "</span>" +
        (isCode
          ? '<pre class="hint-code"><code>' + ctx.esc(l.hints[i]) + "</code></pre>" +
            L('<p class="micro">Замени ___ своими значениями.</p>') +
            (op.solved ? "" : L('<button type="button" class="btn btn-ghost btn-sm" data-action="op-skeleton">Вставить заготовку в редактор</button>'))
          : "<p>" + ctx.esc(l.hints[i]) + "</p>") +
        "</div></div>";
    }
    if (!op.solved && op.hintLevel < max) {
      const next = op.hintLevel + 1;
      const locked = next === max && op.failed < 1;
      html += locked
        ? '<p class="micro hint-lock">' + Art.icon("lock") + " " + L("Подсказка {n} из {m}", { n: next, m: max }) + " · " + Levels.HINT_TITLES[next - 1].toLowerCase() +
          L(" — откроется после первого запуска. Сначала попробуй сам.</p>")
        : '<button type="button" class="btn btn-ghost btn-sm" data-action="op-hint" id="op-hint">' + Art.icon("hint") + " " +
          (op.hintLevel ? L("Ещё подсказка {n} из {m}", { n: next, m: max }) : L("Подсказка {n} из {m}", { n: next, m: max })) + " · " + Levels.HINT_TITLES[next - 1].toLowerCase() + "</button>";
      if (!op.hintLevel) html += L('<p class="micro">Чем глубже подсказка, тем меньше тема засчитывается в освоение.</p>');
    }
    if (op.canSkip) {
      html += '<div class="op-skip"><p class="micro">' + (op.optional
        ? L("Это задание необязательное: его можно пропустить, экспресс-дело продолжится. Решённое с первого запуска засчитается в освоение темы.")
        : L("Все подсказки открыты. Если не выходит — задание можно пропустить: дело продолжится, но тема не засчитается как закреплённая.")) + "</p>" +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="op-skip" id="op-skip">' + L("Пропустить задание →") + "</button></div>";
    }
    if (!op.solved && !op.revealed && op.failed >= REVEAL_AFTER) {
      html += '<p class="micro">' + L("Не получается уже {n} раза — можно открыть эталонное решение. Запустить его всё равно нужно самому.", { n: op.failed }) + "</p>" +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="op-reveal" id="op-reveal">' + L("Показать эталонное решение") + "</button>";
    }
    return '<div class="op-help">' + html + "</div>";
  }

  function refreshHint(fresh) {
    const area = $("#op-hint-area");
    if (area) area.innerHTML = hintHTML(ctx.operation(), fresh);
  }

  function successHTML(message, r) {
    return L('<div class="card op-res is-ok"><h2 class="op-res-title">✓ Выезд завершён</h2>') +
      "<p>" + ctx.esc(message) + "</p>" +
      (r ? '<p class="muted">' + L("Строк кода: {n} · действий дрона: {m}", { n: r.lines, m: r.actions }) + "</p>" : "") +
      L('<div class="actions"><button type="button" class="btn btn-primary" data-action="proceed" data-focus="op-proceed">Продолжить расследование →</button></div></div>');
  }

  // ───────── Поле ─────────

  function placeDrone(world) {
    const d = $("#op-drone");
    if (!d) return;
    d.style.left = (world.drone.x * 100) / world.w + "%";
    d.style.top = (world.drone.y * 100) / world.h + "%";
    d.style.width = 100 / world.w + "%";
    d.style.height = 100 / world.h + "%";
  }

  function drawWorld(world) {
    const tiles = $("#op-tiles");
    if (!tiles) return;
    tiles.innerHTML = tilesHTML(world);
    placeDrone(world);
    $("#op-field").setAttribute("aria-label", describe(world));
  }

  function drawConsole(lines) {
    const el = $("#op-console");
    if (!el) return;
    if (!lines.length) {
      el.innerHTML = L('<span class="console-empty">Вывод print появится здесь</span>');
      return;
    }
    el.innerHTML = lines.slice(-60).map((l) => "<div>" + ctx.esc(l) + "</div>").join("");
    el.scrollTop = el.scrollHeight;
  }

  function setMeta(actions, line) {
    const a = $("#op-actions"), l = $("#op-line");
    if (a) a.textContent = L("Действий: {n}", { n: actions });
    if (l) l.textContent = L("Строка: {n}", { n: line || "—" });
  }

  function setStatus(text) {
    const s = $("#op-status");
    if (s) s.textContent = text;
  }

  // ───────── Редактор ─────────

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function editor() {
    return $("#op-code");
  }

  function updateGutter(active, isError) {
    const ta = editor(), g = $("#op-gutter");
    if (!ta || !g) return;
    const n = ta.value.split("\n").length;
    let html = "";
    for (let i = 1; i <= n; i++) {
      html += '<div class="' + (i === active ? (isError ? "is-error" : "is-active") : "") + '">' + i + "</div>";
    }
    g.innerHTML = html;
    g.scrollTop = ta.scrollTop;
  }

  let marked = { line: null, error: false };
  function markLine(line, isError) {
    marked = { line, error: !!isError };
    updateGutter(line, isError);
    positionBand();
  }

  function positionBand() {
    const band = $("#op-band"), ta = editor();
    if (!band || !ta) return;
    if (!marked.line) { band.hidden = true; return; }
    band.hidden = false;
    band.classList.toggle("is-error", marked.error);
    band.style.top = PAD + (marked.line - 1) * LH - ta.scrollTop + "px";
  }

  function saveDraft() {
    const ta = editor();
    if (!ta) return;
    ctx.drafts[level().id] = ta.value;
    ctx.persist();
  }

  function insertText(ta, text) {
    ta.focus();
    let ok = false;
    try { ok = document.execCommand("insertText", false, text); } catch (e) { ok = false; }
    if (!ok) ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, "end");
    onInput();
  }

  function lineStart(value, pos) {
    return value.lastIndexOf("\n", pos - 1) + 1;
  }

  function onKeyDown(e) {
    const ta = e.target;
    if (e.key === "Escape") { escArmed = true; return; }
    if (e.key === "Tab" && escArmed) { escArmed = false; return; } // выход из редактора
    escArmed = false;
    if (ta.readOnly) return;

    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      runProgram();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const v = ta.value, s = ta.selectionStart, en = ta.selectionEnd;
      const ls = lineStart(v, s);
      if (e.shiftKey || v.slice(s, en).indexOf("\n") !== -1) {
        // Сдвиг всех выделенных строк
        const block = v.slice(ls, en);
        const changed = block.split("\n").map((l) => (e.shiftKey ? l.replace(/^ {1,4}/, "") : "    " + l)).join("\n");
        ta.setSelectionRange(ls, en);
        insertText(ta, changed);
        ta.setSelectionRange(ls, ls + changed.length);
      } else {
        insertText(ta, "    ");
      }
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const v = ta.value, s = ta.selectionStart;
      const line = v.slice(lineStart(v, s), s);
      let indent = (line.match(/^ */) || [""])[0];
      if (/:\s*(#.*)?$/.test(line)) indent += "    ";
      insertText(ta, "\n" + indent);
    }
  }

  function onInput() {
    if (marked.line) markLine(null);
    else updateGutter(null);
    saveDraft();
  }

  // ───────── Выполнение ─────────

  function setRunning(on) {
    const ta = editor();
    if (ta) ta.readOnly = on;
    const run = $("#op-run"), stop = $("#op-stop"), reset = $("#op-reset");
    if (run) run.disabled = on;
    if (stop) stop.disabled = !on;
    if (reset) reset.disabled = on;
    const field = $("#op-field");
    if (field) field.classList.toggle("is-running", on);
  }

  async function runProgram() {
    if (running) return;
    const op = ctx.operation();
    if (!op || op.solved) return;
    const l = level();
    const ta = editor();
    if (!ta) return;
    saveDraft();
    showResult(null);
    markLine(null);
    let run;
    try {
      run = Levels.prepare(l, ta.value, Math.random);
    } catch (e) {
      if (!e.pyError) throw e;
      markLine(e.line, true);
      showResult({ ok: false, error: e, message: e.message, diagnosis: null, compile: true });
      return;
    }
    const me = { cancelled: false };
    running = me;
    setRunning(true);
    // Телефон: прячем клавиатуру и показываем поле, чтобы было видно, что делает дрон
    if (window.matchMedia && window.matchMedia("(max-width: 759px)").matches) {
      ta.blur();
      const f = $("#op-field");
      if (f) f.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "center" });
    }
    setStatus(L("ВЫПОЛНЯЕТСЯ"));
    drawWorld(run.world);
    drawConsole(run.out);
    setMeta(0, null);
    let err = null;
    try {
      for (;;) {
        const step = run.gen.next();
        if (step.done) break;
        const ev = step.value;
        if (ev.type !== "action") continue;
        markLine(ev.line);
        drawWorld(run.world);
        drawConsole(run.out);
        setMeta(run.world.actions, ev.line);
        const delay = SPEEDS[speed][1];
        if (delay) await sleep(delay);
        else if (run.world.actions % 25 === 0) await sleep(0);
        if (me.cancelled) return;
      }
    } catch (e) {
      if (!e.pyError) { running = null; setRunning(false); throw e; }
      err = e;
    }
    if (me.cancelled) return;
    drawWorld(run.world);
    drawConsole(run.out);
    setMeta(run.world.actions, err ? err.line : null);
    const result = Levels.finish(l, run, err);
    result.lines = run.lines;
    result.actions = run.world.actions;
    if (err && err.line) markLine(err.line, true);
    else markLine(null);
    running = null;
    setRunning(false);
    setStatus(result.ok ? L("УЛИКА ПОЛУЧЕНА") : L("НУЖНА ДОРАБОТКА"));
    ctx.onRun(result.ok, result.diagnosis ? result.diagnosis.misconception : null);
    const runsEl = $("#op-runs");
    if (runsEl) runsEl.textContent = L("Запусков: {n}", { n: ctx.operation().runs });
    showResult(result);
    refreshHint();
    if (result.ok) {
      const ta = editor();
      if (ta) ta.readOnly = true;
      const run = $("#op-run");
      if (run) run.disabled = true;
      const btn = document.querySelector('[data-focus="op-proceed"]');
      if (btn) btn.focus({ preventScroll: false });
    }
  }

  function stop() {
    if (!running) return;
    running.cancelled = true;
    running = null;
    setRunning(false);
    setStatus(L("ОСТАНОВЛЕНО"));
    showResult({ stopped: true });
  }

  function showResult(r) {
    const box = $("#op-result");
    if (!box) return;
    if (!r) { box.innerHTML = ""; return; }
    if (r.stopped) {
      box.innerHTML = L('<div class="card op-res"><h2 class="op-res-title">■ Остановлено</h2><p class="muted">Дрон замер на месте. Поправь код и запусти снова.</p></div>');
      return;
    }
    if (r.ok) {
      // Одна сплошная красная кнопка на экран: после успеха главная — «Продолжить»
      const run = $("#op-run");
      if (run) { run.classList.remove("btn-primary"); run.classList.add("btn-ghost"); }
      box.innerHTML = successHTML(r.message, r);
      ctx.announce(L("Выезд завершён. ") + r.message);
      return;
    }
    const d = r.diagnosis;
    box.innerHTML =
      L('<div class="card op-res is-bad"><div class="op-res-head"><span class="false-stamp"><span class="fx" aria-hidden="true">✗</span>ЛОЖНЫЙ СЛЕД</span>') +
      '<h2 class="op-res-title">' + (r.compile ? L("Ошибка в коде") : L("Операция не удалась")) + "</h2></div>" +
      "<p>" + (r.error && r.error.line ? L('<b class="op-line">Строка ') + r.error.line + ":</b> " : "") + ctx.esc(r.message) + "</p>" +
      (d
        ? '<div class="op-diag">' + (d.misconception ? '<p class="mis-chip">' + ctx.esc(ctx.misTitle(d.misconception)) + "</p>" : "") +
          "<p>" + ctx.esc(d.text) + "</p></div>"
        : "") +
      '<p class="muted">' + (r.compile
        ? L("Дрон не стартовал: интерпретатор не смог прочитать программу.")
        : L("Дрон выполнил код буквально. Исправь программу и запусти снова.")) + "</p>" +
      "</div>";
    ctx.announce((r.compile ? L("Ошибка в коде. ") : L("Операция не удалась. ")) + r.message + (d ? " " + d.text : ""));
  }

  // ───────── Жизненный цикл ─────────

  function mount() {
    const ta = editor();
    if (!ta) return;
    ta.addEventListener("keydown", onKeyDown);
    ta.addEventListener("input", onInput);
    ta.addEventListener("scroll", () => {
      const g = $("#op-gutter");
      if (g) g.scrollTop = ta.scrollTop;
      positionBand();
    });
    const sp = $("#op-speed");
    if (sp) sp.addEventListener("change", () => { speed = Number(sp.value); });
    const keys = $("#op-keys");
    if (keys) {
      // pointerdown не забирает фокус у редактора — экранная клавиатура не закрывается
      keys.addEventListener("pointerdown", (e) => { if (e.target.closest(".code-key")) e.preventDefault(); });
      keys.addEventListener("click", (e) => {
        const k = e.target.closest(".code-key");
        if (!k || ta.readOnly || running) return;
        let text = k.getAttribute("data-key");
        if (text === "\n") {
          // Новая строка с тем же отступом (и +4 после двоеточия)
          const v = ta.value, ls = lineStart(v, ta.selectionStart), line = v.slice(ls, ta.selectionStart);
          text = "\n" + (line.match(/^ */)[0]) + (/:\s*$/.test(line) ? "    " : "");
        }
        insertText(ta, text);
      });
    }
    marked = { line: null, error: false };
    updateGutter(null);
    placeDrone(level().create(Levels.rng(1)));
    if (ctx.operation().solved) {
      ta.readOnly = true;
      const run = $("#op-run");
      if (run) run.disabled = true;
    }
  }

  function unmount() {
    if (running) { running.cancelled = true; running = null; }
  }

  function handle(action) {
    switch (action) {
      case "op-run": runProgram(); break;
      case "op-stop": stop(); break;
      case "op-reset": {
        const ta = editor();
        if (!ta || running || ta.readOnly) return;
        if (ta.value !== level().starter && !window.confirm(L("Вернуть исходный код? Твой текущий код пропадёт."))) return;
        ta.value = level().starter;
        onInput();
        drawWorld(level().create(Levels.rng(1)));
        drawConsole([]);
        setMeta(0, null);
        showResult(null);
        setStatus(L("ДРОН ГОТОВ"));
        ta.focus();
        break;
      }
      case "op-hint": {
        const before = ctx.operation().hintLevel;
        ctx.onHint();
        const op = ctx.operation();
        if (op.hintLevel === before) return;
        refreshHint(true);
        ctx.announce(L("Подсказка {n}", { n: op.hintLevel }) + ": " + level().hints[op.hintLevel - 1]);
        const boxes = document.querySelectorAll("#op-hint-area .hint-box");
        if (boxes.length) boxes[boxes.length - 1].scrollIntoView({ block: "nearest" });
        const nextBtn = $("#op-hint");
        if (nextBtn) nextBtn.focus({ preventScroll: true });
        break;
      }
      case "op-skip": {
        const op = ctx.operation();
        if (!op || op.solved || running || !op.canSkip) return;
        if (!op.optional && !window.confirm(L("Пропустить задание? Расследование продолжится, но тема не засчитается как закреплённая."))) return;
        ctx.onSkip();
        break;
      }
      case "op-skeleton": {
        const ta = editor();
        if (!ta || running || ta.readOnly) return;
        const sk = level().hints[level().hints.length - 1];
        if (ta.value !== level().starter && ta.value !== sk &&
            !window.confirm(L("Заменить твой код заготовкой? Текущий код пропадёт."))) return;
        ta.value = sk;
        onInput();
        ctx.announce(L("Заготовка вставлена в редактор. Замени пропуски ___ значениями."));
        ta.focus();
        break;
      }
      case "op-reveal": {
        const ta = editor();
        if (!ta || running) return;
        ctx.onReveal();
        ta.value = level().solution;
        onInput();
        refreshHint();
        ctx.announce(L("Эталонное решение вставлено в редактор. Разбери его и запусти."));
        ta.focus();
        break;
      }
    }
  }

  return { init, view, mount, unmount, handle };
})();
