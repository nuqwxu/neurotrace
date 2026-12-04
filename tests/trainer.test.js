// Запуск: node tests/trainer.test.js
const assert = require("assert");
const { QUESTIONS } = require("../js/data.js");
const { createTrainer } = require("../js/trainer.js");
const { TEST_CASES } = require("./cases.js");

let failed = 0;
for (const tc of TEST_CASES) {
  try {
    tc.run(assert, createTrainer, QUESTIONS);
    console.log("✓ " + tc.name);
  } catch (err) {
    failed += 1;
    console.log("✗ " + tc.name);
    console.log("    " + err.message.split("\n").join("\n    "));
  }
}

console.log("\nПройдено: " + (TEST_CASES.length - failed) + " из " + TEST_CASES.length);
process.exitCode = failed > 0 ? 1 : 0;
