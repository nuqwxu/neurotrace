/*
 * NEUROTRACE — иллюстрации: нуарная графика в SVG.
 *
 * Стиль: плоские заливки в 4–5 тонах, один источник света, жёсткие тени,
 * полосы света от жалюзи, зерно бумаги и виньетка. Красный — только улики.
 * Все рисунки оригинальные и строятся из строк, без внешних файлов.
 *
 *   Art.scene(kind)      сцена вступления: time | line0 | line1 | accent | task
 *   Art.portrait(topic)  подозреваемый: силуэт с контровым светом на фоне ростовой линейки
 *   Art.place(topic)     место проверки алиби
 *   Art.icon(name)       значок 24×24: vars | loops | cond | arrays | funcs | hint
 *
 * Анимация: класс «d» — линия прорисовывается (stroke-dashoffset), «f» — проявляется.
 * Общие градиенты, узоры и фильтры лежат в одном скрытом <svg> (Art.defs).
 */
const Art = (function () {
  "use strict";

  // Палитра
  const C = {
    ink: "#0C0A09",     // глубокая тень
    ink1: "#161311",
    ink2: "#1F1B18",
    ink3: "#2A2521",
    ink4: "#3A332D",    // освещённая грань
    ink5: "#4E453D",
    cream: "#E6DCCB",   // свет
    cream2: "#B8AD9B",
    moon: "#8FA4B3",    // холодный лунный свет
    red: "#D90019",
    red2: "#A00C12"
  };

  const DEFS =
    '<svg class="art-defs" aria-hidden="true" focusable="false" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden">' +
    "<defs>" +
    '<linearGradient id="nt-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#10141A"/><stop offset="0.7" stop-color="#1E1D1F"/><stop offset="1" stop-color="#2B2420"/></linearGradient>' +
    '<linearGradient id="nt-cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F1E6D0" stop-opacity="0.55"/><stop offset="1" stop-color="#F1E6D0" stop-opacity="0"/></linearGradient>' +
    '<linearGradient id="nt-screen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1D2A30"/><stop offset="1" stop-color="#0E1518"/></linearGradient>' +
    '<radialGradient id="nt-glow"><stop offset="0" stop-color="#F1E6D0" stop-opacity="0.5"/><stop offset="1" stop-color="#F1E6D0" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="nt-redglow"><stop offset="0" stop-color="#D90019" stop-opacity="0.75"/><stop offset="1" stop-color="#D90019" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="nt-moonglow"><stop offset="0" stop-color="#A9BCC9" stop-opacity="0.35"/><stop offset="1" stop-color="#A9BCC9" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="nt-screenglow"><stop offset="0" stop-color="#7FB2C4" stop-opacity="0.32"/><stop offset="1" stop-color="#7FB2C4" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="nt-vignette" cx="0.5" cy="0.45" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.7"/></radialGradient>' +
    '<pattern id="nt-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="none"/><path d="M0 0 V5" stroke="#E6DCCB" stroke-opacity="0.16" stroke-width="1"/></pattern>' +
    '<pattern id="nt-hatchdark" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><path d="M0 0 V4" stroke="#000" stroke-opacity="0.45" stroke-width="1.2"/></pattern>' +
    '<pattern id="nt-dots" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="0.8" fill="#E6DCCB" fill-opacity="0.22"/></pattern>' +
    '<filter id="nt-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.95" numOctaves="2" stitchTiles="stitch" result="n"/>' +
    '<feColorMatrix in="n" values="0 0 0 0 0.92  0 0 0 0 0.88  0 0 0 0 0.8  0 0 0 0.16 -0.02"/></filter>' +
    "</defs></svg>";

  function ensureDefs() {
    if (typeof document === "undefined" || !document.body || document.querySelector(".art-defs")) return;
    document.body.insertAdjacentHTML("afterbegin", DEFS);
  }

  // Детерминированный «случай» — окна и капли дождя одинаковы при каждой отрисовке
  function rng(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  function svg(viewBox, body, cls) {
    ensureDefs();
    let k = 0;
    body = body.replace(/<(\w+) class="d([ "])/g, (m, tag, rest) => "<" + tag + ' pathLength="1" style="--k:' + (k++) + '" class="d' + rest);
    return '<svg class="art ' + (cls || "") + '" viewBox="' + viewBox + '" aria-hidden="true" focusable="false">' + body + "</svg>";
  }

  // Зерно и виньетка поверх рисунка
  function finish(w, h, vignette) {
    return (vignette === false ? "" : '<rect width="' + w + '" height="' + h + '" fill="url(#nt-vignette)"/>') +
      '<rect width="' + w + '" height="' + h + '" filter="url(#nt-grain)" opacity="0.9"/>';
  }

  // Окна дома: часть горит
  function windows(x, y, w, h, cols, rows, seed, lit) {
    const r = rng(seed);
    let out = "";
    const cw = w / cols, rh = h / rows;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const on = r() < lit;
        out += '<rect x="' + (x + i * cw + cw * 0.28).toFixed(1) + '" y="' + (y + j * rh + rh * 0.25).toFixed(1) +
          '" width="' + (cw * 0.44).toFixed(1) + '" height="' + (rh * 0.45).toFixed(1) + '" fill="' + (on ? "#D9C79F" : "#2B2723") +
          '" opacity="' + (on ? (0.55 + r() * 0.4).toFixed(2) : "1") + '"/>';
      }
    }
    return out;
  }

  function rain(w, h, n, seed, opacity) {
    const r = rng(seed);
    let d = "";
    for (let i = 0; i < n; i++) {
      const x = r() * (w + 60), y = r() * h, l = 8 + r() * 14;
      d += "M" + x.toFixed(1) + " " + y.toFixed(1) + " l" + (-l * 0.28).toFixed(1) + " " + l.toFixed(1) + " ";
    }
    return '<path d="' + d + '" stroke="#C9D3DA" stroke-opacity="' + (opacity || 0.14) + '" stroke-width="0.8"/>';
  }

  // ───────── Сцены вступления (400×300) ─────────

  const SCENES = {
    // Ночной Нейрополис: башня «Нейрон», часы показывают 23:52, в одном окне горит красный
    time() {
      // Стрелки: 23:52 → минутная 312°, часовая ≈ 356°
      const hand = (deg, len, cx, cy) => {
        const a = (deg - 90) * Math.PI / 180;
        return (cx + Math.cos(a) * len).toFixed(1) + " " + (cy + Math.sin(a) * len).toFixed(1);
      };
      return svg("0 0 400 300",
        '<rect width="400" height="300" fill="url(#nt-sky)"/>' +
        '<circle cx="320" cy="64" r="70" fill="url(#nt-moonglow)"/>' +
        '<circle cx="320" cy="64" r="22" fill="#D8D6CB"/><circle cx="331" cy="57" r="20" fill="#121519"/>' +
        '<g fill="#B9C3CA"><circle cx="40" cy="30" r="0.9"/><circle cx="96" cy="58" r="0.7"/><circle cx="150" cy="22" r="1"/><circle cx="262" cy="34" r="0.8"/><circle cx="372" cy="128" r="0.7"/><circle cx="236" cy="88" r="0.6"/></g>' +
        // Дальний город
        '<path d="M0 214 V170 H22 V156 H40 V176 H58 V148 H70 V140 H78 V148 H92 V186 H118 V164 H140 V214 Z M262 214 V160 H280 V146 H300 V170 H318 V136 H330 V128 H334 V136 H350 V176 H372 V158 H400 V214 Z" fill="#191A1C"/>' +
        windows(58, 152, 34, 30, 3, 3, 3, 0.35) + windows(318, 140, 32, 34, 3, 3, 9, 0.3) +
        // Ближние дома
        '<path d="M0 300 V198 H46 V184 H96 V300 Z" fill="#141312"/>' + windows(6, 204, 86, 86, 6, 6, 11, 0.22) +
        '<path d="M286 300 V188 H340 V176 H400 V300 Z" fill="#141312"/>' + windows(292, 194, 104, 98, 6, 6, 21, 0.2) +
        // Башня: левая грань освещена луной, правая в тени
        '<path d="M160 300 V128 L172 116 V84 L200 46 L228 84 V116 L240 128 V300 Z" fill="#1B1917"/>' +
        '<path d="M160 300 V128 L172 116 V84 L200 46 V300 Z" fill="#2E2A27"/>' +
        '<path d="M172 116 V84 L200 46 V84 Z" fill="#3B3631"/>' +
        '<path d="M200 46 V18" stroke="#3B3631" stroke-width="2"/>' +
        '<path d="M178 140 V292 M186 140 V292 M214 140 V292 M222 140 V292" stroke="#0C0A09" stroke-opacity="0.5" stroke-width="1"/>' +
        windows(166, 140, 68, 150, 4, 9, 5, 0.12) +
        // Часы
        '<circle cx="200" cy="100" r="17" fill="#0C0A09"/><circle cx="200" cy="100" r="14" fill="#E6DCCB"/>' +
        '<path d="M200 88 V91 M212 100 H209 M200 112 V109 M188 100 H191" stroke="#3A332D" stroke-width="1.4"/>' +
        '<path d="M200 100 L' + hand(356, 8, 200, 100) + '" stroke="#0C0A09" stroke-width="2.2" stroke-linecap="round"/>' +
        '<path d="M200 100 L' + hand(312, 11.5, 200, 100) + '" stroke="#0C0A09" stroke-width="1.4" stroke-linecap="round"/>' +
        '<circle cx="200" cy="100" r="1.6" fill="#D90019"/>' +
        // Окно кабинета на 23-м этаже
        '<circle class="f blink" cx="210" cy="170" r="22" fill="url(#nt-redglow)"/>' +
        '<rect class="f fill-ac blink" x="205" y="164" width="10" height="13" fill="#D90019"/>' +
        '<circle class="f fill-ac blink" cx="200" cy="17" r="2.6" fill="#D90019"/><circle cx="200" cy="17" r="9" fill="url(#nt-redglow)" opacity="0.7"/>' +
        // Фонарь и световой конус
        '<path d="M300 300 V214 C300 206 306 202 314 202 H322" stroke="#0C0A09" stroke-width="3" fill="none"/>' +
        '<path d="M316 199 H332 L328 206 H320 Z" fill="#0C0A09"/>' +
        '<path d="M320 206 L280 300 H372 L328 206 Z" fill="url(#nt-cone)" opacity="0.65"/>' +
        '<ellipse cx="326" cy="292" rx="40" ry="5" fill="#F1E6D0" opacity="0.12"/>' +
        rain(400, 300, 70, 7) +
        finish(400, 300));
    },

    // Кабинет Воронова: полосы света от жалюзи, опрокинутый стул, меловой контур, метка улики
    line0() {
      let blinds = "", stripes = "";
      for (let i = 0; i < 9; i++) blinds += '<rect x="262" y="' + (36 + i * 12) + '" width="96" height="5" fill="#0C0A09" opacity="0.85"/>';
      for (let i = 0; i < 7; i++) {
        const y = 196 + i * 15;
        stripes += '<path d="M' + (120 + i * 18) + " " + y + " L" + (250 + i * 18) + " " + y + " L" + (236 + i * 20) + " " + (y + 7) + " L" + (104 + i * 20) + " " + (y + 7) + ' Z" fill="#F1E6D0" opacity="0.1"/>';
      }
      return svg("0 0 400 300",
        '<rect width="400" height="300" fill="#1C1916"/>' +
        '<rect y="190" width="400" height="110" fill="#141210"/>' +
        '<path d="M0 214 H400 M0 242 H400 M0 276 H400 M120 190 L60 300 M240 190 L270 300 M330 190 L400 260" stroke="#0C0A09" stroke-opacity="0.7" stroke-width="1"/>' +
        '<rect y="186" width="400" height="5" fill="#0C0A09"/>' +
        // Окно с жалюзи, за ним луна
        '<rect x="254" y="28" width="112" height="128" fill="#0C0A09"/>' +
        '<rect x="262" y="34" width="96" height="116" fill="#33404A"/>' +
        '<circle cx="330" cy="70" r="12" fill="#B5C2CA" opacity="0.8"/>' + blinds +
        '<path d="M310 34 V150" stroke="#0C0A09" stroke-width="3"/>' +
        // Полосы света на стене и полу
        '<path d="M262 160 L140 300 H180 L280 160 Z" fill="#F1E6D0" opacity="0.04"/>' + stripes +
        // Стол
        '<path d="M28 164 L54 148 H214 L196 164 Z" fill="#3A332D"/>' +
        '<path d="M28 164 H196 V176 H28 Z" fill="#26211D"/>' +
        '<path d="M38 176 V250 H48 V176 Z M176 176 V250 H186 V176 Z" fill="#1A1715"/>' +
        '<path d="M120 176 H186 V232 H120 Z" fill="#211D1A"/><path d="M128 194 H178 M128 214 H178" stroke="#0C0A09" stroke-width="1.5"/>' +
        // Лампа и её свет
        '<path d="M86 150 L60 162 H170 L132 150 Z" fill="url(#nt-cone)" opacity="0.7"/>' +
        '<path d="M98 150 H118 V146 H98 Z M106 146 V112 L94 100" stroke="#0C0A09" stroke-width="3" fill="none"/>' +
        '<path d="M80 96 L104 88 L110 102 L88 108 Z" fill="#0C0A09"/><path d="M88 108 L110 102" stroke="#E6DCCB" stroke-opacity="0.6" stroke-width="1"/>' +
        // Бумаги
        '<path d="M140 150 L166 146 L170 156 L144 160 Z" fill="#CFC5B2" opacity="0.85"/><path d="M60 156 L82 158 L80 166 L58 164 Z" fill="#B8AD9B" opacity="0.6"/>' +
        '<path d="M228 206 L250 202 L254 212 L232 216 Z" fill="#CFC5B2" opacity="0.7"/><path d="M262 248 L282 252 L278 262 L258 258 Z" fill="#B8AD9B" opacity="0.55"/>' +
        // Опрокинутый стул
        '<path d="M300 232 L344 214 L350 224 L306 242 Z" fill="#0C0A09"/><path d="M344 214 L352 176 L362 178 L354 218 Z" fill="#0C0A09"/>' +
        '<path d="M310 240 L300 268 M338 228 L332 258 M352 176 L362 178" stroke="#0C0A09" stroke-width="4" stroke-linecap="round"/>' +
        '<path d="M300 232 L344 214" stroke="#E6DCCB" stroke-opacity="0.35" stroke-width="1"/>' +
        // Меловой контур
        '<path class="d chalk" d="M104 254 C98 243 81 244 80 256 C79 268 92 274 102 266 L108 270 L120 283 L128 292 L135 288 L125 275 L133 270 L176 268 L214 282 L238 291 L241 284 L219 273 L237 270 L253 267 L251 260 L228 262 L180 256 L150 252 L160 237 L171 227 L165 222 L152 234 L139 250 L114 250 Z"/>' +
        '<path d="M120 276 C132 272 146 272 152 278" stroke="#D90019" stroke-opacity="0.35" stroke-width="5" stroke-linecap="round" fill="none"/>' +
        // Метка улики
        '<path class="f" d="M332 288 L344 266 L356 288 Z" fill="#D90019"/>' +
        '<text class="f marker" x="344" y="285" text-anchor="middle" fill="#0C0A09" style="fill:#0C0A09">1</text>' +
        finish(400, 300));
    },

    // Коридор и запертая дверь: свет из-под двери, камера с перерезанным кабелем, лента ограждения
    line1() {
      return svg("0 0 400 300",
        '<rect width="400" height="300" fill="#0C0A09"/>' +
        '<path d="M60 40 H340 V250 H60 Z" fill="#1F1B18"/>' +
        '<path d="M0 0 L60 40 V250 L0 300 Z" fill="#151311"/><path d="M400 0 L340 40 V250 L400 300 Z" fill="#121010"/>' +
        '<path d="M0 300 L60 250 H340 L400 300 Z" fill="#100E0D"/>' +
        '<path d="M60 250 L0 300 M340 250 L400 300 M110 250 L80 300 M290 250 L320 300 M200 250 V300" stroke="#1F1B18" stroke-width="1"/>' +
        // Свет потолочной лампы
        '<path d="M190 40 H210 L250 250 H150 Z" fill="url(#nt-cone)" opacity="0.28"/>' +
        '<rect x="186" y="40" width="28" height="5" fill="#E6DCCB" opacity="0.7"/>' +
        // Дверь: рама, полотно, филёнки, освещённая кромка
        '<rect x="146" y="78" width="108" height="172" fill="#0C0A09"/>' +
        '<rect x="154" y="86" width="92" height="164" fill="#2E2824"/>' +
        '<rect x="154" y="86" width="5" height="164" fill="#4A4038"/>' +
        '<rect x="166" y="98" width="68" height="62" fill="#26211D"/><rect x="166" y="172" width="68" height="64" fill="#26211D"/>' +
        '<path d="M166 98 H234 V100 H168 V160 H166 Z M166 172 H234 V174 H168 V236 H166 Z" fill="#3E362F"/>' +
        '<rect x="186" y="116" width="28" height="10" fill="#B8AD9B"/><text x="200" y="124" text-anchor="middle" font-size="7" font-weight="700" fill="#0C0A09" style="font-family:var(--mono)">2352</text>' +
        '<circle cx="232" cy="168" r="5" fill="#B8AD9B"/><rect x="230" y="176" width="4" height="9" rx="1" fill="#0C0A09"/>' +
        // Свет из-под двери
        '<rect x="154" y="248" width="92" height="2" fill="#F1E6D0"/><path d="M150 250 H250 L270 268 H130 Z" fill="#F1E6D0" opacity="0.12"/>' +
        // Камера на стене, кабель перерезан
        '<path d="M86 86 V72 H96" stroke="#0C0A09" stroke-width="4" fill="none"/>' +
        '<path d="M92 60 L132 70 L128 88 L88 78 Z" fill="#3A332D"/><path d="M92 60 L132 70 L131 74 L91 64 Z" fill="#4E453D"/>' +
        '<circle cx="128" cy="80" r="5" fill="#0C0A09"/><circle cx="128" cy="80" r="2" fill="#2A3A44"/>' +
        '<path d="M96 80 C96 100 104 108 100 122" stroke="#0C0A09" stroke-width="2.5" fill="none"/>' +
        '<path d="M98 132 C94 146 100 160 96 176" stroke="#0C0A09" stroke-width="2.5" fill="none"/>' +
        '<path class="f" d="M97 124 l-5 -4 M100 125 l5 -3 M98 126 l0 5" stroke="#D90019" stroke-width="1.4"/>' +
        // Лента ограждения
        '<g class="f"><path d="M40 214 L366 128 L370 144 L44 230 Z" fill="#D90019"/>' +
        L('<text x="206" y="182" text-anchor="middle" font-size="11" font-weight="700" letter-spacing="3" fill="#0C0A09" transform="rotate(-14.8 206 182)" style="font-family:var(--mono)">НЕ ВХОДИТЬ · НЕ ВХОДИТЬ · НЕ ВХОДИТЬ</text>') +
        '<path d="M52 140 L360 226 L356 240 L48 154 Z" fill="#B80C14" opacity="0.92"/>' +
        L('<text x="204" y="194" text-anchor="middle" font-size="9" font-weight="700" letter-spacing="3" fill="#0C0A09" transform="rotate(15.6 204 194)" style="font-family:var(--mono)">ПОЛИЦИЯ · ПОЛИЦИЯ · ПОЛИЦИЯ</text></g>') +
        finish(400, 300));
    },

    // Следы в коде: тёмная комната, монитор светится, одна строка — красная
    accent() {
      const r = rng(17);
      let code = "";
      const widths = [70, 110, 92, 58, 124, 86, 100, 66];
      widths.forEach((w, i) => {
        const y = 92 + i * 12;
        const indent = [0, 12, 12, 24, 12, 0, 12, 24][i];
        const red = i === 4;
        code += '<rect x="' + (156 + indent) + '" y="' + y + '" width="' + (red ? 96 : w * (0.7 + r() * 0.2)).toFixed(0) + '" height="5" rx="1" fill="' + (red ? "#D90019" : i % 3 === 0 ? "#8FB0BE" : "#5E7A86") + '" opacity="' + (red ? 1 : 0.8) + '"/>';
      });
      let prints = "";
      [[34, 280, "{"], [66, 272, "}"], [92, 260, "{"], [120, 252, "}"], [142, 240, "{"]].forEach((p, i) => {
        prints += '<text class="f print" style="--n:' + i + '" x="' + p[0] + '" y="' + p[1] + '" font-size="20" fill="#6E665C" transform="rotate(' + (i % 2 ? 12 : -14) + " " + p[0] + " " + p[1] + ')">' + p[2] + "</text>";
      });
      return svg("0 0 400 300",
        '<rect width="400" height="300" fill="#0F0D0C"/>' +
        '<circle cx="216" cy="130" r="170" fill="url(#nt-screenglow)"/>' +
        '<rect y="214" width="400" height="86" fill="#0A0908"/>' +
        // Стол
        '<path d="M70 214 H360 L380 228 H50 Z" fill="#2A2521"/><path d="M50 228 H380 V234 H50 Z" fill="#171412"/>' +
        // Монитор
        '<rect x="132" y="68" width="172" height="124" rx="6" fill="#0C0A09"/>' +
        '<rect x="142" y="78" width="152" height="104" fill="url(#nt-screen)"/>' +
        '<rect x="142" y="78" width="152" height="10" fill="#0C0A09" opacity="0.5"/><circle cx="148" cy="83" r="1.6" fill="#D90019"/><circle cx="154" cy="83" r="1.6" fill="#5E7A86"/>' +
        code +
        '<text class="f code-in" x="258" y="144" style="font-family:var(--mono);fill:#D90019;font-size:8px">← x = x + 1</text>' +
        '<path d="M142 78 H294 V110 Z" fill="#FFFFFF" opacity="0.04"/>' +
        '<path d="M206 192 H230 L236 214 H200 Z" fill="#171412"/>' +
        // Клавиатура, кружка, лупа
        '<path d="M150 218 H270 L280 226 H140 Z" fill="#171412"/><path d="M156 220 H266 M152 223 H272" stroke="#3A332D" stroke-width="1" stroke-dasharray="3 2"/>' +
        '<path d="M300 196 H322 V216 C322 220 300 220 300 216 Z" fill="#26211D"/><path d="M322 202 C330 202 330 212 322 212" stroke="#26211D" stroke-width="3" fill="none"/>' +
        '<path d="M304 192 C302 186 308 182 306 176 M314 192 C312 186 318 182 316 176" stroke="#E6DCCB" stroke-opacity="0.18" stroke-width="1.4" fill="none"/>' +
        '<circle cx="96" cy="208" r="14" fill="#0C0A09"/><circle cx="96" cy="208" r="10" fill="#33404A"/><path d="M90 202 A8 8 0 0 1 100 200" stroke="#E6DCCB" stroke-opacity="0.6" stroke-width="1.6" fill="none"/>' +
        '<path d="M106 218 L124 226" stroke="#0C0A09" stroke-width="5" stroke-linecap="round"/>' +
        prints +
        finish(400, 300));
    },

    // Дрон-криминалист над картой квартала: прожектор и путь к улике
    task() {
      let grid = "";
      for (let i = 0; i <= 6; i++) grid += "M" + (40 + i * 53.3).toFixed(1) + " 300 L" + (150 + i * 16.7).toFixed(1) + " 170 ";
      [170, 186, 208, 238, 276].forEach((y) => { grid += "M" + (40 + (300 - y) * 0.85).toFixed(1) + " " + y + " H" + (360 - (300 - y) * 0.85).toFixed(1) + " "; });
      return svg("0 0 400 300",
        '<rect width="400" height="300" fill="url(#nt-sky)"/>' +
        '<path d="M0 170 H400 V300 H0 Z" fill="#141312"/>' +
        '<path d="M0 170 V150 H30 V138 H56 V170 Z M330 170 V146 H352 V132 H372 V170 Z M372 170 V156 H400 V170 Z" fill="#191A1C"/>' +
        '<path d="' + grid + '" stroke="#3A332D" stroke-width="1" fill="none"/>' +
        // Кварталы
        '<path d="M108 238 L126 208 H176 L170 238 Z M230 238 L224 208 H274 L292 238 Z M150 208 L160 186 H190 L186 208 Z" fill="#1F1B18"/>' +
        // Путь и цель
        '<path class="f trail ac" pathLength="1" d="M120 290 L160 250 L230 250 L262 222" stroke="#D90019" stroke-width="2" stroke-dasharray="0.03 0.025" fill="none"/>' +
        '<ellipse cx="262" cy="222" rx="14" ry="5" fill="none" stroke="#D90019" stroke-width="1.6"/><ellipse cx="262" cy="222" rx="24" ry="8.5" fill="none" stroke="#D90019" stroke-opacity="0.35" stroke-width="1.2"/>' +
        // Прожектор дрона
        '<path d="M196 104 L224 104 L290 236 L234 236 Z" fill="url(#nt-cone)" opacity="0.4"/>' +
        // Дрон
        '<g class="hover">' +
        '<path d="M160 86 L260 86 M174 76 L246 98 M246 76 L174 98" stroke="#0C0A09" stroke-width="5" stroke-linecap="round"/>' +
        '<path d="M174 76 L246 98" stroke="#4E453D" stroke-width="1.2"/>' +
        [[160, 82], [260, 82], [174, 72], [246, 72]].map((p) =>
          '<rect x="' + (p[0] - 4) + '" y="' + p[1] + '" width="8" height="8" rx="2" fill="#0C0A09"/>' +
          '<ellipse cx="' + p[0] + '" cy="' + p[1] + '" rx="22" ry="3.5" fill="#E6DCCB" opacity="0.13"/>' +
          '<ellipse cx="' + p[0] + '" cy="' + p[1] + '" rx="22" ry="3.5" fill="none" stroke="#E6DCCB" stroke-opacity="0.35" stroke-width="0.8"/>').join("") +
        '<path d="M190 78 H230 C236 78 238 86 236 92 L230 100 H190 L184 92 C182 86 184 78 190 78 Z" fill="#2A2521"/>' +
        '<path d="M190 78 H230 C236 78 238 82 237 86 H183 C182 82 184 78 190 78 Z" fill="#4E453D"/>' +
        '<circle cx="210" cy="104" r="6" fill="#0C0A09"/><circle cx="210" cy="104" r="2.6" fill="#33404A"/><circle cx="209" cy="103" r="0.9" fill="#E6DCCB"/>' +
        '<circle class="f fill-ac" cx="226" cy="90" r="2.2" fill="#D90019"/><circle cx="226" cy="90" r="6" fill="url(#nt-redglow)"/>' +
        "</g>" +
        finish(400, 300));
    }
  };

  // ───────── Подозреваемые: силуэт с контровым светом на фоне ростовой линейки ─────────

  // Силуэты (100×120): голова, волосы, плечи — одним контуром
  const BUSTS = {
    // Вера Сомова: высокий пучок, жакет с лацканами, брошь
    vars: {
      // Пучок — отдельный круг на затылке, причёска гладко зачёсана назад
      shape: "M6 120 C8 102 20 94 36 91 C40 90 42 86 42 80 C36 75 33 65 33 54 C33 40 40 31 50 31 C60 31 67 40 67 54 C67 65 64 75 58 80 C58 86 60 90 64 91 C80 94 92 102 94 120 Z M53 25 a9.5 9 0 1 0 19 0 a9.5 9 0 1 0 -19 0 Z",
      face: "M38 50 C36 59 38 69 45 76 C42 67 41 59 43 50 Z",
      extra: '<path d="M35 46 C40 36 50 33 62 36" stroke="#4E453D" stroke-width="1.2" fill="none"/><path d="M38 52 C42 42 52 38 64 42" stroke="#3A332D" stroke-width="1" fill="none"/>' +
        '<path d="M36 91 L50 112 L64 91" stroke="#4E453D" stroke-width="1.4" fill="none"/><path d="M42 94 L50 108" stroke="#3A332D" stroke-width="1"/>' +
        '<g fill="#D8CFBF"><circle cx="43" cy="86" r="1.5"/><circle cx="46.5" cy="88.6" r="1.5"/><circle cx="50" cy="89.4" r="1.5"/><circle cx="53.5" cy="88.6" r="1.5"/><circle cx="57" cy="86" r="1.5"/></g>' +
        '<circle cx="34" cy="60" r="1.6" fill="#D8CFBF"/><rect x="70" y="100" width="6" height="6" transform="rotate(45 73 103)" fill="#D90019"/>'
    },
    // Глеб Ржевский: кепка, борода, поднятый воротник пальто, шарф
    loops: {
      shape: "M4 120 C6 104 16 96 30 92 L34 74 C33 70 33 62 33 56 C31 54 31 48 32 44 C27 44 26 40 30 38 C33 28 42 22 52 22 C64 22 72 28 74 38 L84 42 C84 45 80 46 70 46 C69 52 69 58 67 64 C67 72 63 80 58 84 L64 74 L70 92 C84 96 94 104 96 120 Z",
      face: "M38 50 C36 60 38 70 44 78 C41 68 41 58 43 50 Z",
      // Борода — штриховка по контуру челюсти
      extra: '<path d="M34 64 C36 80 44 88 52 88 C60 88 65 80 67 66 C62 74 56 77 50 77 C44 77 38 72 34 64 Z" fill="url(#nt-hatch)"/>' +
        '<path d="M34 64 C36 80 44 88 52 88" stroke="#4E453D" stroke-width="1.2" fill="none"/>' +
        '<path d="M30 38 C40 34 62 33 74 38" stroke="#4E453D" stroke-width="1.2" fill="none"/>' +
        '<path d="M38 92 C46 96 56 96 64 92 L62 100 C54 103 46 103 40 100 Z" fill="#D90019" opacity="0.85"/><path d="M44 100 V112 M50 101 V114" stroke="#A00C12" stroke-width="3"/>' +
        '<path d="M30 92 L36 74 M70 92 L64 74" stroke="#4E453D" stroke-width="1.2"/>'
    },
    // Лиза Гром: каре с чёлкой, круглые очки, водолазка
    cond: {
      shape: "M8 120 C10 103 22 96 36 93 C40 92 42 89 42 84 L42 78 C38 75 36 72 35 68 C30 68 28 62 29 54 C28 40 36 28 50 28 C64 28 72 40 71 54 C72 62 70 68 65 68 C64 72 62 75 58 78 L58 84 C58 89 60 92 64 93 C78 96 90 103 92 120 Z",
      face: "M37 50 C35 60 38 70 45 76 C41 66 41 58 43 50 Z",
      extra: '<path d="M33 46 C38 41 46 40 52 41 C58 40 64 42 68 46" stroke="#4E453D" stroke-width="1.2" fill="none"/>' +
        '<circle cx="43" cy="55" r="6" fill="none" stroke="#D8CFBF" stroke-width="1.4"/><circle cx="58" cy="55" r="6" fill="none" stroke="#D8CFBF" stroke-width="1.4"/><path d="M49 55 H52 M37 54 L33 52" stroke="#D8CFBF" stroke-width="1.3"/>' +
        '<path d="M39 52 A5 5 0 0 1 43 49.5" stroke="#FFFFFF" stroke-width="1.2" fill="none" opacity="0.8"/>' +
        '<path d="M42 80 H58 M42 84 H58 M42 88 H58" stroke="#3A332D" stroke-width="1"/>' +
        '<rect x="64" y="40" width="7" height="3" rx="1" transform="rotate(-25 67 41)" fill="#D90019"/>'
    },
    // Лев Дорн: лысина с венчиком волос, пенсне-кругляши, усы, галстук-бабочка, кардиган
    arrays: {
      shape: "M6 120 C8 104 18 96 34 92 C39 91 42 88 42 83 L42 79 C36 75 33 66 33 58 C30 58 28 52 30 48 C31 44 33 44 34 45 C34 34 41 27 50 27 C59 27 66 34 66 45 C67 44 69 44 70 48 C72 52 70 58 67 58 C67 66 64 75 58 79 L58 83 C58 88 61 91 66 92 C82 96 92 104 94 120 Z",
      face: "M38 50 C36 60 39 70 46 77 C42 67 41 58 43 50 Z",
      extra: '<path d="M37 34 C42 28 58 28 63 34" stroke="#D8CFBF" stroke-opacity="0.55" stroke-width="1.6" fill="none"/>' +
        '<circle cx="43" cy="56" r="5" fill="none" stroke="#D8CFBF" stroke-width="1.3"/><circle cx="57" cy="56" r="5" fill="none" stroke="#D8CFBF" stroke-width="1.3"/><path d="M48 56 H52" stroke="#D8CFBF" stroke-width="1.2"/>' +
        '<path d="M42 68 C46 65 50 66 50 68 C50 66 54 65 58 68 C54 70 46 70 42 68 Z" fill="#4E453D"/>' +
        '<path d="M43 90 L50 94 L43 98 Z M57 90 L50 94 L57 98 Z" fill="#D90019"/><circle cx="50" cy="94" r="1.6" fill="#A00C12"/>' +
        '<path d="M34 92 L46 120 M66 92 L54 120" stroke="#3A332D" stroke-width="1.4"/><g fill="#4E453D"><circle cx="45" cy="106" r="1.2"/><circle cx="47" cy="113" r="1.2"/></g>'
    },
    // Мира Кравец: хвост, очки-гогглы на лбу, рабочая куртка на молнии
    funcs: {
      shape: "M6 120 C8 104 20 96 36 92 C40 91 42 88 42 83 L42 79 C36 75 33 66 33 56 C33 40 40 30 50 30 C58 30 64 34 67 40 C74 40 80 46 82 56 C84 66 80 78 76 84 C76 76 74 66 69 60 C68 68 65 76 58 79 L58 83 C58 88 60 91 64 92 C80 96 92 104 94 120 Z",
      face: "M37 52 C35 61 38 70 45 77 C41 67 41 59 43 52 Z",
      extra: '<path d="M33 44 C40 40 60 40 68 44" stroke="#0C0A09" stroke-width="4"/>' +
        '<ellipse cx="42" cy="41" rx="6" ry="4.5" fill="#2A2521" stroke="#D8CFBF" stroke-width="1.3"/><ellipse cx="58" cy="41" rx="6" ry="4.5" fill="#A00C12" stroke="#D8CFBF" stroke-width="1.3"/>' +
        '<path d="M55 39 A3 3 0 0 1 59 38" stroke="#D90019" stroke-width="1.4" fill="none"/>' +
        '<path d="M36 92 L44 102 L50 96 L56 102 L64 92" stroke="#4E453D" stroke-width="1.3" fill="none"/><path d="M50 96 V120" stroke="#B8AD9B" stroke-width="1.2" stroke-dasharray="2 1.5"/>' +
        '<rect x="66" y="104" width="12" height="7" fill="#3A332D"/><path d="M68 107.5 H76" stroke="#D90019" stroke-width="1"/>'
    }
  };

  function portrait(topic, cls) {
    const b = BUSTS[topic];
    if (!b) return "";
    let ruler = "";
    for (let i = 0; i < 6; i++) {
      const y = 14 + i * 18;
      ruler += '<path d="M0 ' + y + ' H100" stroke="#E6DCCB" stroke-opacity="' + (i % 2 ? 0.08 : 0.16) + '" stroke-width="1"/>' +
        '<text x="4" y="' + (y - 3) + '" font-size="5.5" fill="#E6DCCB" fill-opacity="0.32" style="font-family:var(--mono)">' + (190 - i * 10) + "</text>";
    }
    return svg("0 0 100 120",
      '<rect width="100" height="120" fill="#1A1715"/>' + ruler +
      '<rect width="100" height="120" fill="url(#nt-dots)" opacity="0.5"/>' +
      // Контровой свет: светлая копия силуэта, сдвинутая влево, под тёмным силуэтом
      '<path d="' + b.shape + '" fill="#CDBFA9" transform="translate(-1.8 -0.6)"/>' +
      '<path d="' + b.shape + '" fill="#0E0C0B"/>' +
      '<path d="' + b.face + '" fill="#2E2925" opacity="0.75"/>' +
      b.extra +
      finish(100, 120),
      "portrait " + (cls || ""));
  }

  // ───────── Места (160×120) ─────────

  const PLACES = {
    // Банк «Ячейка»: портик с колоннами, тёплый свет в дверях, эмблема
    vars: '<rect width="160" height="120" fill="url(#nt-sky)"/>' +
      '<path d="M18 46 L80 18 L142 46 Z" fill="#2E2A27"/><path d="M80 18 L142 46 H80 Z" fill="#1F1C1A"/>' +
      '<rect x="18" y="46" width="124" height="6" fill="#3A332D"/>' +
      [30, 54, 98, 122].map((x) => '<rect x="' + x + '" y="52" width="10" height="44" fill="#2A2622"/><rect x="' + x + '" y="52" width="4" height="44" fill="#4A4239"/>').join("") +
      '<rect x="66" y="58" width="28" height="38" fill="#0C0A09"/><rect x="69" y="61" width="22" height="35" fill="#D9C79F" opacity="0.55"/>' +
      '<path d="M69 96 L58 120 H102 L91 96 Z" fill="#F1E6D0" opacity="0.08"/>' +
      '<path d="M10 96 H150 V102 H10 Z M4 102 H156 V108 H4 Z M0 108 H160 V120 H0 Z" fill="#26221F"/><path d="M10 96 H150 M4 102 H156 M0 108 H160" stroke="#4A4239" stroke-width="0.8"/>' +
      L('<circle cx="80" cy="36" r="6" fill="#D90019"/><text x="80" y="38.5" text-anchor="middle" font-size="7" font-weight="700" fill="#0C0A09">Я</text>') +
      finish(160, 120),
    // Часовая башня: колокол в арке звонницы, часы ниже
    loops: '<rect width="160" height="120" fill="url(#nt-sky)"/>' +
      '<path d="M44 120 V40 L80 6 L116 40 V120 Z" fill="#1F1C1A"/><path d="M44 120 V40 L80 6 V120 Z" fill="#2E2A27"/>' +
      '<path d="M58 72 V48 C58 38 102 38 102 48 V72 Z" fill="#0C0A09"/>' +
      '<path d="M80 44 V48 M68 66 C68 54 72 48 80 48 C88 48 92 54 92 66 L95 69 H65 Z" fill="#4A4239"/><path d="M68 66 C68 54 72 48 80 48 V69 H65 Z" fill="#8C7E6A"/>' +
      '<circle cx="80" cy="72" r="3" fill="#D90019"/>' +
      '<rect x="54" y="72" width="52" height="4" fill="#3A332D"/>' +
      '<circle cx="80" cy="96" r="13" fill="#0C0A09"/><circle cx="80" cy="96" r="10.5" fill="#E6DCCB"/><path d="M80 96 L80 88 M80 96 L86 98" stroke="#0C0A09" stroke-width="1.6" stroke-linecap="round"/>' +
      finish(160, 120),
    // Метро «Нейрон»: вход вниз, светящаяся буква «М», турникеты в свете
    cond: '<rect width="160" height="120" fill="url(#nt-sky)"/>' +
      '<rect y="70" width="160" height="50" fill="#141210"/>' +
      '<path d="M40 70 H120 L104 120 H56 Z" fill="#0C0A09"/>' +
      [76, 84, 93, 103, 114].map((y, i) => '<path d="M' + (42 + i * 3.2) + " " + y + " H" + (118 - i * 3.2) + '" stroke="#3A332D" stroke-width="1.2"/>').join("") +
      '<path d="M56 120 L64 90 H96 L104 120 Z" fill="#F1E6D0" opacity="0.07"/>' +
      '<path d="M40 70 L56 120 M120 70 L104 120" stroke="#4A4239" stroke-width="2"/><path d="M34 70 V50 M126 70 V50" stroke="#2E2A27" stroke-width="3"/>' +
      '<rect x="62" y="16" width="36" height="30" rx="3" fill="#0C0A09"/><circle cx="80" cy="31" r="22" fill="url(#nt-redglow)" opacity="0.55"/>' +
      '<path d="M68 40 V22 L80 34 L92 22 V40" stroke="#D90019" stroke-width="3.4" fill="none" stroke-linejoin="round"/>' +
      '<path d="M80 46 V70" stroke="#2E2A27" stroke-width="3"/>' +
      finish(160, 120),
    // Архив вещдоков: стеллажи в перспективе, коробки, одна с красной биркой
    arrays: '<rect width="160" height="120" fill="#141210"/>' +
      '<path d="M0 0 H160 V18 H0 Z" fill="#0C0A09"/><path d="M76 18 H84 L104 120 H56 Z" fill="url(#nt-cone)" opacity="0.22"/><rect x="74" y="16" width="12" height="4" fill="#E6DCCB" opacity="0.7"/>' +
      [[8, 30, 58], [102, 30, 58]].map((s) => {
        let o = '<rect x="' + s[0] + '" y="' + s[1] + '" width="' + s[2] + '" height="80" fill="#1F1B18"/>';
        [44, 70, 96].forEach((y) => { o += '<rect x="' + s[0] + '" y="' + y + '" width="' + s[2] + '" height="3" fill="#3A332D"/>'; });
        return o;
      }).join("") +
      '<g fill="#5A4E40"><rect x="12" y="32" width="16" height="12"/><rect x="30" y="35" width="13" height="9"/><rect x="46" y="33" width="16" height="11"/><rect x="12" y="60" width="20" height="10"/><rect x="38" y="58" width="14" height="12"/><rect x="16" y="85" width="18" height="11"/><rect x="40" y="84" width="20" height="12"/>' +
      '<rect x="106" y="33" width="18" height="11"/><rect x="128" y="34" width="12" height="10"/><rect x="106" y="58" width="15" height="12"/><rect x="124" y="60" width="20" height="10"/><rect x="110" y="84" width="16" height="12"/><rect x="132" y="86" width="14" height="10"/></g>' +
      '<g fill="#7A6A55"><rect x="12" y="32" width="16" height="3"/><rect x="46" y="33" width="16" height="3"/><rect x="38" y="58" width="14" height="3"/><rect x="106" y="58" width="15" height="3"/><rect x="40" y="84" width="20" height="3"/></g>' +
      '<rect x="124" y="60" width="20" height="10" fill="#6E5F4C"/><rect x="130" y="62" width="8" height="5" fill="#D90019"/>' +
      '<path d="M70 110 L74 40 M90 110 L86 40 M71 96 H89 M72 80 H88 M73 64 H87 M74 50 H86" stroke="#3A332D" stroke-width="2"/>' +
      finish(160, 120),
    // Мастерская роботов: манипулятор над верстаком, искры сварки
    funcs: '<rect width="160" height="120" fill="#141210"/>' +
      '<circle cx="98" cy="70" r="40" fill="url(#nt-glow)" opacity="0.45"/>' +
      '<path d="M0 92 H160 V98 H0 Z" fill="#3A332D"/><path d="M0 98 H160 V120 H0 Z" fill="#1F1B18"/><path d="M12 98 V120 M148 98 V120" stroke="#0C0A09" stroke-width="5"/>' +
      '<path d="M22 92 V86 H48 V92 Z" fill="#2A2521"/><circle cx="30" cy="83" r="3" fill="#4E453D"/>' +
      '<rect x="28" y="20" width="18" height="10" fill="#0C0A09"/><path d="M37 30 L56 58 L92 48" stroke="#0C0A09" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>' +
      '<path d="M37 30 L56 58 L92 48" stroke="#4E453D" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none" transform="translate(-1.5 -2)"/>' +
      '<circle cx="56" cy="58" r="6" fill="#2A2521"/><circle cx="56" cy="58" r="2" fill="#B8AD9B"/>' +
      '<path d="M92 48 L102 62 M92 48 L106 54" stroke="#0C0A09" stroke-width="4" stroke-linecap="round"/>' +
      '<g stroke="#D90019" stroke-width="1.3" stroke-linecap="round"><path d="M104 64 L112 58 M105 66 L114 68 M103 67 L106 76 M102 65 L96 72"/></g>' +
      '<circle cx="104" cy="64" r="2.4" fill="#F1E6D0"/>' +
      '<rect x="92" y="70" width="34" height="22" rx="4" fill="#2A2521"/><rect x="92" y="70" width="34" height="5" rx="2" fill="#4E453D"/>' +
      '<circle cx="102" cy="82" r="3" fill="#8FB0BE"/><circle cx="116" cy="82" r="3" fill="#2A3A44"/>' +
      finish(160, 120)
  };

  function place(topic) {
    return PLACES[topic] ? svg("0 0 160 120", PLACES[topic], "place") : "";
  }

  function scene(kind) {
    return SCENES[kind] ? SCENES[kind]() : "";
  }

  // ───────── Значки 24×24 (вместо эмодзи): берут цвет текста ─────────

  const ICONS = {
    vars: '<path d="M3 9 L12 4 L21 9 Z M3 9 H21 M5 9 V18 M9.5 9 V18 M14.5 9 V18 M19 9 V18 M2 20 H22"/>',
    loops: '<path d="M12 3 V5 M7 15 C7 9 8.5 5.5 12 5.5 C15.5 5.5 17 9 17 15 L19 17.5 H5 Z M10.5 20 A1.6 1.6 0 0 0 13.5 20"/>',
    cond: '<path d="M5 19 V6 L12 14 L19 6 V19"/>',
    arrays: '<path d="M3 4 H21 V8 H3 Z M4.5 8 V20 H19.5 V8 M9.5 12 H14.5"/>',
    funcs: '<path d="M14.5 5.5 A4.5 4.5 0 0 0 9.2 11.3 L4 16.5 A2.1 2.1 0 0 0 7 19.5 L12.2 14.3 A4.5 4.5 0 0 0 18.5 9 L15.6 11.9 L12.6 11.4 L12.1 8.4 Z"/>',
    hint: '<path d="M9 17 H15 M9.8 20 H14.2 M12 3 A6 6 0 0 0 8.5 14 V17 H15.5 V14 A6 6 0 0 0 12 3 Z"/>',
    lock: '<path d="M6 11 H18 V20 H6 Z M8.5 11 V8 A3.5 3.5 0 0 1 15.5 8 V11 M12 14.5 V16.5"/>',
    // Клетки поля дрона
    clue: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15 L20.5 20.5"/>',
    terminal: '<path d="M4 4 H20 V16 H4 Z M8 20 H16 M12 16 V20 M7 8 L9.5 10 L7 12 M11.5 12 H15"/>',
    vault: '<path d="M4 4 H20 V20 H4 Z"/><circle cx="12" cy="12" r="4.2"/><path d="M12 7.8 V9.6 M12 14.4 V16.2 M7.8 12 H9.6 M14.4 12 H16.2 M4 8 H2.5 M4 16 H2.5"/>',
    open: '<path d="M4 4 H13 V20 H4 Z M13 4 L20 6.5 V17.5 L13 20"/><circle cx="16.5" cy="12" r="1"/>',
    box: '<path d="M3.5 8 L12 4 L20.5 8 V17 L12 21 L3.5 17 Z M3.5 8 L12 12 L20.5 8 M12 12 V21 M7.8 6 L16.2 10"/>',
    robot: '<path d="M6 8 H18 V17 H6 Z M12 8 V5 M10 21 H14 M9 17 V21 M15 17 V21"/><circle cx="12" cy="4" r="1"/><circle cx="9.5" cy="12" r="1.3"/><circle cx="14.5" cy="12" r="1.3"/>'
  };

  function icon(name, cls) {
    const body = ICONS[name];
    if (!body) return "";
    return '<svg class="icon ' + (cls || "") + '" viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + body + "</svg>";
  }

  return { scene, portrait, place, icon, ensureDefs, DEFS };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { Art };
}
