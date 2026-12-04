/*
 * NEUROTRACE — дождь на главной, как на лобовом стекле.
 * Капля врезается в стекло (вспышка, кольцо, брызги), остаётся линзой с бликом,
 * крупные капли стекают вниз, собирают мелкие и оставляют дорожку.
 * Canvas поверх доски, под шапкой; клики проходят насквозь.
 * При «уменьшить движение» — неподвижные капли без анимации. Скрытая вкладка — пауза.
 */
const Rain = (function () {
  "use strict";
  let canvas = null, ctx = null, drops = [], splashes = [];
  let raf = 0, running = false, shown = false, w = 0, h = 0, dpr = 1, last = 0, spawnAcc = 0;

  const reduced = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const rnd = (a, b) => a + Math.random() * (b - a);

  function maxDrops() { return Math.round(Math.min(260, (w * h) / 5000)); }

  function makeDrop(x, y, r, impact) {
    return {
      x, y, r,
      sx: rnd(0.9, 1.05), sy: rnd(1.0, 1.18), // капля чуть вытянута по вертикали
      age: impact ? 0 : 1, life: rnd(7, 16),
      vy: 0, slide: false, trail: 0, wob: rnd(0, 6.28)
    };
  }

  // Удар: крупная капля, кольцо и пара брызг вокруг
  function hit() {
    const x = rnd(0, w), y = rnd(0, h);
    const r = Math.random() < 0.22 ? rnd(8, 14) : rnd(2.5, 7);
    drops.push(makeDrop(x, y, r, true));
    splashes.push({ x, y, r, t: 0 });
    const n = r > 6 ? 2 + (Math.random() * 4 | 0) : Math.random() * 2 | 0;
    for (let i = 0; i < n; i++) {
      const a = rnd(0, 6.28), d = r * rnd(1.6, 3.4);
      drops.push(makeDrop(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, rnd(0.7, 1.6), true));
    }
  }

  // Капля-линза: тень, тело, светлый край снизу (свет проходит сквозь воду), блик сверху слева
  function drawDrop(d, k) {
    const rx = d.r * d.sx * k, ry = d.r * d.sy * k;
    if (rx < 0.3) return;
    const fade = Math.min(1, d.age / 0.12) * Math.min(1, (d.life - d.age) / 2.5);
    if (fade <= 0) return;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(d.x, d.y);

    // тень капли на стекле
    ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
    ctx.beginPath(); ctx.ellipse(rx * 0.12, ry * 0.22, rx, ry, 0, 0, 6.2832); ctx.fill();

    // тело
    const body = ctx.createRadialGradient(-rx * 0.3, -ry * 0.35, 0, 0, 0, Math.max(rx, ry));
    body.addColorStop(0, "rgba(255, 255, 255, 0.10)");
    body.addColorStop(0.55, "rgba(190, 200, 210, 0.07)");
    body.addColorStop(0.85, "rgba(20, 18, 16, 0.30)");
    body.addColorStop(1, "rgba(0, 0, 0, 0.45)");
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, 6.2832); ctx.fill();

    if (rx > 1.3) {
      // светлый серп снизу
      ctx.strokeStyle = "rgba(235, 240, 245, 0.32)";
      ctx.lineWidth = Math.max(0.6, rx * 0.16);
      ctx.beginPath(); ctx.ellipse(0, 0, rx * 0.78, ry * 0.78, 0, 0.35, 2.8); ctx.stroke();
      // блик
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.beginPath(); ctx.ellipse(-rx * 0.35, -ry * 0.42, rx * 0.22, ry * 0.15, -0.6, 0, 6.2832); ctx.fill();
    } else {
      ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
      ctx.beginPath(); ctx.arc(-rx * 0.3, -ry * 0.3, Math.max(0.35, rx * 0.35), 0, 6.2832); ctx.fill();
    }
    ctx.restore();
  }

  function drawSplash(s) {
    const p = s.t / 0.35; // 0..1
    if (p >= 1) return;
    ctx.strokeStyle = "rgba(225, 232, 240, " + (0.45 * (1 - p)) + ")";
    ctx.lineWidth = Math.max(0.5, s.r * 0.25 * (1 - p));
    ctx.beginPath(); ctx.ellipse(s.x, s.y, s.r * (1 + p * 2.6), s.r * (0.9 + p * 2.2), 0, 0, 6.2832); ctx.stroke();
  }

  function step(dt) {
    spawnAcc += dt * (w * h) / 45000; // частота ударов растёт с площадью экрана
    while (spawnAcc > 1) { spawnAcc -= 1; if (drops.length < maxDrops()) hit(); }

    for (const d of drops) {
      d.age += dt;
      if (!d.slide && d.r > 7 && d.age > 0.5 && Math.random() < dt * 0.35) d.slide = true;
      if (d.slide) {
        d.vy = Math.min(d.vy + 260 * dt, 70 + d.r * 14);
        d.y += d.vy * dt;
        d.wob += dt * 3;
        d.x += Math.sin(d.wob) * 6 * dt;
        d.age = Math.min(d.age, d.life - 3); // стекающая не высыхает
        d.trail += d.vy * dt;
        if (d.trail > d.r * 2.2) { // дорожка из мелких капель
          d.trail = 0;
          drops.push(makeDrop(d.x + rnd(-1, 1), d.y - d.r * 1.6, rnd(0.6, 1.3), false));
          d.r = Math.max(4, d.r - 0.06);
        }
      }
    }
    // стекающая капля вбирает те, что на её пути
    for (const a of drops) {
      if (!a.slide) continue;
      for (const b of drops) {
        if (b === a || b.dead || b.slide) continue;
        const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r * 0.6;
        if (dx * dx + dy * dy < rr * rr) { a.r = Math.min(18, Math.sqrt(a.r * a.r + b.r * b.r)); b.dead = true; }
      }
    }
    drops = drops.filter((d) => !d.dead && d.age < d.life && d.y - d.r < h + 10);
    for (const s of splashes) s.t += dt;
    splashes = splashes.filter((s) => s.t < 0.35);
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    for (const s of splashes) drawSplash(s);
    for (const d of drops) {
      // в момент удара капля сплющивается и тут же собирается
      const k = d.age < 0.12 ? 1.35 - (d.age / 0.12) * 0.35 : 1;
      drawDrop(d, k);
    }
  }

  function frame(t) {
    if (!running) return;
    const dt = Math.min(0.05, (t - (last || t)) / 1000);
    last = t;
    step(dt);
    draw();
    raf = requestAnimationFrame(frame);
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drops = drops.filter((d) => d.x < w && d.y < h);
  }

  // Капли, которые уже сидят на стекле к моменту открытия страницы
  function seed(n) {
    for (let i = 0; i < n; i++) {
      const d = makeDrop(rnd(0, w), rnd(0, h), Math.random() < 0.2 ? rnd(6, 11) : rnd(1.2, 5), false);
      d.age = rnd(0.3, d.life * 0.5);
      drops.push(d);
    }
  }

  function init() {
    canvas = document.createElement("canvas");
    canvas.className = "rain";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d");
    window.addEventListener("resize", () => { resize(); if (!running && shown) draw(); });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) pause();
      else if (shown) play();
    });
  }

  function play() {
    if (running || document.hidden) return;
    if (reduced()) { draw(); return; } // неподвижные капли
    running = true; last = 0;
    raf = requestAnimationFrame(frame);
  }

  function pause() { running = false; cancelAnimationFrame(raf); }

  function start() {
    if (shown) return;
    if (!canvas) init();
    shown = true;
    resize();
    drops = []; splashes = [];
    seed(Math.round(maxDrops() * 0.6));
    canvas.classList.add("is-on");
    play();
  }

  function stop() {
    if (!shown) return;
    shown = false;
    pause();
    canvas.classList.remove("is-on");
  }

  return { start, stop };
})();
