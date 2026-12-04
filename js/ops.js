/*
 * NEUROTRACE — экран «Полевые операции»: редактор кода, поле с дроном,
 * пошаговое выполнение с анимацией каждого действия.
 *
 *   OpsUI.init(ctx)   ctx: { profile, persist, esc, adaBlock, heading, rerender, onSolved, announce, misTitle }
 *   OpsUI.view()      HTML экрана
 *   OpsUI.mount()     подключить обработчики после вставки HTML
 *   OpsUI.unmount()   остановить выполнение при уходе с экрана
 *   OpsUI.handle(action, el)  действия кнопок (data-action="op-…")
 *   OpsUI.key()       ключ экрана (для фокуса)
 */
const OpsUI = (function () {
  "use strict";

  const SPEEDS = [["медленно", 700], ["нормально", 340], ["быстро", 120], ["мгновенно", 0]];
  const LH = 22;      // высота строки редактора, px
  const PAD = 12;     // внутренний отступ редактора, px

  let ctx = null;
  let levelIdx = 0;
  let speed = 1;
  let running = null;
  let escArmed = false;
  const hintShown = {};
  const randomLayout = {};

  const $ = (sel) => document.querySelector(sel);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const level = () => Levels.LIST[levelIdx];

  function init(c) {
    ctx = c;
    const first = Levels.LIST.findIndex((l) => !ctx.profile.ops[l.id]);
    levelIdx = first === -1 ? Levels.LIST.length - 1 : first;
    Levels.LIST.forEach((l) => {
      randomLayout[l.id] = JSON.stringify(l.create(Levels.rng(1)).cells) !== JSON.stringify(l.create(Levels.rng(2)).cells);
    });
  }

  function unlocked(i) {
    return i === 0 || !!ctx.profile.ops[Levels.LIST[i - 1].id];
  }

  function key() {
    return "ops:" + levelIdx;
  }

  function solvedCount() {
    return Levels.LIST.filter((l) => ctx.profile.ops[l.id]).length;
  }

  // ───────── Разметка ─────────

  function navHTML() {
    return Levels.LIST.map((l, i) => {
      const solved = !!ctx.profile.ops[l.id];
      const open = unlocked(i);
      const cls = ["op-lv", i === levelIdx ? "is-current" : "", solved ? "is-solved" : "", open ? "" : "is-locked"].join(" ");
      return '<button type="button" class="' + cls + '" data-action="op-level" data-index="' + i + '"' +
        (open ? "" : " disabled") + (i === levelIdx ? ' aria-current="true"' : "") +
        ' aria-label="Операция ' + (i + 1) + ": " + ctx.esc(l.title) + (solved ? ", выполнена" : open ? "" : ", закрыта") + '">' +
        '<span class="op-lv-icon" aria-hidden="true">' + l.icon + "</span>" +
        '<span class="op-lv-text"><span class="op-lv-n">ОП-' + (i + 1) + '</span><span class="op-lv-title">' + ctx.esc(l.title) + "</span></span>" +
        '<span class="op-lv-state" aria-hidden="true">' + (solved ? "✓" : open ? "" : "🔒") + "</span></button>";
    }).join("");
  }

  function droneSVG() {
    return '<svg viewBox="0 0 40 40" aria-hidden="true">' +
      '<g stroke="#C9A86A" stroke-width="2.2" stroke-linecap="round"><line x1="10" y1="10" x2="30" y2="30"/><line x1="30" y1="10" x2="10" y2="30"/></g>' +
      '<g class="rotors" fill="rgba(201,168,106,0.22)" stroke="#C9A86A" stroke-width="1.5">' +
      '<circle cx="9" cy="9" r="6"/><circle cx="31" cy="9" r="6"/><circle cx="9" cy="31" r="6"/><circle cx="31" cy="31" r="6"/></g>' +
      '<circle cx="20" cy="20" r="8" fill="#1A1D24" stroke="#D9BC85" stroke-width="2.2"/>' +
      '<circle cx="20" cy="20" r="3.4" fill="#7FA3B8"/></svg>';
  }

  function tileContent(c) {
    switch (c.type) {
      case "clue": return c.done ? '<span class="tg ok">✓</span>' : '<span class="te">🔍</span>';
      case "terminal": return '<span class="te">📟</span><b class="tv">' + (c.shown ? c.value : "?") + "</b>";
      case "vault": return '<span class="te">' + (c.open ? "🔓" : "🔒") + "</span>" + (c.wrong ? '<b class="tv bad">✗</b>' : "");
      case "bell": return '<span class="te">🔔</span>' + (c.rung ? '<b class="tv">×' + c.rung + "</b>" : "");
      case "gate":
        return c.state === "ok" ? '<span class="tg">OK</span>' :
          c.state === "broken" ? '<span class="tg bad">⚠</span>' :
          c.state === "fixed" ? '<span class="tg ok">✓</span>' : '<span class="tg bad">✗</span>';
      case "box": return '<span class="te">📦</span><b class="tv">' + c.value + "</b>";
      case "robot": return '<span class="te">🤖</span>' + (c.fixed ? '<b class="tv ok">✓</b>' : "");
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
    return "Участок " + world.w + " на " + world.h + ". Дрон в клетке (" + world.drone.x + ", " + world.drone.y + ").";
  }

  function view() {
    const l = level();
    const draft = ctx.profile.opsDrafts[l.id] !== undefined ? ctx.profile.opsDrafts[l.id] : l.starter;
    const preview = l.create(Levels.rng(1));
    const n = levelIdx + 1;
    return (
      '<section class="screen ops">' +
      '<p class="stage-tag"><span class="stage-dot"></span>FIELD OPS <span class="stage-extra">· полевые операции · выполнено ' + solvedCount() + " из " + Levels.LIST.length + "</span></p>" +
      ctx.heading("Операция " + n + ": " + ctx.esc(l.title)) +
      '<nav class="op-levels" id="op-levels" aria-label="Операции">' + navHTML() + "</nav>" +
      ctx.adaBlock(l.story) +
      '<div class="ops-grid">' +
      '<section class="card ops-code" aria-label="Программа для дрона">' +
      '<div class="op-goal"><span class="card-kicker">ЗАДАНИЕ · ' + ctx.esc(l.place.toUpperCase()) + "</span><p>" + ctx.esc(l.goal) + "</p></div>" +
      '<ul class="op-api" aria-label="Доступные команды">' + l.api.map((a) =>
        "<li><code>" + ctx.esc(a[0]) + "</code><span>" + ctx.esc(a[1]) + "</span></li>").join("") + "</ul>" +
      '<div class="editor">' +
      '<div class="gutter" id="op-gutter" aria-hidden="true"></div>' +
      '<div class="editor-band" id="op-band" hidden></div>' +
      '<textarea id="op-code" class="code-input" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"' +
      ' aria-label="Код программы для дрона" aria-describedby="op-editor-help">' + ctx.esc(draft) + "</textarea>" +
      "</div>" +
      '<p class="micro" id="op-editor-help">Tab — отступ 4 пробела · Ctrl/⌘ + Enter — запуск · Esc, затем Tab — выйти из редактора</p>' +
      '<div class="actions op-actions">' +
      '<button type="button" class="btn btn-primary" data-action="op-run" id="op-run">▶ Запустить</button>' +
      '<button type="button" class="btn btn-ghost" data-action="op-stop" id="op-stop" disabled>■ Стоп</button>' +
      '<button type="button" class="btn btn-ghost" data-action="op-reset" id="op-reset">↺ Исходный код</button>' +
      '<label class="op-speed">Скорость <select id="op-speed">' + SPEEDS.map((s, i) =>
        '<option value="' + i + '"' + (i === speed ? " selected" : "") + ">" + s[0] + "</option>").join("") + "</select></label>" +
      "</div>" +
      '<div id="op-hint-area">' + hintHTML() + "</div>" +
      "</section>" +
      '<section class="card ops-field" aria-label="Участок">' +
      '<div class="card-head"><h2 class="card-title">' + ctx.esc(l.place) + '</h2><span class="card-kicker" id="op-status">ГОТОВ К ВЫЕЗДУ</span></div>' +
      '<div class="field" id="op-field" style="--w:' + preview.w + ";--h:" + preview.h + '" role="img" aria-label="' + ctx.esc(describe(preview)) + '">' +
      '<div class="tiles" id="op-tiles">' + tilesHTML(preview) + "</div>" +
      '<div class="drone" id="op-drone">' + droneSVG() + "</div>" +
      "</div>" +
      (randomLayout[l.id] ? '<p class="micro">Это пример раскладки — при каждом запуске она другая, поэтому программа должна проверять поле, а не запоминать его.</p>' : "") +
      '<div class="op-meta"><span id="op-actions">Действий: 0</span><span id="op-line">Строка: —</span></div>' +
      '<div class="console" id="op-console" aria-label="Вывод print"><span class="console-empty">Вывод print появится здесь</span></div>' +
      "</section>" +
      "</div>" +
      '<div id="op-result" class="op-result" aria-live="polite"></div>' +
      "</section>"
    );
  }

  function hintHTML() {
    const l = level();
    if (hintShown[l.id]) {
      return '<div class="hint-box" role="note"><span class="hint-icon" aria-hidden="true">💡</span><p><b>Подсказка.</b> ' + ctx.esc(l.hint) + "</p></div>";
    }
    return '<button type="button" class="btn btn-ghost btn-sm" data-action="op-hint" id="op-hint">💡 Подсказка</button>';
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
      el.innerHTML = '<span class="console-empty">Вывод print появится здесь</span>';
      return;
    }
    el.innerHTML = lines.slice(-60).map((l) => "<div>" + ctx.esc(l) + "</div>").join("");
    el.scrollTop = el.scrollHeight;
  }

  function setMeta(actions, line) {
    const a = $("#op-actions"), l = $("#op-line");
    if (a) a.textContent = "Действий: " + actions;
    if (l) l.textContent = "Строка: " + (line || "—");
  }

  function setStatus(text) {
    const s = $("#op-status");
    if (s) s.textContent = text;
  }

  // ───────── Редактор ─────────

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
    ctx.profile.opsDrafts[level().id] = ta.value;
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
    document.querySelectorAll(".op-lv").forEach((b, i) => { b.disabled = on || !unlocked(i); });
  }

  async function runProgram() {
    if (running) return;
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
    setStatus("ВЫПОЛНЯЕТСЯ");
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
    setStatus(result.ok ? "ОПЕРАЦИЯ ВЫПОЛНЕНА" : "НУЖНА ДОРАБОТКА");
    if (result.ok) {
      ctx.onSolved(l, result, !!hintShown[l.id]);
      const nav = $("#op-levels");
      if (nav) nav.innerHTML = navHTML();
      const tag = document.querySelector(".ops .stage-extra");
      if (tag) tag.textContent = "· полевые операции · выполнено " + solvedCount() + " из " + Levels.LIST.length;
    }
    showResult(result);
  }

  function stop() {
    if (!running) return;
    running.cancelled = true;
    running = null;
    setRunning(false);
    setStatus("ОСТАНОВЛЕНО");
    showResult({ stopped: true });
  }

  function showResult(r) {
    const box = $("#op-result");
    if (!box) return;
    if (!r) { box.innerHTML = ""; return; }
    if (r.stopped) {
      box.innerHTML = '<div class="card op-res"><h2 class="op-res-title">■ Остановлено</h2><p class="muted">Дрон замер на месте. Поправь код и запусти снова.</p></div>';
      return;
    }
    const l = level();
    if (r.ok) {
      const next = Levels.LIST[levelIdx + 1];
      box.innerHTML =
        '<div class="card op-res is-ok"><h2 class="op-res-title">✓ Операция выполнена</h2>' +
        "<p>" + ctx.esc(r.message) + "</p>" +
        '<p class="muted">Строк кода: ' + r.lines + " · действий дрона: " + r.actions + "</p>" +
        ctx.adaBlock(next
          ? "Чисто сработано, детектив. Следующий вызов — " + next.place + "."
          : "Все полевые операции выполнены. Нейрополис работает на твоём коде.") +
        '<div class="actions">' +
        (next
          ? '<button type="button" class="btn btn-primary" data-action="op-next">Следующая операция →</button>'
          : '<button type="button" class="btn btn-primary" data-action="nav-profile">Открыть нейропрофиль</button>') +
        "</div></div>";
      ctx.announce("Операция выполнена. " + r.message);
      return;
    }
    const d = r.diagnosis;
    box.innerHTML =
      '<div class="card op-res is-bad"><h2 class="op-res-title">' + (r.compile ? "✗ Ошибка в коде" : "✗ Операция не удалась") + "</h2>" +
      "<p>" + (r.error && r.error.line ? '<b class="op-line">Строка ' + r.error.line + ":</b> " : "") + ctx.esc(r.message) + "</p>" +
      (d
        ? '<div class="op-diag">' + (d.misconception ? '<p class="mis-chip">' + ctx.esc(ctx.misTitle(d.misconception)) + "</p>" : "") +
          "<p>" + ctx.esc(d.text) + "</p></div>"
        : "") +
      '<p class="muted">' + (r.compile
        ? "Дрон не стартовал: интерпретатор не смог прочитать программу."
        : "Дрон выполнил код буквально. Исправь программу и запусти снова.") + "</p>" +
      "</div>";
    ctx.announce((r.compile ? "Ошибка в коде. " : "Операция не удалась. ") + r.message + (d ? " " + d.text : ""));
    void l;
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
    marked = { line: null, error: false };
    updateGutter(null);
    placeDrone(level().create(Levels.rng(1)));
  }

  function unmount() {
    if (running) { running.cancelled = true; running = null; }
  }

  function handle(action, el) {
    switch (action) {
      case "op-run": runProgram(); break;
      case "op-stop": stop(); break;
      case "op-reset": {
        const ta = editor();
        if (!ta || running) return;
        if (ta.value !== level().starter && !window.confirm("Вернуть исходный код операции? Твой текущий код пропадёт.")) return;
        ta.value = level().starter;
        onInput();
        drawWorld(level().create(Levels.rng(1)));
        drawConsole([]);
        setMeta(0, null);
        showResult(null);
        setStatus("ГОТОВ К ВЫЕЗДУ");
        ta.focus();
        break;
      }
      case "op-hint": {
        hintShown[level().id] = true;
        const area = $("#op-hint-area");
        if (area) area.innerHTML = hintHTML();
        ctx.announce("Подсказка: " + level().hint);
        break;
      }
      case "op-level": {
        const i = Number(el.getAttribute("data-index"));
        if (running || !unlocked(i) || i === levelIdx) return;
        levelIdx = i;
        ctx.rerender();
        break;
      }
      case "op-next":
        if (levelIdx + 1 < Levels.LIST.length) {
          levelIdx += 1;
          ctx.rerender();
        }
        break;
    }
  }

  return { init, view, mount, unmount, handle, key, solvedCount };
})();
