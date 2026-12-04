/*
 * NEUROTRACE — лёгкий дождь на главной.
 * Тонкие косые струи на canvas поверх доски, под шапкой. Не мешает кликам.
 * Выключен при «уменьшить движение» и когда вкладка скрыта.
 */
const Rain = (function () {
  "use strict";
  let canvas = null, ctx = null, drops = [], raf = 0, running = false, w = 0, h = 0, dpr = 1, last = 0;

  const WIND = 0.22; // наклон: сдвиг по x на 1 px падения

  function reduced() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function drop(anywhere) {
    const z = Math.random(); // 0 — далеко, 1 — близко
    return {
      x: Math.random() * (w + h * WIND) - h * WIND,
      y: anywhere ? Math.random() * h : -20 - Math.random() * h * 0.3,
      len: 10 + z * 16,
      v: 520 + z * 520, // px/с
      a: 0.08 + z * 0.16,
      lw: 0.6 + z * 0.6
    };
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(110, (w * h) / 14000));
    drops = Array.from({ length: n }, () => drop(true));
  }

  function frame(t) {
    if (!running) return;
    const dt = Math.min(0.05, (t - (last || t)) / 1000);
    last = t;
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = "round";
    for (const d of drops) {
      d.y += d.v * dt;
      d.x += d.v * dt * WIND;
      if (d.y - d.len > h) Object.assign(d, drop(false));
      ctx.strokeStyle = "rgba(205, 215, 225, " + d.a + ")";
      ctx.lineWidth = d.lw;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - d.len * WIND, d.y - d.len);
      ctx.stroke();
    }
    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (running || reduced() || document.hidden) return;
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.className = "rain";
      canvas.setAttribute("aria-hidden", "true");
      document.body.appendChild(canvas);
      ctx = canvas.getContext("2d");
      window.addEventListener("resize", () => { if (canvas) resize(); });
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) pause();
        else if (canvas && canvas.classList.contains("is-on")) start();
      });
    }
    resize();
    running = true; last = 0;
    canvas.classList.add("is-on");
    raf = requestAnimationFrame(frame);
  }

  function pause() {
    running = false;
    cancelAnimationFrame(raf);
  }

  function stop() {
    pause();
    if (canvas) { canvas.classList.remove("is-on"); ctx.clearRect(0, 0, w, h); }
  }

  return { start, stop };
})();
