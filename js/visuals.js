/*
 * NEUROTRACE — следственные эксперименты, звук и конфетти.
 * Visuals.experiment(id, container), Visuals.stop(), Visuals.confetti(),
 * Visuals.isMuted(), Visuals.setMuted(bool).
 */
const Visuals = (function () {
  "use strict";

  let timers = [];
  let muted = false;
  let audioCtx = null;

  const reducedMotion = () =>
    !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  function later(fn, ms) {
    timers.push(setTimeout(fn, ms));
  }

  function stop() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  // Короткий «звонок» через Web Audio. Тихо игнорируется, если звук недоступен.
  function beep() {
    if (muted) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = audioCtx || new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const t = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(988, t);
      osc.frequency.exponentialRampToValueAtTime(740, t + 0.25);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.32);
    } catch (e) {
      /* звук — не обязательная часть эксперимента */
    }
  }

  // 1 — трассировка присваивания
  function traceVariables(box) {
    box.innerHTML =
      '<div class="trace">' +
      '  <ol class="trace-steps"></ol>' +
      '  <div class="memory"><span class="memory-label">Ячейка памяти <b>x</b></span>' +
      '    <output class="memory-value">—</output></div>' +
      "</div>";
    const list = box.querySelector(".trace-steps");
    const mem = box.querySelector(".memory-value");
    const steps = [
      { code: "x = 3", note: "записываем 3 в x", mem: "3" },
      { code: "x = x + 2", note: "справа читаем текущее x", mem: null },
      { code: "x = 3 + 2", note: "подставили значение x = 3", mem: null },
      { code: "x = 5", note: "результат записан в x", mem: "5" }
    ];
    steps.forEach((step, i) => {
      later(() => {
        const li = document.createElement("li");
        li.className = "trace-line";
        li.innerHTML = '<code></code><span class="trace-note"></span>';
        li.querySelector("code").textContent = step.code;
        li.querySelector(".trace-note").textContent = "— " + step.note;
        list.appendChild(li);
        if (step.mem !== null) {
          mem.textContent = step.mem;
          mem.classList.remove("flash");
          void mem.offsetWidth; // перезапуск анимации
          mem.classList.add("flash");
        }
      }, i * 900);
    });
  }

  // 2 — четыре сигнала цикла
  function loopBells(box) {
    let html = '<div class="bells">';
    for (let i = 1; i <= 4; i++) {
      html +=
        '<div class="bell-slot"><span class="bell" aria-hidden="true">🔔</span>' +
        '<span class="bell-caption">повтор ' + i + "</span></div>";
    }
    html += '</div><p class="counter" aria-live="polite">Сигналов: 0 из 4</p>';
    box.innerHTML = html;
    const slots = box.querySelectorAll(".bell-slot");
    const counter = box.querySelector(".counter");
    slots.forEach((slot, i) => {
      later(() => {
        slot.classList.add("is-on");
        counter.textContent = "Сигналов: " + (i + 1) + " из 4";
        beep();
      }, 400 + i * 750);
    });
    later(() => {
      counter.textContent = "Итого 4 сигнала — по одному на каждом повторе.";
    }, 400 + 4 * 750);
  }

  // 3 — числовая прямая для ≥ 70
  function numberLine(box) {
    box.innerHTML =
      '<div class="numline">' +
      '  <div class="numline-zones">' +
      '    <div class="zone zone-fail">✗ Незачёт</div>' +
      '    <div class="zone zone-pass">✓ Зачёт (≥ 70)</div>' +
      "  </div>" +
      '  <div class="numline-axis">' +
      '    <span class="point" style="left:16.66%"><i></i><b>69</b></span>' +
      '    <span class="point point-key" style="left:50%"><i></i><b>70</b></span>' +
      '    <span class="point" style="left:83.33%"><i></i><b>71</b></span>' +
      "  </div>" +
      '  <ul class="numline-checks"></ul>' +
      "</div>";
    const root = box.querySelector(".numline");
    const checks = box.querySelector(".numline-checks");
    const rows = [
      ["69 ≥ 70? нет", false],
      ["70 ≥ 70? да — равенство подходит", true],
      ["71 ≥ 70? да", true]
    ];
    later(() => root.classList.add("show-zones"), 300);
    rows.forEach((row, i) => {
      later(() => {
        const li = document.createElement("li");
        li.className = row[1] ? "check-yes" : "check-no";
        li.textContent = (row[1] ? "✓ " : "✗ ") + row[0];
        checks.appendChild(li);
        if (i === 1) root.classList.add("show-key");
      }, 900 + i * 800);
    });
  }

  const experiments = { 1: traceVariables, 2: loopBells, 3: numberLine };

  function experiment(id, container) {
    stop();
    const run = experiments[id];
    if (!run || !container) return;
    container.hidden = false;
    run(container);
  }

  function confetti() {
    const layer = document.getElementById("confetti");
    if (!layer || reducedMotion()) return;
    layer.innerHTML = "";
    const colors = ["#F5B942", "#22C55E", "#E8DFC8", "#B91C1C", "#60A5FA"];
    for (let i = 0; i < 70; i++) {
      const piece = document.createElement("span");
      piece.style.left = Math.random() * 100 + "vw";
      piece.style.background = colors[i % colors.length];
      piece.style.animationDelay = Math.random() * 0.8 + "s";
      piece.style.animationDuration = 2.4 + Math.random() * 1.6 + "s";
      piece.style.setProperty("--drift", (Math.random() * 160 - 80).toFixed(0) + "px");
      piece.style.setProperty("--spin", (Math.random() * 720 - 360).toFixed(0) + "deg");
      layer.appendChild(piece);
    }
    setTimeout(() => { layer.innerHTML = ""; }, 4600);
  }

  return {
    experiment,
    stop,
    confetti,
    beep,
    isMuted: () => muted,
    setMuted: (value) => { muted = !!value; }
  };
})();
