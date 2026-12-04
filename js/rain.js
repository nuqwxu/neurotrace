/*
 * NEUROTRACE — мокрое стекло на главной.
 * Слой водяной пыли, неровные капли-линзы (тёмный край, тонкий свет снизу, маленький блик),
 * крупные капли стекают, вбирают мелкие и стирают пыль, оставляя мокрую дорожку.
 * Canvas поверх доски, под шапкой; клики проходят насквозь.
 * При «уменьшить движение» — неподвижное мокрое стекло. Скрытая вкладка — пауза.
 */
const Rain = (function () {
  "use strict";
  let canvas = null, ctx = null, mist = null, mctx = null;
  let drops = [], streaks = [], streakAcc = 0, raf = 0, running = false, shown = false, w = 0, h = 0, dpr = 1, last = 0, spawnAcc = 0;

  const reduced = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const TAU = Math.PI * 2;

  function maxDrops() { return Math.round(Math.min(520, (w * h) / 2600)); }

  // Неровный контур: радиус по углу с несколькими гармониками
  function shape() {
    const k = [rnd(0, 0.08), rnd(0, 0.06), rnd(0, 0.04)], ph = [rnd(0, TAU), rnd(0, TAU), rnd(0, TAU)];
    return (a) => 1 + k[0] * Math.sin(2 * a + ph[0]) + k[1] * Math.sin(3 * a + ph[1]) + k[2] * Math.sin(5 * a + ph[2]);
  }

  function blob(c, r, f, sy) {
    c.beginPath();
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * TAU, rr = r * f(a);
      const x = Math.cos(a) * rr, y = Math.sin(a) * rr * sy;
      if (i) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.closePath();
  }

  // Капля рисуется один раз в свой маленький canvas, дальше только копируется
  function sprite(d) {
    const r = d.r, sy = d.sy, pad = 3, size = Math.ceil((r * 1.25 * Math.max(1, sy) + pad) * 2);
    const c = document.createElement("canvas");
    c.width = c.height = Math.ceil(size * dpr);
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    g.translate(size / 2, size / 2);

    // линза: почти прозрачная середина, тёмный край — так вода преломляет тёмный фон
    blob(g, r, d.f, sy);
    const body = g.createRadialGradient(0, -r * 0.15, r * 0.1, 0, 0, r * 1.1);
    body.addColorStop(0, "rgba(40, 34, 28, 0.04)");
    body.addColorStop(0.7, "rgba(15, 12, 10, 0.16)");
    body.addColorStop(1, "rgba(5, 4, 3, 0.42)");
    g.fillStyle = body;
    g.fill();

    // свет лампы, прошедший сквозь каплю, собирается у нижнего края
    g.save();
    blob(g, r, d.f, sy);
    g.clip();
    const glow = g.createLinearGradient(0, -r * sy, 0, r * sy);
    glow.addColorStop(0, "rgba(255, 236, 205, 0)");
    glow.addColorStop(0.62, "rgba(255, 236, 205, 0)");
    glow.addColorStop(0.92, "rgba(255, 232, 200, " + (0.10 + Math.min(0.12, r * 0.012)) + ")");
    glow.addColorStop(1, "rgba(255, 232, 200, 0.02)");
    g.fillStyle = glow;
    g.fillRect(-r * 1.3, -r * 1.3 * sy, r * 2.6, r * 2.6 * sy);
    g.restore();

    // маленький блик сверху слева — только у заметных капель
    if (r > 2.2) {
      g.fillStyle = "rgba(255, 248, 235, " + Math.min(0.55, 0.18 + r * 0.04) + ")";
      g.beginPath();
      g.ellipse(-r * 0.38, -r * 0.45 * sy, Math.max(0.5, r * 0.11), Math.max(0.35, r * 0.07), -0.7, 0, TAU);
      g.fill();
    }
    d.img = c; d.size = size;
  }

  function makeDrop(x, y, r) {
    const d = { x, y, r, sy: rnd(1.0, 1.12), f: shape(), age: 0, life: rnd(9, 20), vy: 0, slide: false, trail: 0, wob: rnd(0, TAU) };
    sprite(d);
    return d;
  }

  // Слой водяной пыли: сотни мельчайших капель, рисуется один раз
  function paintMist() {
    mist.width = Math.round(w * dpr); mist.height = Math.round(h * dpr);
    mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round((w * h) / 950);
    for (let i = 0; i < n; i++) {
      const x = rnd(0, w), y = rnd(0, h), r = Math.pow(Math.random(), 2.2) * 1.6 + 0.3;
      mctx.fillStyle = "rgba(8, 6, 5, " + rnd(0.18, 0.35) + ")";
      mctx.beginPath(); mctx.arc(x, y, r, 0, TAU); mctx.fill();
      mctx.fillStyle = "rgba(255, 238, 210, " + rnd(0.05, 0.16) + ")";
      mctx.beginPath(); mctx.arc(x - r * 0.2, y + r * 0.35, r * 0.45, 0, TAU); mctx.fill();
    }
  }

  // Стекающая капля стирает пыль: мокрая дорожка остаётся чистой
  function wipe(x, y, r) {
    mctx.save();
    mctx.globalCompositeOperation = "destination-out";
    mctx.fillStyle = "rgba(0, 0, 0, 0.9)";
    mctx.beginPath(); mctx.ellipse(x, y, r * 0.85, r, 0, 0, TAU); mctx.fill();
    mctx.restore();
  }

  function hit() {
    const x = rnd(0, w), y = rnd(0, h);
    const r = Math.random() < 0.2 ? rnd(4.5, 8) : rnd(1.2, 3.8);
    drops.push(makeDrop(x, y, r));
    if (r > 4 && Math.random() < 0.6) {
      for (let i = 0, n = 1 + (Math.random() * 3 | 0); i < n; i++) {
        const a = rnd(0, TAU), dist = r * rnd(1.5, 3);
        drops.push(makeDrop(x + Math.cos(a) * dist, y + Math.sin(a) * dist, rnd(0.5, 1.2)));
      }
    }
  }

  // Капли, летящие мимо стекла: быстрые косые штрихи; часть всё же бьётся о стекло
  function spawnStreak() {
    const speed = rnd(1300, 2100), ang = rnd(0.12, 0.22);
    streaks.push({ x: rnd(-w * 0.1, w), y: rnd(-120, -10), vx: Math.sin(ang) * speed, vy: Math.cos(ang) * speed,
      len: rnd(26, 60), a: rnd(0.12, 0.3), hitY: Math.random() < 0.3 ? rnd(h * 0.05, h * 0.95) : Infinity });
  }

  function step(dt) {
    streakAcc += dt * w / 45;
    while (streakAcc > 1) { streakAcc -= 1; spawnStreak(); }
    for (const st of streaks) {
      st.x += st.vx * dt; st.y += st.vy * dt;
      if (st.y >= st.hitY) {
        st.dead = true;
        if (drops.length < maxDrops() * 1.15) {
          const r = Math.random() < 0.25 ? rnd(3.5, 6) : rnd(1, 3);
          drops.push(makeDrop(st.x, st.y, r));
          if (Math.random() < 0.5) drops.push(makeDrop(st.x + rnd(-8, 8), st.y + rnd(-6, 6), rnd(0.5, 1.1)));
        }
      }
    }
    streaks = streaks.filter((st) => !st.dead && st.y - st.len < h && st.x < w + 80);

    spawnAcc += dt * (w * h) / 20000;
    while (spawnAcc > 1) { spawnAcc -= 1; if (drops.length < maxDrops()) hit(); }

    for (const d of drops) {
      d.age += dt;
      if (!d.slide && d.r > 3.8 && d.age > 0.6 && Math.random() < dt * 0.4) d.slide = true;
      if (!d.slide) continue;
      d.vy = Math.min(d.vy + 520 * dt, 140 + d.r * 26);
      // по стеклу капля идёт рывками: то задерживается, то срывается
      if (Math.random() < dt * 0.7) d.vy *= 0.5;
      d.y += d.vy * dt;
      d.wob += dt * 2.2;
      d.x += Math.sin(d.wob) * 4 * dt;
      d.age = Math.min(d.age, d.life - 3);
      wipe(d.x, d.y - d.r * 0.4, d.r);
      d.trail += d.vy * dt;
      if (d.trail > d.r * 3.5) {
        d.trail = 0;
        if (Math.random() < 0.7) drops.push(makeDrop(d.x + rnd(-0.6, 0.6), d.y - d.r * 1.8, rnd(0.4, 1)));
      }
    }
    for (const a of drops) {
      if (!a.slide) continue;
      for (const b of drops) {
        if (b === a || b.dead || b.slide) continue;
        const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r * 0.5;
        if (dx * dx + dy * dy < rr * rr) {
          a.r = Math.min(10, Math.sqrt(a.r * a.r + b.r * b.r * 0.6));
          b.dead = true; a.grow = true;
        }
      }
      if (a.grow) { a.grow = false; sprite(a); }
    }
    drops = drops.filter((d) => !d.dead && d.age < d.life && d.y - d.r < h + 10);
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(mist, 0, 0, w, h);
    for (const d of drops) {
      // появление: капля растекается за 80 мс; высыхание — медленно
      const a = Math.min(1, d.age / 0.08) * Math.min(1, (d.life - d.age) / 3);
      if (a <= 0) continue;
      const k = d.age < 0.08 ? 0.7 + (d.age / 0.08) * 0.3 : 1;
      const s = d.size * k;
      ctx.globalAlpha = a;
      ctx.drawImage(d.img, d.x - s / 2, d.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    // штрихи пролетающих капель
    ctx.lineCap = "round";
    for (const st of streaks) {
      const k = st.len / Math.hypot(st.vx, st.vy);
      const g = ctx.createLinearGradient(st.x - st.vx * k, st.y - st.vy * k, st.x, st.y);
      g.addColorStop(0, "rgba(230, 225, 215, 0)");
      g.addColorStop(1, "rgba(235, 230, 220, " + st.a + ")");
      ctx.strokeStyle = g; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(st.x - st.vx * k, st.y - st.vy * k); ctx.lineTo(st.x, st.y); ctx.stroke();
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
    paintMist();
    drops = drops.filter((d) => d.x < w && d.y < h);
    drops.forEach(sprite);
  }

  function seed(n) {
    for (let i = 0; i < n; i++) {
      const d = makeDrop(rnd(0, w), rnd(0, h), Math.random() < 0.18 ? rnd(4, 7) : rnd(0.8, 3.5));
      d.age = rnd(0.5, d.life * 0.5);
      drops.push(d);
    }
  }

  function init() {
    canvas = document.createElement("canvas");
    canvas.className = "rain";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d");
    mist = document.createElement("canvas");
    mctx = mist.getContext("2d");
    window.addEventListener("resize", () => { if (!shown) return; resize(); if (!running) draw(); });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) pause();
      else if (shown) play();
    });
  }

  function play() {
    if (running || document.hidden) return;
    if (reduced()) { draw(); return; }
    running = true; last = 0;
    raf = requestAnimationFrame(frame);
  }

  function pause() { running = false; cancelAnimationFrame(raf); }

  function start() {
    if (shown) return;
    if (!canvas) init();
    shown = true;
    drops = []; streaks = [];
    resize();
    seed(Math.round(maxDrops() * 0.75));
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
