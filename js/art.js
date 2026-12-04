/*
 * NEUROTRACE — иллюстрации к сюжету: линейная графика SVG в стиле «мел и красная нить».
 * Все рисунки оригинальные и строятся из строк, без внешних файлов.
 *
 *   Art.scene(kind)     сцена вступления: time | line0 | line1 | accent | task
 *   Art.portrait(topic) портрет подозреваемого
 *   Art.place(topic)    рисунок места происшествия
 *
 * Элементы с классом «d» прорисовываются линией (stroke-dashoffset), «f» — проявляются.
 * Классы: ac — красный акцент, dim — приглушённая линия.
 */
const Art = (function () {
  "use strict";

  function svg(viewBox, body, cls) {
    let k = 0;
    body = body.replace(/<(\w+) class="d([^"]*)"/g, (m, tag, rest) =>
      "<" + tag + ' pathLength="1" class="d' + rest + '" style="--k:' + (k++) + '"');
    return '<svg class="art ' + (cls || "") + '" viewBox="' + viewBox + '" aria-hidden="true" focusable="false">' + body + "</svg>";
  }

  // ───────── Сцены вступления ─────────

  const SCENES = {
    // Ночной город и башня «Нейрон», часы показывают 23:52
    time: () => svg("0 0 400 300",
      '<path class="d dim" d="M0 262 H400"/>' +
      '<path class="d dim" d="M14 262 V204 H48 V184 H78 V262"/>' +
      '<path class="d dim" d="M92 262 V220 H128 V262"/>' +
      '<path class="d dim" d="M282 262 V196 H318 V212 H350 V262"/>' +
      '<path class="d dim" d="M360 262 V230 H392 V262"/>' +
      '<path class="d" d="M168 262 V76 L200 44 L232 76 V262"/>' +
      '<path class="d" d="M200 44 V20"/>' +
      '<circle class="d" cx="200" cy="106" r="20"/>' +
      '<path class="d" d="M200 106 L199 93"/>' +
      '<path class="d" d="M200 106 L188 95"/>' +
      '<path class="d dim" d="M200 88 V91 M218 106 H215 M200 124 V121 M182 106 H185"/>' +
      '<path class="d dim" d="M180 150 H190 M210 150 H220 M180 172 H190 M210 172 H220 M180 194 H190 M210 194 H220 M180 216 H190 M210 216 H220"/>' +
      '<rect class="f fill-ac blink" x="205" y="142" width="12" height="14" rx="1"/>' +
      '<circle class="f fill-ac blink" cx="200" cy="17" r="3"/>' +
      '<path class="d" d="M338 44 A20 20 0 1 0 338 84 A15 15 0 1 1 338 44"/>' +
      '<circle class="f star" cx="70" cy="50" r="1.4"/><circle class="f star" cx="120" cy="30" r="1.2"/>' +
      '<circle class="f star" cx="260" cy="36" r="1.4"/><circle class="f star" cx="380" cy="120" r="1.2"/>'),

    // Кабинет: стол, лампа, опрокинутый стул, меловой контур и метка улики
    line0: () => svg("0 0 400 300",
      '<path class="d dim" d="M10 236 H390"/>' +
      '<path class="d" d="M50 170 H230 M62 170 V236 M218 170 V236"/>' +
      '<rect class="d dim" x="150" y="178" width="56" height="22"/>' +
      '<path class="d" d="M190 170 V146 L204 126"/>' +
      '<path class="d" d="M196 124 L218 116 L226 136 Z"/>' +
      '<path class="d dim" d="M222 136 L246 200 M206 140 L208 200"/>' +
      '<path class="d" d="M268 236 L300 196 L332 206 M300 196 L290 168 M282 236 L310 206"/>' +
      '<path class="d chalk" d="M92 262 m-10 0 a10 10 0 1 0 20 0 a10 10 0 1 0 -20 0"/>' +
      '<path class="d chalk" d="M102 262 C130 258 160 256 196 252 L240 244 M196 252 L242 266 M140 258 L150 240 M150 260 L164 280"/>' +
      '<path class="d dim" d="M250 270 l18 -5 l4 12 l-18 5 Z M300 258 l16 3 l-2 12 l-16 -3 Z"/>' +
      '<path class="d ac" d="M340 286 L352 262 L364 286 Z"/>' +
      '<text class="f marker" x="352" y="282" text-anchor="middle">1</text>'),

    // Запертая дверь, камера отключена, лента ограждения
    line1: () => svg("0 0 400 300",
      '<path class="d dim" d="M10 270 H390"/>' +
      '<rect class="d" x="146" y="50" width="118" height="220"/>' +
      '<rect class="d dim" x="162" y="68" width="86" height="80"/>' +
      '<rect class="d dim" x="162" y="166" width="86" height="88"/>' +
      '<circle class="d" cx="244" cy="160" r="6"/>' +
      '<path class="d ac" d="M240 176 m-3 0 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0 M240 179 V186"/>' +
      '<path class="d" d="M36 64 L92 52 L98 74 L42 86 Z M60 82 L60 104 L40 104"/>' +
      '<path class="d ac" d="M104 40 L124 60 M124 40 L104 60"/>' +
      '<path class="d ac" d="M30 236 L370 150 M34 252 L374 166"/>' +
      '<text class="f tape" x="200" y="205" text-anchor="middle" transform="rotate(-14 200 205)">НЕ ВХОДИТЬ · НЕ ВХОДИТЬ</text>'),

    // След из скобок кода ведёт к лупе
    accent: () => svg("0 0 400 300",
      '<path class="f dim trail" pathLength="1" d="M20 270 C80 250 120 230 160 210 S240 170 268 150" stroke-dasharray="0.02 0.03"/>' +
      [[34, 262, "{"], [70, 248, "}"], [104, 232, "{"], [138, 218, "}"], [172, 202, "{"], [206, 186, "}"], [238, 168, "{"]]
        .map((p, i) => '<text class="f print" style="--n:' + i + '" x="' + p[0] + '" y="' + p[1] + '">' + p[2] + "</text>").join("") +
      '<circle class="d" cx="310" cy="118" r="42"/>' +
      '<path class="d" d="M340 148 L384 192"/>' +
      '<text class="f code-in ac-text" x="310" y="124" text-anchor="middle">x = x + 1</text>'),

    // Дрон над полем и путь к улике
    task: () => svg("0 0 400 300",
      '<path class="d dim" d="M40 120 H360 M40 180 H360 M40 240 H360 M40 120 V240 M104 120 V240 M168 120 V240 M232 120 V240 M296 120 V240 M360 120 V240"/>' +
      '<path class="f ac trail" pathLength="1" d="M72 150 H264 V210" stroke-dasharray="0.03 0.025"/>' +
      '<circle class="d" cx="264" cy="210" r="14"/><path class="d" d="M274 220 L284 230"/>' +
      '<g class="hover">' +
      '<path class="d" d="M52 58 L92 98 M92 58 L52 98"/>' +
      '<circle class="d" cx="50" cy="56" r="11"/><circle class="d" cx="94" cy="56" r="11"/>' +
      '<circle class="d" cx="50" cy="100" r="11"/><circle class="d" cx="94" cy="100" r="11"/>' +
      '<circle class="d" cx="72" cy="78" r="14"/>' +
      '<circle class="f fill-ac" cx="72" cy="78" r="5"/>' +
      "</g>")
  };

  // ───────── Портреты подозреваемых ─────────

  const HEAD = '<path class="d" d="M8 118 Q50 78 92 118"/>' +
    '<path class="d" d="M42 84 V74 M58 84 V74"/>' +
    '<ellipse class="d" cx="50" cy="50" rx="18" ry="22"/>';

  const FEATURES = {
    vars: '<circle class="d" cx="50" cy="22" r="8"/>' +                                    // пучок
      '<path class="d ac" d="M36 92 Q50 104 64 92"/>',                                     // бусы
    loops: '<path class="d" d="M30 42 Q50 16 70 42 Z M26 42 H80"/>' +                     // кепка
      '<path class="d" d="M35 58 Q50 84 65 58"/>',                                         // борода
    cond: '<path class="d" d="M31 60 Q26 24 50 26 Q74 24 69 60"/>' +                        // каре
      '<circle class="d ac" cx="43" cy="52" r="5"/><circle class="d ac" cx="57" cy="52" r="5"/><path class="d ac" d="M48 52 H52"/>',
    arrays: '<circle class="d" cx="42" cy="50" r="6"/><circle class="d" cx="58" cy="50" r="6"/>' +
      '<path class="d" d="M48 50 H52 M43 62 Q50 66 57 62"/>',                              // очки, усы
    funcs: '<path class="d" d="M32 36 H68"/><circle class="d ac" cx="42" cy="36" r="6"/><circle class="d ac" cx="58" cy="36" r="6"/>' +
      '<path class="d" d="M68 46 Q84 56 76 78"/>'                                          // очки-гогглы, хвост
  };

  function portrait(topic, cls) {
    return svg("0 0 100 120", HEAD + (FEATURES[topic] || ""), "portrait " + (cls || ""));
  }

  // ───────── Места происшествия ─────────

  const PLACES = {
    vars: '<path class="d" d="M20 46 L80 16 L140 46 Z M20 46 H140"/>' +
      '<path class="d" d="M36 52 V98 M62 52 V98 M98 52 V98 M124 52 V98"/>' +
      '<path class="d dim" d="M14 102 H146 M8 110 H152"/>' +
      '<circle class="d ac" cx="80" cy="34" r="5"/>',
    loops: '<path class="d" d="M58 112 V40 L80 16 L102 40 V112"/>' +
      '<circle class="d" cx="80" cy="54" r="12"/><path class="d" d="M80 54 V46 M80 54 L86 58"/>' +
      '<path class="d ac" d="M70 94 Q80 72 90 94 Z M80 98 V100"/>' +
      '<path class="d dim" d="M20 112 H140"/>',
    cond: '<rect class="d" x="30" y="48" width="30" height="60"/><rect class="d" x="100" y="48" width="30" height="60"/>' +
      '<path class="d ac" d="M60 70 H100"/>' +
      '<path class="d" d="M66 30 V14 L80 26 L94 14 V30"/>' +
      '<path class="d dim" d="M14 108 H146"/>',
    arrays: '<path class="d" d="M20 40 H140 M20 74 H140 M20 108 H140 M24 40 V108 M136 40 V108"/>' +
      '<rect class="d dim" x="32" y="22" width="22" height="18"/><rect class="d dim" x="60" y="26" width="18" height="14"/>' +
      '<rect class="d ac" x="84" y="16" width="26" height="24"/>' +
      '<rect class="d dim" x="34" y="56" width="20" height="18"/><rect class="d dim" x="96" y="52" width="26" height="22"/>' +
      '<rect class="d dim" x="50" y="90" width="24" height="18"/>',
    funcs: '<rect class="d" x="52" y="30" width="56" height="42" rx="6"/>' +
      '<circle class="d ac" cx="68" cy="50" r="5"/><circle class="d" cx="92" cy="50" r="5"/>' +
      '<path class="d" d="M80 30 V18 M76 16 H84 M68 62 H92"/>' +
      '<rect class="d" x="60" y="76" width="40" height="34" rx="4"/>' +
      '<path class="d dim" d="M60 86 L40 100 M100 86 L120 100 M14 112 H146"/>'
  };

  function place(topic) {
    return svg("0 0 160 120", PLACES[topic] || "", "place");
  }

  function scene(kind) {
    return SCENES[kind] ? SCENES[kind]() : "";
  }

  return { scene, portrait, place };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { Art };
}
