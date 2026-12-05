/*
 * NEUROTRACE — языки интерфейса: қазақша, русский, English.
 *
 * Ключ перевода — сама русская фраза: t("Открыть дело") → "Open the case".
 * Подстановки: t("Улика {n} из {m}", { n: 3, m: 9 }).
 * Содержимое (вопросы, сюжет, задания для дрона) переводится по id через I18N.content(...).
 * Нет перевода — показывается русский текст, поэтому ничего не ломается.
 */
const I18N = (function () {
  "use strict";
  const LANGS = [
    { id: "kk", label: "ҚАЗ", name: "Қазақша", html: "kk" },
    { id: "ru", label: "РУС", name: "Русский", html: "ru" },
    { id: "en", label: "ENG", name: "English", html: "en" }
  ];
  const KEY = "neurotrace.lang";
  const dict = { kk: {}, en: {} };
  const content = { kk: {}, en: {} };
  let lang = "ru";
  const forced = typeof window !== "undefined" && window.NT_FORCE_LANG;
  if (forced) lang = forced;
  else try {
    const saved = typeof window !== "undefined" && window.sessionStorage && window.sessionStorage.getItem(KEY);
    if (saved && LANGS.some((l) => l.id === saved)) lang = saved;
  } catch (e) { /* без хранилища — русский */ }
  try { if (typeof window !== "undefined" && window.localStorage) window.localStorage.removeItem(KEY); } catch (e) { /* старая копия выбора языка */ }

  function fill(s, vars) {
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m)) : s;
  }

  function t(s, vars) {
    const tr = lang !== "ru" && dict[lang] ? dict[lang][s] : undefined;
    return fill(tr !== undefined ? tr : s, vars);
  }

  // Склонение «улика / улики / улик» и т. п.: plural(n, ["улика", "улики", "улик"])
  function plural(n, forms) {
    if (lang === "en") return n === 1 ? forms[0] : forms[1];
    if (lang === "kk") return forms[0];
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return forms[2];
    if (b > 1 && b < 5) return forms[1];
    if (b === 1) return forms[0];
    return forms[2];
  }

  function add(l, map) { Object.assign(dict[l], map); }
  function addContent(l, map) {
    Object.keys(map).forEach((k) => { content[l][k] = Object.assign(content[l][k] || {}, map[k]); });
  }

  // Перевод объекта содержимого: kind — "questions", "levels", …; поля поверх русского оригинала.
  // Правильный ответ (correct) и код проверки не переводятся и не меняются.
  function localize(kind, id, obj) {
    if (lang === "ru" || !content[lang][kind] || !content[lang][kind][id]) return obj;
    const tr = content[lang][kind][id];
    const out = Object.assign({}, obj);
    Object.keys(tr).forEach((f) => {
      if (f === "correct") return;
      if (f === "diagnoses" && obj.diagnoses) {
        out.diagnoses = {};
        Object.keys(obj.diagnoses).forEach((i) => {
          out.diagnoses[i] = Object.assign({}, obj.diagnoses[i], tr.diagnoses[i] !== undefined ? { text: tr.diagnoses[i] } : {});
        });
      } else out[f] = tr[f];
    });
    return out;
  }

  function get() { return lang; }
  function set(l) {
    if (!LANGS.some((x) => x.id === l)) return;
    lang = l;
    try { sessionStorage.setItem(KEY, l); } catch (e) { /* ignore */ }
    if (typeof document !== "undefined") document.documentElement.lang = LANGS.find((x) => x.id === l).html;
  }

  return { t, plural, add, addContent, localize, get, set, LANGS };
})();

// Короткое имя для всего кода: L("Открыть дело")
function L(s, vars) { return I18N.t(s, vars); }

if (typeof module !== "undefined" && module.exports) module.exports = I18N;
