/*
 * NEUROTRACE — фон «нейросеть»: узлы и связи на canvas.
 * Лёгкий: ~40 узлов, пауза на скрытой вкладке, без движения при prefers-reduced-motion.
 */
(function () {
  "use strict";
  const canvas = document.getElementById("neural-bg");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  let w = 0, h = 0, dpr = 1, nodes = [], raf = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round(Math.min(48, Math.max(18, (w * h) / 32000)));
    nodes = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.25,
      vy: (Math.random() - 0.5) * 0.25,
      r: 1 + Math.random() * 1.6,
      c: Math.random() < 0.7 ? "167,139,250" : "56,189,248"
    }));
    draw();
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    const max = 150;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x, dy = a.y - b.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < max) {
          ctx.strokeStyle = "rgba(" + a.c + "," + (0.13 * (1 - d / max)).toFixed(3) + ")";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
    nodes.forEach((n) => {
      ctx.fillStyle = "rgba(" + n.c + ",0.55)";
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function step() {
    nodes.forEach((n) => {
      n.x += n.vx;
      n.y += n.vy;
      if (n.x < 0 || n.x > w) n.vx *= -1;
      if (n.y < 0 || n.y > h) n.vy *= -1;
    });
    draw();
    raf = requestAnimationFrame(step);
  }

  function play() {
    cancelAnimationFrame(raf);
    if (document.hidden || (reduce && reduce.matches)) { draw(); return; }
    raf = requestAnimationFrame(step);
  }

  window.addEventListener("resize", () => { resize(); play(); });
  document.addEventListener("visibilitychange", play);
  if (reduce && reduce.addEventListener) reduce.addEventListener("change", play);
  resize();
  play();
})();
