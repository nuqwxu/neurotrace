/*
 * NEUROTRACE — LocalStorage.
 * Хранится: текущее дело (состояние движка) и нейропрофиль (история ответов по всем делам).
 * Если LocalStorage недоступен (приватный режим, запрет браузера) — приложение работает в памяти.
 */
const Store = (function () {
  "use strict";

  const KEY = "neurotrace.v2";
  const MAX_ATTEMPTS = 400;

  function read() {
    try {
      const raw = window.localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function emptyProfile() {
    return { attempts: [], casesOpened: 0, casesClosed: 0, ops: {}, opsDrafts: {} };
  }

  function normalizeProfile(p) {
    if (!p || !Array.isArray(p.attempts)) return emptyProfile();
    return {
      attempts: p.attempts.slice(-MAX_ATTEMPTS),
      casesOpened: Number(p.casesOpened) || 0,
      casesClosed: Number(p.casesClosed) || 0,
      ops: p.ops && typeof p.ops === "object" ? p.ops : {},           // пройденные операции
      opsDrafts: p.opsDrafts && typeof p.opsDrafts === "object" ? p.opsDrafts : {} // черновики кода
    };
  }

  function load() {
    const d = read();
    return { session: d.session || null, profile: normalizeProfile(d.profile) };
  }

  function save(session, profile) {
    try {
      profile.attempts = profile.attempts.slice(-MAX_ATTEMPTS);
      window.localStorage.setItem(KEY, JSON.stringify({ session, profile }));
      return true;
    } catch (e) {
      return false;
    }
  }

  function clear() {
    try { window.localStorage.removeItem(KEY); } catch (e) { /* нет доступа */ }
  }

  return { load, save, clear, emptyProfile };
})();
