/*
 * NEUROTRACE — карта знаний (NEURAL PROFILE) в виде нейросети тем.
 * KnowledgeMap.render(masteryList, links, { highlight: [topicId], compact }) → строка SVG
 */
const KnowledgeMap = (function () {
  "use strict";

  const POS = {
    vars: [78, 145],
    cond: [205, 62],
    loops: [205, 228],
    funcs: [332, 62],
    arrays: [332, 228]
  };
  const COLORS = { unseen: "#5C5F68", weak: "#FF3347", learning: "#7FA3B8", mastered: "#8DB38B" };
  const STATUS_TEXT = { unseen: L("не исследовано"), weak: L("слабое место"), learning: L("в процессе"), mastered: L("освоена") };
  const R = 30;
  const C = 2 * Math.PI * R;

  function esc(v) {
    return String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  function render(list, links, opts) {
    opts = opts || {};
    const highlight = opts.highlight || [];
    const desc = opts.desc || {};
    const short = opts.short || {};
    const by = {};
    list.forEach((t) => { by[t.topic] = t; });

    const edges = links.map((l, i) => {
      const a = POS[l[0]], b = POS[l[1]];
      const active = by[l[0]].status !== "unseen" && by[l[1]].status !== "unseen";
      return '<line class="km-edge' + (active ? " is-active" : "") + '" x1="' + a[0] + '" y1="' + a[1] +
        '" x2="' + b[0] + '" y2="' + b[1] + '" style="animation-delay:' + (i * 0.4) + 's"/>';
    }).join("");

    const nodes = list.map((t) => {
      const p = POS[t.topic];
      const color = COLORS[t.status];
      const dash = (C * t.mastery) / 100;
      const hl = highlight.indexOf(t.topic) !== -1;
      return (
        '<g class="km-node km-' + t.status + (hl ? " is-highlight" : "") + '" transform="translate(' + p[0] + " " + p[1] + ')"' +
        (desc[t.topic] ? ' tabindex="0" data-tip-title="' + esc(t.name) + '" data-tip-status="' + esc(STATUS_TEXT[t.status] + (t.status === "unseen" ? "" : " · " + t.mastery + "%")) + '" data-tip="' + esc(desc[t.topic]) + '"' : "") + ">" +
        '<circle class="km-hit" r="' + (R + 14) + '" fill="transparent"/>' +
        '<circle class="km-glow" r="' + (R + 12) + '" fill="' + color + '"/>' +
        '<circle r="' + R + '" fill="#15171D" stroke="#2B2F38" stroke-width="6"/>' +
        '<circle class="km-ring" r="' + R + '" fill="none" stroke="' + color + '" stroke-width="6" stroke-linecap="round"' +
        ' stroke-dasharray="' + dash.toFixed(1) + " " + C.toFixed(1) + '" transform="rotate(-90)"/>' +
        (t.status === "unseen" ? '<text class="km-code" y="4" text-anchor="middle">' + esc(short[t.topic] || "?") + "</text>" : '<text class="km-pct" y="5" text-anchor="middle">' + t.mastery + "%</text>") +
        '<text class="km-label" y="' + (R + 20) + '" text-anchor="middle">' + esc(t.name) + "</text>" +
        '<text class="km-status" y="' + (R + 34) + '" text-anchor="middle">' + STATUS_TEXT[t.status] + "</text>" +
        "</g>"
      );
    }).join("");

    const summary = list.map((t) => t.name + ": " + (t.status === "unseen" ? L("не исследовано") : t.mastery + "%, " + STATUS_TEXT[t.status])).join("; ");

    return (
      L('<svg class="km" viewBox="0 0 410 300" role="img" aria-label="Карта знаний. ') + esc(summary) + '">' +
      '<defs><linearGradient id="kmEdge" gradientUnits="userSpaceOnUse" x1="60" y1="0" x2="350" y2="0"><stop offset="0" stop-color="#D90019"/><stop offset="1" stop-color="#7FA3B8"/></linearGradient></defs>' +
      edges + nodes + "</svg>"
    );
  }

  function legend() {
    return '<ul class="km-legend" aria-hidden="true">' +
      ["mastered", "learning", "weak", "unseen"].map((s) =>
        '<li><i style="background:' + COLORS[s] + '"></i>' + STATUS_TEXT[s] + "</li>").join("") +
      "</ul>";
  }

  return { render, legend, COLORS, STATUS_TEXT };
})();
