/*
 * NEUROTRACE — мини-интерпретатор подмножества Python (без DOM, браузер + Node).
 *
 * Поддерживается: числа, строки, True/False/None, списки, переменные,
 * + - * / // % **, сравнения (в т.ч. цепочки и in), and/or/not,
 * if/elif/else, while, for … in …, break/continue/pass, def/return,
 * присваивание в элемент списка, +=, -=, *=, //=, %=,
 * встроенные print, range, len, abs, min, max, int, str, sum,
 * методы списка append, pop, index.
 *
 * Выполнение — генератор: PyRun.run(program, opts) отдаёт события
 *   { type: "line", line }    — начало выполнения строки
 *   { type: "action", name, line } — после «действия» (команды дрона)
 * Так интерфейс может анимировать каждое действие.
 *
 * С opts.trace = true (наглядный показ) у событий есть поле snap — снимок памяти
 * { vars: [[имя, значение]], frames: [{ name, vars }], out: число строк вывода,
 *   reads: [[имя списка, индекс]] — какие ячейки прочитаны с прошлого события },
 * и добавляются события:
 *   { type: "test", line, value }        — результат условия if/elif/while
 *   { type: "iter", line, name, value, i, n } — очередная итерация for
 *   { type: "return", line, value }      — функция вернула значение
 *   { type: "end" }                      — программа завершилась
 *
 * Ошибки — Error с полями pyError = true и line, текст по-русски.
 */
