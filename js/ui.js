/*
 * NEUROTRACE — интерфейс. После каждого действия вызывается render(),
 * который строит экран целиком по trainer.getState().
 */
(function () {
  "use strict";

  // SHA коммита сборки (короткий). Обновляется при выпуске.
  const VERSION = "991a47d";

  const trainer = createTrainer(QUESTIONS);
  const TOPICS = QUESTIONS.reduce((acc, q) => {
    if (acc.indexOf(q.topic) === -1) acc.push(q.topic);
    return acc;
  }, []);

  let onIntro = true;   // экран-заставка — только состояние интерфейса
  let lastKey = null;   // ключ экрана: при смене переводим фокус на заголовок
  let locked = false;   // защита от двойных кликов

  const $ = (sel) => document.querySelector(sel);
  const esc = (v) =>
    String(v).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const roundLabel = (r) => (r.number === 0 ? "Основная попытка" : "Повтор № " + r.number);
  const heading = (text, extraClass) =>
    '<h2 id="screen-title" class="screen-title ' + (extraClass || "") + '" tabindex="-1">' + text + "</h2>";

  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  function roundBar(st) {
    return (
      '<div class="round-bar">' +
      '<span class="round-label">' + esc(roundLabel(st.round)) + "</span>" +
      '<span class="round-progress" aria-hidden="true">' +
      Array.from({ length: st.round.total }, (_, i) =>
        '<i class="' + (i < st.round.index ? "done" : i === st.round.index ? "now" : "") + '"></i>'
      ).join("") +
      "</span></div>"
    );
  }

  // ───────── Экраны ─────────

  function introView() {
    return (
      '<section class="screen intro">' +
      '<p class="intro-logo" aria-hidden="true">NEUROTRACE</p>' +
      heading("Дело о сломанном алгоритме") +
      '<div class="paper story">' +
      '<p class="paper-stamp">СЕКРЕТНО · ДЕЛО № 0417</p>' +
      "<p>Ночь. Школа спит. Робот-звонарь, который каждый день подаёт звонки, вдруг сломался: " +
      "звенит не тогда, не столько раз и не тем, кому надо.</p>" +
      "<p>Кто-то повредил его алгоритм. На месте происшествия остались три улики — " +
      "обрывки кода про <b>переменные</b>, <b>циклы</b> и <b>условия</b>.</p>" +
      "<p>Ты — детектив. Изучи каждую улику, предъяви версию и восстанови алгоритм. " +
      "Ложный след — не провал: мы разберём, что пошло не так, и вернёмся к нераскрытым уликам.</p>" +
      "</div>" +
      '<button type="button" class="btn btn-primary btn-wide" data-action="start" data-focus="start">Взяться за дело</button>' +
      "</section>"
    );
  }

  function questionView(st) {
    const q = st.question;
    const n = q.options.length;
    const cards = q.options.map((opt, i) => {
      const sel = st.selected === i;
      return (
        '<button type="button" class="version' + (sel ? " is-selected" : "") + '"' +
        ' data-action="select" data-index="' + i + '" data-focus="opt-' + i + '"' +
        ' aria-pressed="' + sel + '" aria-keyshortcuts="' + (i + 1) + '">' +
        '<span class="version-key" aria-hidden="true">' + (i + 1) + "</span>" +
        '<span class="version-body"><span class="version-label">Версия ' + (i + 1) + "</span>" +
        '<span class="version-text">' + esc(opt) + "</span></span>" +
        (sel ? '<span class="version-mark" aria-hidden="true">◉</span>' : "") +
        "</button>"
      );
    }).join("");

    return (
      '<section class="screen question">' +
      roundBar(st) +
      '<article class="folder">' +
      '<span class="folder-tab" aria-hidden="true">Дело № 0417</span>' +
      '<div class="folder-meta"><span class="badge">' + esc(q.topic) + "</span></div>" +
      heading(
        '<span class="evidence-no">Улика № ' + (st.round.index + 1) + " из " + st.round.total + "</span>" +
        '<span class="question-text">' + esc(q.text) + "</span>"
      ) +
      "</article>" +
      '<p class="hint" id="hint">Выбери версию — клавиши 1–' + n + ", затем Enter.</p>" +
      '<div class="versions" role="group" aria-label="Версии" aria-describedby="hint">' + cards + "</div>" +
      '<button type="button" class="btn btn-primary btn-wide" data-action="confirm" data-focus="confirm"' +
      (st.selected === null ? " disabled" : "") + ">Предъявить версию</button>" +
      "</section>"
    );
  }

  function feedbackView(st) {
    const q = st.question;
    const fb = st.feedback;
    const ok = fb.isCorrect;
    return (
      '<section class="screen feedback ' + (ok ? "is-ok" : "is-bad") + '">' +
      roundBar(st) +
      '<div class="stamp-wrap"><p class="stamp" aria-hidden="true">' +
      (ok ? "РАСКРЫТО ✓" : "ЛОЖНЫЙ СЛЕД ✗") + "</p></div>" +
      heading(
        (ok ? "✓ Раскрыто: версия подтвердилась" : "✗ Ложный след: версия не подтвердилась") +
        '<span class="sr-only"> — улика № ' + (st.round.index + 1) + "</span>"
      ) +
      '<div class="paper verdict-card">' +
      '<p class="verdict-q">' + esc(q.text) + "</p>" +
      '<p>Твоя версия: <b class="' + (ok ? "ink-ok" : "ink-bad") + '">' +
      (ok ? "✓ " : "✗ ") + esc(q.options[st.selected]) + "</b></p>" +
      (ok ? "" : '<p>Верный ответ: <b class="ink-ok">✓ ' + esc(q.options[fb.correctOption]) + "</b></p>") +
      "</div>" +
      (fb.diagnosis
        ? '<div class="note note-diag"><h3 class="note-title">Диагноз</h3><p>' + esc(fb.diagnosis) + "</p></div>"
        : "") +
      '<div class="note"><h3 class="note-title">Разбор улики</h3><p>' + esc(fb.explanation) + "</p></div>" +
      '<div class="lab">' +
      '<div class="lab-actions">' +
      '<button type="button" class="btn btn-secondary" data-action="experiment" data-focus="experiment">🔍 Следственный эксперимент</button>' +
      (q.id === 2
        ? '<button type="button" class="btn btn-ghost" data-action="sound" data-focus="sound" aria-pressed="' +
          !Visuals.isMuted() + '">' + soundLabel() + "</button>"
        : "") +
      "</div>" +
      '<div id="lab-stage" class="lab-stage" hidden></div>' +
      "</div>" +
      '<button type="button" class="btn btn-primary btn-wide" data-action="next" data-focus="next">Дальше</button>' +
      "</section>"
    );
  }

  function soundLabel() {
    return Visuals.isMuted() ? "🔇 Звук выключен" : "🔊 Звук включён";
  }

  function roundResultView(st) {
    const r = st.roundResult;
    const left = r.total - r.correct;
    return (
      '<section class="screen result">' +
      heading("Итоги: " + esc(roundLabel(st.round))) +
      '<p class="big-score">Раскрыто улик: <b>' + r.correct + " из " + r.total + "</b></p>" +
      '<p class="muted">Нераскрыто: ' + left + " " + plural(left, "улика", "улики", "улик") +
      ". Вернёмся к ним — только к тем, где был ложный след.</p>" +
      (st.canRetry
        ? '<button type="button" class="btn btn-primary btn-wide" data-action="retry" data-focus="retry">Вернуться к нераскрытым уликам</button>'
        : "") +
      "</section>"
    );
  }

  function finishedView(st) {
    const r = st.roundResult;
    return (
      '<section class="screen finished">' +
      heading("ДЕЛО ЗАКРЫТО", "closed-stamp") +
      '<div class="scene" aria-hidden="true">' +
      '<span class="robot">🤖</span><span class="ring">🔔</span>' +
      "</div>" +
      "<p>Алгоритм восстановлен. Робот-звонарь снова работает: звонки звучат вовремя и ровно столько раз, сколько нужно.</p>" +
      '<p class="big-score">Раскрыто улик: <b>' + r.correct + " из " + r.total + "</b>" +
      ' <span class="muted">(' + esc(roundLabel(st.round)) + ")</span></p>" +
      '<div class="badge-detective">' +
      '<svg viewBox="0 0 64 64" width="72" height="72" aria-hidden="true">' +
      '<path d="M32 4l7 14 15 2-11 11 3 15-14-7-14 7 3-15L10 20l15-2z" fill="#F5B942" stroke="#0B0F17" stroke-width="2"/>' +
      '<circle cx="32" cy="29" r="7" fill="none" stroke="#0B0F17" stroke-width="3"/>' +
      '<path d="M37 34l5 5" stroke="#0B0F17" stroke-width="3" stroke-linecap="round"/>' +
      "</svg>" +
      "<div><p class=\"badge-title\">Значок детектива</p><p class=\"muted\">Расследование: " +
      st.history.length + " " + plural(st.history.length, "раунд", "раунда", "раундов") + "</p></div>" +
      "</div>" +
      '<button type="button" class="btn btn-primary btn-wide" data-action="restart" data-focus="restart-final">Новое дело</button>' +
      "</section>"
    );
  }

  const views = {
    question: questionView,
    feedback: feedbackView,
    roundResult: roundResultView,
    finished: finishedView
  };

  // ───────── Боковые панели ─────────

  function renderJournal(st) {
    const items = st.history.map((h) => {
      const score = h.label === "Основная попытка"
        ? h.label + " " + h.correct + "/" + h.total
        : h.label + " — " + h.correct + "/" + h.total;
      const full = h.correct === h.total;
      return '<li class="' + (full ? "j-ok" : "j-bad") + '"><span aria-hidden="true">' +
        (full ? "✓" : "✗") + "</span> " + esc(score) + "</li>";
    });
    if (!onIntro && (st.phase === "question" || st.phase === "feedback")) {
      items.push('<li class="j-now"><span aria-hidden="true">✎</span> ' +
        esc(roundLabel(st.round)) + " — идёт</li>");
    }
    $("#journal").innerHTML = items.length
      ? items.join("")
      : '<li class="j-empty">Записей пока нет.</li>';
  }

  function renderBoard(st) {
    const statusOf = {};
    st.dossier.forEach((d) => { statusOf[d.topic] = d.status; });
    $("#board").innerHTML = TOPICS.map((topic) => {
      const s = statusOf[topic];
      const view = s === "solved"
        ? ["is-solved", "✓ Раскрыто"]
        : s === "needsReview"
          ? ["is-review", "↻ Нужен повтор"]
          : ["is-unknown", "? Не исследовано"];
      return '<li class="pin-card ' + view[0] + '"><span class="pin" aria-hidden="true"></span>' +
        '<span class="pin-topic">' + esc(topic) + "</span>" +
        '<span class="pin-status">' + view[1] + "</span></li>";
    }).join("");
  }

  // ───────── Рендер ─────────

  function announce(text) {
    const live = $("#live");
    live.textContent = "";
    setTimeout(() => { live.textContent = text; }, 60);
  }

  function screenKey(st) {
    if (onIntro) return "intro";
    return [st.phase, st.round.type, st.round.number, st.round.index].join(":");
  }

  function onEnter(st) {
    if (onIntro) return;
    if (st.phase === "feedback") {
      const fb = st.feedback;
      announce(fb.isCorrect
        ? "Раскрыто. " + fb.explanation
        : "Ложный след. Верный ответ: " + st.question.options[fb.correctOption] + ". " + (fb.diagnosis || ""));
    } else if (st.phase === "roundResult") {
      announce("Раскрыто улик: " + st.roundResult.correct + " из " + st.roundResult.total);
    } else if (st.phase === "finished") {
      announce("Дело закрыто. Раскрыто улик: " + st.roundResult.correct + " из " + st.roundResult.total);
      Visuals.confetti();
    }
  }

  function render(focusId) {
    const st = trainer.getState();
    const active = document.activeElement;
    const keepFocus = focusId || (active && active.getAttribute && active.getAttribute("data-focus"));

    Visuals.stop();
    $("#screen").innerHTML = onIntro ? introView() : views[st.phase](st);
    renderJournal(st);
    renderBoard(st);

    const key = screenKey(st);
    if (key !== lastKey) {
      lastKey = key;
      const h = $("#screen-title");
      if (h) h.focus();
      onEnter(st);
    } else if (keepFocus) {
      const el = document.querySelector('#screen [data-focus="' + keepFocus + '"]');
      if (el && !el.disabled) el.focus();
    }
  }

  // ───────── Действия ─────────

  function act(fn, opts) {
    opts = opts || {};
    if (opts.guard !== false) {
      if (locked) return;
      locked = true;
      setTimeout(() => { locked = false; }, 350);
    }
    fn();
    render(opts.focus);
  }

  function roundInProgress() {
    if (onIntro) return false;
    const st = trainer.getState();
    if (st.phase !== "question" && st.phase !== "feedback") return false;
    // Ничего ещё не сделано — терять нечего.
    const untouched = st.phase === "question" && st.round.number === 0 &&
      st.round.index === 0 && st.selected === null;
    return !untouched;
  }

  function restartCase() {
    if (roundInProgress() &&
        !window.confirm("Раунд не завершён. Начать новое дело? Журнал и досье будут очищены.")) {
      return;
    }
    act(() => {
      trainer.restart();
      onIntro = false;
      lastKey = null;
    });
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn || btn.disabled) return;
    const action = btn.getAttribute("data-action");
    switch (action) {
      case "start":
        act(() => { onIntro = false; });
        break;
      case "select": {
        const i = Number(btn.getAttribute("data-index"));
        act(() => trainer.select(i), { guard: false, focus: "opt-" + i });
        break;
      }
      case "confirm":
        act(() => trainer.confirm());
        break;
      case "next":
        act(() => trainer.next());
        break;
      case "retry":
        act(() => trainer.startRetry());
        break;
      case "restart":
        restartCase();
        break;
      case "experiment":
        Visuals.experiment(trainer.getState().question.id, $("#lab-stage"));
        break;
      case "sound":
        Visuals.setMuted(!Visuals.isMuted());
        btn.textContent = soundLabel();
        btn.setAttribute("aria-pressed", String(!Visuals.isMuted()));
        break;
    }
  });

  document.addEventListener("keydown", (e) => {
    if (onIntro || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    const st = trainer.getState();
    if (st.phase === "question" && /^[1-9]$/.test(e.key)) {
      const i = Number(e.key) - 1;
      if (i < st.question.options.length) {
        e.preventDefault();
        act(() => trainer.select(i), { guard: false, focus: "opt-" + i });
      }
      return;
    }
    if (e.key === "Enter") {
      // Enter на карточке версии — выбрать её и сразу предъявить.
      const card = e.target.closest && e.target.closest('[data-action="select"]');
      if (card && st.phase === "question") {
        e.preventDefault();
        const i = Number(card.getAttribute("data-index"));
        act(() => { trainer.select(i); trainer.confirm(); });
        return;
      }
      // На остальных кнопках Enter и так нажмёт их — не дублируем действие.
      const tag = e.target && e.target.tagName;
      if (tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "TEXTAREA") return;
      if (st.phase === "question" && st.selected !== null) {
        e.preventDefault();
        act(() => trainer.confirm());
      } else if (st.phase === "feedback") {
        e.preventDefault();
        act(() => trainer.next());
      }
    }
  });

  $("#build").textContent = "сборка " + VERSION;
  render();
})();
