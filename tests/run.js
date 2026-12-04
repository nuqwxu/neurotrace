const I18N = require("../js/i18n.js");
global.I18N = I18N;
global.L = (s, v) => I18N.t(s, v);
// Запуск: node tests/run.js
const assert = require("assert");
const bank = require("../js/data.js");
const { createEngine } = require("../js/engine.js");
const { Analyzer } = require("../js/analyzer.js");
const { Story } = require("../js/story.js");
const { PyRun } = require("../js/pyrun.js");
const { Levels } = require("../js/levels.js");
global.PyRun = PyRun; // Viz исполняет код вопроса нашим интерпретатором
const { Viz } = require("../js/viz.js");
const { TEST_CASES } = require("./cases.js");

const env = { bank, createEngine, Analyzer, Story, PyRun, Levels, Viz };
let failed = 0;
for (const tc of TEST_CASES) {
  try {
    tc.run(assert, env);
    console.log("✓ " + tc.name);
  } catch (err) {
    failed += 1;
    console.log("✗ " + tc.name);
    console.log("    " + String(err.message).split("\n").join("\n    "));
  }
}
console.log("\nПройдено: " + (TEST_CASES.length - failed) + " из " + TEST_CASES.length);
process.exitCode = failed > 0 ? 1 : 0;