const PyRun = (function () {
  "use strict";

  function PyError(message, line) {
    const e = new Error(message);
    e.pyError = true;
    e.line = line || null;
    return e;
  }

  const KEYWORDS = ["if", "elif", "else", "while", "for", "in", "def", "return", "and", "or", "not",
    "True", "False", "None", "pass", "break", "continue"];
  const OPS3 = ["//=", "**="];
  const OPS2 = ["==", "!=", "<=", ">=", "//", "**", "+=", "-=", "*=", "/=", "%="];
  const OPS1 = "+-*/%<>=()[],:.";

  // ───────── Лексер ─────────

  function tokenize(src) {
    const tokens = [];
    const lines = String(src).replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
    const indents = [0];
    let depth = 0;
    let lastLine = 1;

    for (let ln = 0; ln < lines.length; ln++) {
      const raw = lines[ln];
      const lineNo = ln + 1;
      let i = 0;
      if (depth === 0) {
        const stripped = raw.trim();
        if (stripped === "" || stripped[0] === "#") continue;
        let ind = 0;
        while (raw[ind] === " ") ind++;
        if (ind > indents[indents.length - 1]) {
          indents.push(ind);
          tokens.push({ t: "INDENT", line: lineNo });
        } else {
          while (ind < indents[indents.length - 1]) {
            indents.pop();
            tokens.push({ t: "DEDENT", line: lineNo });
          }
          if (ind !== indents[indents.length - 1]) {
            throw PyError(L("Отступ не совпадает ни с одним внешним уровнем — выровняй строку по блоку выше"), lineNo);
          }
        }
        i = ind;
      }
      lastLine = lineNo;
      while (i < raw.length) {
        const c = raw[i];
        if (c === " ") { i++; continue; }
        if (c === "#") break;
        if (/[0-9]/.test(c)) {
          let j = i;
          while (j < raw.length && /[0-9.]/.test(raw[j])) j++;
          tokens.push({ t: "NUM", v: parseFloat(raw.slice(i, j)), line: lineNo });
          i = j;
          continue;
        }
        if (/[A-Za-z_Ѐ-ӿ]/.test(c)) {
          let j = i;
          while (j < raw.length && /[A-Za-z0-9_Ѐ-ӿ]/.test(raw[j])) j++;
          const w = raw.slice(i, j);
          tokens.push({ t: KEYWORDS.indexOf(w) !== -1 ? "KW" : "NAME", v: w, line: lineNo });
          i = j;
          continue;
        }
        if (c === '"' || c === "'") {
          let j = i + 1;
          let s = "";
          while (j < raw.length && raw[j] !== c) {
            if (raw[j] === "\\" && j + 1 < raw.length) {
              const n = raw[j + 1];
              s += n === "n" ? "\n" : n;
              j += 2;
            } else {
              s += raw[j];
              j++;
            }
          }
          if (j >= raw.length) throw PyError(L("Строка не закрыта кавычкой ") + c, lineNo);
          tokens.push({ t: "STR", v: s, line: lineNo });
          i = j + 1;
          continue;
        }
        const three = raw.substr(i, 3), two = raw.substr(i, 2);
        let op = null;
        if (OPS3.indexOf(three) !== -1) op = three;
        else if (OPS2.indexOf(two) !== -1) op = two;
        else if (OPS1.indexOf(c) !== -1) op = c;
        if (!op) throw PyError(L("Непонятный символ «") + c + "»", lineNo);
        if (op === "(" || op === "[") depth++;
        if (op === ")" || op === "]") depth = Math.max(0, depth - 1);
        tokens.push({ t: "OP", v: op, line: lineNo });
        i += op.length;
      }
      if (depth === 0) tokens.push({ t: "NL", line: lineNo });
    }
    if (depth > 0) throw PyError(L("Скобка открыта, но не закрыта"), lastLine);
    while (indents.length > 1) {
      indents.pop();
      tokens.push({ t: "DEDENT", line: lastLine });
    }
    tokens.push({ t: "EOF", line: lastLine });
    return tokens;
  }

  // ───────── Парсер ─────────

  function parse(tokens) {
    let p = 0;
    const peek = () => tokens[p];
    const next = () => tokens[p++];
    const is = (t, v) => tokens[p].t === t && (v === undefined || tokens[p].v === v);
    const isOp = (v) => is("OP", v);
    const isKw = (v) => is("KW", v);

    function expect(t, v, msg) {
      if (!is(t, v)) throw PyError(msg || L("Ожидалось «") + (v || t) + "»", peek().line);
      return next();
    }

    function expectColon(what) {
      if (isOp("=")) throw PyError(L("Для сравнения нужен «==», а одиночный «=» — это присваивание"), peek().line);
      expect("OP", ":", L("После {w} нужно двоеточие «:»", {w: what}));
    }

    function program() {
      const body = [];
      while (!is("EOF")) {
        if (is("DEDENT")) { next(); continue; }
        body.push(statement());
      }
      return body;
    }

    function block() {
      if (is("NL")) {
        next();
        if (!is("INDENT")) throw PyError(L("После «:» нужен блок с отступом (4 пробела)"), peek().line);
        next();
        const body = [];
        while (!is("DEDENT") && !is("EOF")) body.push(statement());
        if (is("DEDENT")) next();
        return body;
      }
      return [simpleStatement()];
    }

    function statement() {
      const tok = peek();
      if (tok.t === "INDENT") throw PyError(L("Неожиданный отступ — эта строка сдвинута, хотя блок не начинался"), tok.line);
      if (isKw("if")) return ifStmt();
      if (isKw("elif") || isKw("else")) throw PyError("«" + tok.v + L("» без подходящего «if» выше (проверь отступы)"), tok.line);
      if (isKw("while")) {
        next();
        const test = expr();
        expectColon(L("условия while"));
        return { k: "while", test, body: block(), line: tok.line };
      }
      if (isKw("for")) {
        next();
        const name = expect("NAME", undefined, L("После for нужно имя переменной")).v;
        expect("KW", "in", L("Ожидалось «in»: for i in range(…):"));
        const iter = expr();
        expectColon("for … in …");
        return { k: "for", name, iter, body: block(), line: tok.line };
      }
      if (isKw("def")) {
        next();
        const name = expect("NAME", undefined, L("После def нужно имя функции")).v;
        expect("OP", "(", L("После имени функции нужна «(»"));
        const params = [];
        if (!isOp(")")) {
          params.push(expect("NAME", undefined, L("Ожидалось имя параметра")).v);
          while (isOp(",")) {
            next();
            params.push(expect("NAME", undefined, L("Ожидалось имя параметра")).v);
          }
        }
        expect("OP", ")", L("Ожидалась «)»"));
        expectColon(L("объявления функции"));
        return { k: "def", name, params, body: block(), line: tok.line };
      }
      return simpleStatement();
    }

    function ifStmt() {
      const tok = next(); // if или elif
      const test = expr();
      expectColon(L("условия {k}", {k: tok.v}));
      const body = block();
      let orelse = null;
      if (isKw("elif")) orelse = [ifStmt()];
      else if (isKw("else")) {
        next();
        expectColon("else");
        orelse = block();
      }
      return { k: "if", test, body, orelse, line: tok.line };
    }

    function checkTarget(e) {
      if (e.k !== "name" && e.k !== "index") {
        throw PyError(L("Присваивать можно только переменной или элементу списка"), e.line);
      }
    }

    function simpleStatement() {
      const tok = peek();
      let node;
      if (isKw("pass")) { next(); node = { k: "pass", line: tok.line }; }
      else if (isKw("break")) { next(); node = { k: "break", line: tok.line }; }
      else if (isKw("continue")) { next(); node = { k: "continue", line: tok.line }; }
      else if (isKw("return")) {
        next();
        const value = is("NL") || is("EOF") ? null : expr();
        node = { k: "return", value, line: tok.line };
      } else {
        const e = expr();
        if (isOp("=")) {
          next();
          checkTarget(e);
          node = { k: "assign", target: e, value: expr(), line: tok.line };
        } else if (is("OP") && ["+=", "-=", "*=", "/=", "//=", "%=", "**="].indexOf(peek().v) !== -1) {
          const op = next().v.slice(0, -1);
          checkTarget(e);
          node = { k: "aug", op, target: e, value: expr(), line: tok.line };
        } else {
          node = { k: "expr", e, line: tok.line };
        }
      }
      if (is("NL")) next();
      else if (!is("EOF") && !is("DEDENT")) throw PyError(L("Лишнее в конце строки: «") + (peek().v || peek().t) + "»", peek().line);
      return node;
    }

    function expr() { return orExpr(); }

    function orExpr() {
      let l = andExpr();
      while (isKw("or")) { const t = next(); l = { k: "bool", op: "or", l, r: andExpr(), line: t.line }; }
      return l;
    }
    function andExpr() {
      let l = notExpr();
      while (isKw("and")) { const t = next(); l = { k: "bool", op: "and", l, r: notExpr(), line: t.line }; }
      return l;
    }
    function notExpr() {
      if (isKw("not")) { const t = next(); return { k: "not", e: notExpr(), line: t.line }; }
      return comparison();
    }
    function comparison() {
      const first = arith();
      const ops = [], operands = [first];
      for (;;) {
        let op = null;
        if (is("OP") && ["==", "!=", "<", ">", "<=", ">="].indexOf(peek().v) !== -1) op = next().v;
        else if (isKw("in")) { next(); op = "in"; }
        else if (isKw("not") && tokens[p + 1].t === "KW" && tokens[p + 1].v === "in") { next(); next(); op = "not in"; }
        if (!op) break;
        ops.push(op);
        operands.push(arith());
      }
      return ops.length ? { k: "cmp", ops, operands, line: first.line } : first;
    }
    function arith() {
      let l = term();
      while (isOp("+") || isOp("-")) { const t = next(); l = { k: "bin", op: t.v, l, r: term(), line: t.line }; }
      return l;
    }
    function term() {
      let l = unary();
      while (isOp("*") || isOp("/") || isOp("//") || isOp("%")) { const t = next(); l = { k: "bin", op: t.v, l, r: unary(), line: t.line }; }
      return l;
    }
    function unary() {
      if (isOp("-")) { const t = next(); return { k: "neg", e: unary(), line: t.line }; }
      if (isOp("+")) { next(); return unary(); }
      return power();
    }
    function power() {
      const base = primary();
      if (isOp("**")) { const t = next(); return { k: "bin", op: "**", l: base, r: unary(), line: t.line }; }
      return base;
    }
    function primary() {
      let e = atom();
      for (;;) {
        if (isOp("(")) {
          const t = next();
          const args = [];
          if (!isOp(")")) {
            args.push(expr());
            while (isOp(",")) { next(); if (isOp(")")) break; args.push(expr()); }
          }
          expect("OP", ")", L("Не закрыта скобка вызова «)»"));
          e = { k: "call", fn: e, args, line: t.line };
        } else if (isOp("[")) {
          const t = next();
          const index = expr();
          expect("OP", "]", L("Ожидалась «]»"));
          e = { k: "index", obj: e, index, line: t.line };
        } else if (isOp(".")) {
          const t = next();
          const name = expect("NAME", undefined, L("После точки нужно имя метода")).v;
          e = { k: "attr", obj: e, name, line: t.line };
        } else break;
      }
      return e;
    }
    function atom() {
      const t = peek();
      if (t.t === "NUM") { next(); return { k: "num", v: t.v, line: t.line }; }
      if (t.t === "STR") { next(); return { k: "str", v: t.v, line: t.line }; }
      if (t.t === "NAME") { next(); return { k: "name", name: t.v, line: t.line }; }
      if (t.t === "KW" && (t.v === "True" || t.v === "False" || t.v === "None")) {
        next();
        return { k: "const", v: t.v === "None" ? null : t.v === "True", line: t.line };
      }
      if (isOp("(")) {
        next();
        const e = expr();
        expect("OP", ")", L("Ожидалась «)»"));
        return e;
      }
      if (isOp("[")) {
        next();
        const items = [];
        if (!isOp("]")) {
          items.push(expr());
          while (isOp(",")) { next(); if (isOp("]")) break; items.push(expr()); }
        }
        expect("OP", "]", L("Ожидалась «]»"));
        return { k: "list", items, line: t.line };
      }
      if (t.t === "NL" || t.t === "EOF") throw PyError(L("Выражение оборвалось — чего-то не хватает"), t.line);
      if (t.t === "KW") throw PyError(L("Неожиданное слово «") + t.v + "»", t.line);
      if (t.t === "INDENT" || t.t === "DEDENT") throw PyError(L("Проблема с отступом"), t.line);
      throw PyError(L("Неожиданный символ «") + t.v + "»", t.line);
    }

    return program();
  }

  function compile(src) {
    return parse(tokenize(src));
  }

  // ───────── Значения ─────────

  const isNum = (v) => typeof v === "number" || typeof v === "boolean";
  const num = (v) => (typeof v === "boolean" ? (v ? 1 : 0) : v);

  function typeName(v) {
    if (v === null || v === undefined) return "None";
    if (typeof v === "boolean") return L("логическое значение");
    if (typeof v === "number") return L("число");
    if (typeof v === "string") return L("строка");
    if (Array.isArray(v)) return L("список");
    if (v.type === "func" || v.type === "builtin") return L("функция");
    return L("значение");
  }

  function repr(v) {
    if (typeof v === "string") return "'" + v + "'";
    return format(v);
  }

  function format(v) {
    if (v === null || v === undefined) return "None";
    if (v === true) return "True";
    if (v === false) return "False";
    if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e10) / 1e10);
    if (Array.isArray(v)) return "[" + v.map(repr).join(", ") + "]";
    if (typeof v === "string") return v;
    if (v.type === "func") return L("<функция ") + v.def.name + ">";
    if (v.type === "builtin") return L("<команда ") + v.name + ">";
    return String(v);
  }

  function truthy(v) {
    if (v === null || v === undefined || v === false) return false;
    if (typeof v === "number") return v !== 0;
    if (typeof v === "string" || Array.isArray(v)) return v.length > 0;
    return true;
  }

  function deepEq(a, b) {
    if (isNum(a) && isNum(b)) return num(a) === num(b);
    if (Array.isArray(a) && Array.isArray(b)) {
      return a.length === b.length && a.every((x, i) => deepEq(x, b[i]));
    }
    return a === b;
  }

  function binop(op, a, b, line) {
    if (op === "+") {
      if (isNum(a) && isNum(b)) return num(a) + num(b);
      if (typeof a === "string" && typeof b === "string") return a + b;
      if (Array.isArray(a) && Array.isArray(b)) return a.concat(b);
      throw PyError(L("Нельзя сложить: ") + typeName(a) + L(" и ") + typeName(b) +
        (typeof a === "string" || typeof b === "string" ? L(". Число в строку превращает str(…), строку в число — int(…)") : ""), line);
    }
    if (op === "*") {
      if (isNum(a) && isNum(b)) return num(a) * num(b);
      if (typeof a === "string" && isNum(b)) return a.repeat(Math.max(0, num(b)));
      if (Array.isArray(a) && isNum(b)) { let r = []; for (let i = 0; i < num(b); i++) r = r.concat(a); return r; }
      throw PyError(L("Нельзя умножить: ") + typeName(a) + L(" и ") + typeName(b), line);
    }
    if (!isNum(a) || !isNum(b)) {
      throw PyError(L("Операция «{op}» работает только с числами, а здесь {a} и {b}", {op: op, a: typeName(a), b: typeName(b)}), line);
    }
    const x = num(a), y = num(b);
    switch (op) {
      case "-": return x - y;
      case "/": if (y === 0) throw PyError(L("Деление на ноль"), line); return x / y;
      case "//": if (y === 0) throw PyError(L("Деление на ноль"), line); return Math.floor(x / y);
      case "%": if (y === 0) throw PyError(L("Деление на ноль (остаток от деления на 0)"), line); return ((x % y) + y) % y;
      case "**": return Math.pow(x, y);
    }
    throw PyError(L("Неизвестная операция ") + op, line);
  }

  function compare(op, a, b, line) {
    if (op === "==") return deepEq(a, b);
    if (op === "!=") return !deepEq(a, b);
    if (op === "in" || op === "not in") {
      let r;
      if (Array.isArray(b)) r = b.some((x) => deepEq(x, a));
      else if (typeof b === "string" && typeof a === "string") r = b.indexOf(a) !== -1;
      else throw PyError(L("Оператор in работает со списками и строками, а здесь ") + typeName(b), line);
      return op === "in" ? r : !r;
    }
    let x = a, y = b;
    if (isNum(a) && isNum(b)) { x = num(a); y = num(b); }
    else if (!(typeof a === "string" && typeof b === "string")) {
      throw PyError(L("Нельзя сравнить {a} и {b} через «{op}»", {op: op, a: typeName(a), b: typeName(b)}), line);
    }
    switch (op) {
      case "<": return x < y;
      case ">": return x > y;
      case "<=": return x <= y;
      case ">=": return x >= y;
    }
    return false;
  }

  function toIndex(list, i, line) {
    if (!isNum(i) || !Number.isInteger(num(i))) throw PyError(L("Индекс должен быть целым числом, а здесь ") + typeName(i), line);
    let k = num(i);
    if (k < 0) k += list.length;
    if (k < 0 || k >= list.length) {
      throw PyError(L("Индекс {i} вне {w}: допустимы индексы от 0 до {max}", {i: num(i), w: typeof list === "string" ? L("строки") : L("списка"), max: list.length - 1}), line);
    }
    return k;
  }

  function iterable(v, line) {
    if (Array.isArray(v)) return v.slice();
    if (typeof v === "string") return v.split("");
    throw PyError(L("По значению «") + typeName(v) + L("» нельзя пройти циклом for — для повторов используй range(…)"), line);
  }

  // ───────── Встроенные функции ─────────

  function coreBuiltins(out) {
    const intArg = (v, name, line) => {
      if (!isNum(v) || !Number.isInteger(num(v))) throw PyError(name + L("(…) ждёт целое число, а получила ") + typeName(v), line);
      return num(v);
    };
    return {
      print: { fn: (args) => { out(args.map(format).join(" ")); return null; } },
      range: {
        fn: (args, line) => {
          if (args.length < 1 || args.length > 3) throw PyError(L("range ждёт от 1 до 3 чисел"), line);
          let a = 0, b, s = 1;
          if (args.length === 1) b = intArg(args[0], "range", line);
          else { a = intArg(args[0], "range", line); b = intArg(args[1], "range", line); }
          if (args.length === 3) s = intArg(args[2], "range", line);
          if (s === 0) throw PyError(L("Шаг range не может быть 0"), line);
          const r = [];
          for (let i = a; s > 0 ? i < b : i > b; i += s) {
            r.push(i);
            if (r.length > 100000) throw PyError(L("Слишком большой range"), line);
          }
          return r;
        }
      },
      len: {
        fn: (args, line) => {
          const v = args[0];
          if (typeof v === "string" || Array.isArray(v)) return v.length;
          throw PyError(L("len(…) работает со списками и строками, а здесь ") + typeName(v), line);
        }
      },
      abs: { fn: (args, line) => { if (!isNum(args[0])) throw PyError(L("abs ждёт число"), line); return Math.abs(num(args[0])); } },
      min: { fn: (args, line) => pick(args, line, (a, b) => a < b, "min") },
      max: { fn: (args, line) => pick(args, line, (a, b) => a > b, "max") },
      sum: {
        fn: (args, line) => {
          if (!Array.isArray(args[0])) throw PyError(L("sum ждёт список"), line);
          return args[0].reduce((s, x) => { if (!isNum(x)) throw PyError(L("sum: в списке не только числа"), line); return s + num(x); }, 0);
        }
      },
      int: {
        fn: (args, line) => {
          const v = args[0];
          if (isNum(v)) return Math.trunc(num(v));
          if (typeof v === "string" && /^\s*-?\d+\s*$/.test(v)) return parseInt(v, 10);
          throw PyError(L("Не получается превратить в целое число: ") + repr(v), line);
        }
      },
      str: { fn: (args) => format(args[0]) }
    };

    function pick(args, line, better, name) {
      const list = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
      if (!list.length) throw PyError(name + L("(…) от пустого списка"), line);
      let best = list[0];
      list.forEach((x) => {
        if (!isNum(x) || !isNum(best)) throw PyError(name + L(" работает только с числами"), line);
        if (better(num(x), num(best))) best = x;
      });
      return best;
    }
  }

  // ───────── Выполнение ─────────

  const BREAK = { signal: "break" };
  const CONTINUE = { signal: "continue" };
  function Ret(value, line) { this.value = value; this.line = line; }

  function* run(program, opts) {
    opts = opts || {};
    const maxSteps = opts.maxSteps || 100000;
    const stats = opts.stats || { calls: {} };
    stats.calls = stats.calls || {};
    const out = opts.onPrint || (() => {});
    const globals = new Map();
    const core = coreBuiltins(out);
    Object.keys(core).forEach((k) => globals.set(k, { type: "builtin", name: k, fn: core[k].fn, action: false }));
    Object.keys(opts.builtins || {}).forEach((k) => {
      const b = opts.builtins[k];
      globals.set(k, { type: "builtin", name: k, fn: b.fn, action: !!b.action });
    });
    Object.keys(opts.constants || {}).forEach((k) => globals.set(k, opts.constants[k]));

    let steps = 0;
    let depth = 0;
    const trace = !!opts.trace;
    const stack = [];        // кадры вызовов пользовательских функций (для снимков)
    let reads = [];          // ячейки списков, прочитанные с прошлого шага
    let printed = 0;
    const out0 = out;
    const outT = (sv) => { printed += 1; out0(sv); };
    if (trace) Object.keys(core).forEach((k) => { if (k === "print") globals.set(k, { type: "builtin", name: k, fn: coreBuiltins(outT).print.fn, action: false }); });

    // Снимок памяти: только переменные программы, без встроенных функций и определений
    function clone(v) { return Array.isArray(v) ? v.map(clone) : v; }
    function userVars(map) {
      const res = [];
      map.forEach((v, k) => {
        if (v && typeof v === "object" && !Array.isArray(v) && (v.type === "builtin" || v.type === "func")) return;
        if (opts.constants && Object.prototype.hasOwnProperty.call(opts.constants, k)) return;
        res.push([k, clone(v)]);
      });
      return res;
    }
    function snap() {
      const r = reads;
      reads = [];
      return { vars: userVars(globals), frames: stack.map((f) => ({ name: f.name, vars: userVars(f.locals) })), out: printed, reads: r };
    }
    function ev(o) { if (trace) o.snap = snap(); return o; }
    function tick(line) {
      steps += 1;
      if (steps > maxSteps) {
        throw PyError(L("Программа выполняется слишком долго — похоже на бесконечный цикл. Проверь, что условие цикла когда-нибудь станет ложным"), line);
      }
    }

    function lookup(name, scope, line) {
      if (scope.locals && scope.locals.has(name)) return scope.locals.get(name);
      if (globals.has(name)) return globals.get(name);
      throw PyError(L("Имя «") + name + L("» не определено. Проверь, что переменная создана выше и в имени нет опечатки"), line);
    }

    function* store(target, value, scope) {
      if (target.k === "name") {
        (scope.locals || globals).set(target.name, value);
        return;
      }
      const obj = yield* evalExpr(target.obj, scope);
      const idx = yield* evalExpr(target.index, scope);
      if (!Array.isArray(obj)) throw PyError(L("Менять по индексу можно только элементы списка, а здесь ") + typeName(obj), target.line);
      obj[toIndex(obj, idx, target.line)] = value;
    }

    function* execBlock(body, scope) {
      for (let i = 0; i < body.length; i++) yield* execStmt(body[i], scope);
    }

    function* loopBody(body, scope) {
      try {
        yield* execBlock(body, scope);
      } catch (x) {
        if (x === BREAK) return "break";
        if (x === CONTINUE) return "continue";
        throw x;
      }
      return null;
    }

    function* execStmt(s, scope) {
      tick(s.line);
      yield ev({ type: "line", line: s.line });
      switch (s.k) {
        case "expr": yield* evalExpr(s.e, scope); return;
        case "assign": {
          const v = yield* evalExpr(s.value, scope);
          yield* store(s.target, v, scope);
          return;
        }
        case "aug": {
          const cur = yield* evalExpr(s.target, scope);
          const v = yield* evalExpr(s.value, scope);
          yield* store(s.target, binop(s.op, cur, v, s.line), scope);
          return;
        }
        case "pass": return;
        case "break": throw BREAK;
        case "continue": throw CONTINUE;
        case "return": {
          const v = s.value ? yield* evalExpr(s.value, scope) : null;
          if (trace) yield ev({ type: "return", line: s.line, value: clone(v) });
          throw new Ret(v, s.line);
        }
        case "if": {
          const t = yield* evalExpr(s.test, scope);
          if (trace) yield ev({ type: "test", line: s.line, value: truthy(t) });
          if (truthy(t)) yield* execBlock(s.body, scope);
          else if (s.orelse) yield* execBlock(s.orelse, scope);
          return;
        }
        case "while": {
          for (;;) {
            const t = yield* evalExpr(s.test, scope);
            if (trace) yield ev({ type: "test", line: s.line, value: truthy(t) });
            if (!truthy(t)) break;
            tick(s.line);
            const sig = yield* loopBody(s.body, scope);
            if (sig === "break") break;
          }
          return;
        }
        case "for": {
          const it = yield* evalExpr(s.iter, scope);
          const items = iterable(it, s.line);
          for (let i = 0; i < items.length; i++) {
            tick(s.line);
            // Событие итерации — до присваивания: новое значение появится на шаге самой итерации
            if (trace) yield ev({ type: "iter", line: s.line, name: s.name, value: clone(items[i]), i, n: items.length });
            if (trace && s.iter.k === "name" && Array.isArray(it)) reads.push([s.iter.name, i]); // текущая ячейка списка
            (scope.locals || globals).set(s.name, items[i]);
            const sig = yield* loopBody(s.body, scope);
            if (sig === "break") break;
          }
          return;
        }
        case "def":
          (scope.locals || globals).set(s.name, { type: "func", def: s });
          return;
      }
    }

    function* evalExpr(e, scope) {
      switch (e.k) {
        case "num": case "str": case "const": return e.v;
        case "name": return lookup(e.name, scope, e.line);
        case "list": {
          const r = [];
          for (let i = 0; i < e.items.length; i++) r.push(yield* evalExpr(e.items[i], scope));
          return r;
        }
        case "neg": {
          const v = yield* evalExpr(e.e, scope);
          if (!isNum(v)) throw PyError(L("Минус можно поставить только перед числом"), e.line);
          return -num(v);
        }
        case "not": return !truthy(yield* evalExpr(e.e, scope));
        case "bool": {
          const l = yield* evalExpr(e.l, scope);
          if (e.op === "and") return truthy(l) ? yield* evalExpr(e.r, scope) : l;
          return truthy(l) ? l : yield* evalExpr(e.r, scope);
        }
        case "bin": {
          const l = yield* evalExpr(e.l, scope);
          const r = yield* evalExpr(e.r, scope);
          return binop(e.op, l, r, e.line);
        }
        case "cmp": {
          let left = yield* evalExpr(e.operands[0], scope);
          for (let i = 0; i < e.ops.length; i++) {
            const right = yield* evalExpr(e.operands[i + 1], scope);
            if (!compare(e.ops[i], left, right, e.line)) return false;
            left = right;
          }
          return true;
        }
        case "index": {
          const o = yield* evalExpr(e.obj, scope);
          const i = yield* evalExpr(e.index, scope);
          if (!Array.isArray(o) && typeof o !== "string") throw PyError(L("Брать элемент по индексу можно у списка или строки, а здесь ") + typeName(o), e.line);
          const at = toIndex(o, i, e.line);
          if (trace && e.obj.k === "name" && Array.isArray(o)) reads.push([e.obj.name, at]); // какую ячейку прочитали
          return o[at];
        }
        case "attr": throw PyError(L("Метод «") + e.name + L("» нужно вызвать со скобками: .") + e.name + "(…)", e.line);
        case "call": return yield* call(e, scope);
      }
      throw PyError(L("Не получается вычислить выражение"), e.line);
    }

    function method(obj, name, args, line) {
      if (Array.isArray(obj)) {
        if (name === "append") { obj.push(args[0]); return null; }
        if (name === "pop") {
          if (!obj.length) throw PyError(L("pop() из пустого списка"), line);
          return args.length ? obj.splice(toIndex(obj, args[0], line), 1)[0] : obj.pop();
        }
        if (name === "index") {
          const k = obj.findIndex((x) => deepEq(x, args[0]));
          if (k === -1) throw PyError(L("Значения ") + repr(args[0]) + L(" нет в списке"), line);
          return k;
        }
      }
      throw PyError(L("У значения «{t}» нет метода «{m}»", {t: typeName(obj), m: name}), line);
    }

    function* call(e, scope) {
      const args = [];
      if (e.fn.k === "attr") {
        const obj = yield* evalExpr(e.fn.obj, scope);
        for (let i = 0; i < e.args.length; i++) args.push(yield* evalExpr(e.args[i], scope));
        return method(obj, e.fn.name, args, e.line);
      }
      const f = yield* evalExpr(e.fn, scope);
      for (let i = 0; i < e.args.length; i++) args.push(yield* evalExpr(e.args[i], scope));
      if (f && f.type === "builtin") {
        let res;
        try {
          res = f.fn(args, e.line);
        } catch (err) {
          if (err.pyError) { if (!err.line) err.line = e.line; throw err; }
          throw PyError(err.message, e.line);
        }
        if (f.action) yield { type: "action", name: f.name, line: e.line };
        return res === undefined ? null : res;
      }
      if (f && f.type === "func") {
        const d = f.def;
        if (args.length !== d.params.length) {
          throw PyError(L("Функция «{f}» ждёт аргументов: {n}, а получила: {k}", {f: d.name, n: d.params.length, k: args.length}), e.line);
        }
        if (depth >= 60) throw PyError(L("Слишком глубокая рекурсия — функция вызывает саму себя без остановки"), e.line);
        stats.calls[d.name] = (stats.calls[d.name] || 0) + 1;
        const local = { locals: new Map(), name: d.name };
        d.params.forEach((p, i) => local.locals.set(p, args[i]));
        depth += 1;
        stack.push(local);
        try {
          yield* execBlock(d.body, local);
          // Функция дошла до конца без return — тоже событие (для наглядного показа)
          if (trace) yield ev({ type: "return", line: d.body[d.body.length - 1].line, value: null, implicit: true });
        } catch (x) {
          if (x instanceof Ret) return x.value;
          if (x === BREAK || x === CONTINUE) throw PyError(L("break и continue работают только внутри цикла"), e.line);
          throw x;
        } finally {
          depth -= 1;
          stack.pop();
        }
        return null;
      }
      const name = e.fn.k === "name" ? e.fn.name : L("это значение");
      throw PyError("«" + name + L("» — это ") + typeName(f) + L(", её нельзя вызвать как функцию"), e.line);
    }

    try {
      yield* execBlock(program, { locals: null });
      if (trace) yield ev({ type: "end" });
    } catch (x) {
      if (x === BREAK || x === CONTINUE) throw PyError(L("break и continue работают только внутри цикла"), null);
      if (x instanceof Ret) throw PyError(L("return работает только внутри функции"), x.line);
      throw x;
    }
  }

  // Выполнить целиком (для тестов и простых случаев)
  function runAll(src, opts) {
    const output = [];
    const o = Object.assign({}, opts, { onPrint: (s) => output.push(s) });
    const gen = run(compile(src), o);
    let actions = 0;
    for (const ev of gen) if (ev.type === "action") actions++;
    return { output, actions };
  }

  // Число строк кода без пустых и комментариев
  function countLines(src) {
    return String(src).split("\n").filter((l) => l.trim() && l.trim()[0] !== "#").length;
  }

  return { compile, run, runAll, countLines, format };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = { PyRun };
}
