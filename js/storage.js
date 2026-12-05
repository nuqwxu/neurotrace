/*
 * NEUROTRACE — хранение в sessionStorage.
 * Хранится: текущее дело (состояние движка) и нейропрофиль (история ответов по всем делам).
 * sessionStorage живёт, пока открыта вкладка: перезагрузка и смена языка дело не сбрасывают,
 * а каждое новое открытие ссылки начинается с чистого профиля.
 * Если хранилище недоступно (приватный режим, запрет браузера) — приложение работает в памяти.
 */
const Store = (function () {
  "use strict";

  const KEY = "neurotrace.v2";
  const MAX_ATTEMPTS = 400;

  // Раньше профиль жил в localStorage и переживал закрытие вкладки — убираем старую копию
  try { window.localStorage.removeItem(KEY); } catch (e) { /* нет доступа */ }

  function read() {
    try {
      const raw = window.sessionStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function emptyProfile() {
    return { attempts: [], casesOpened: 0, casesClosed: 0, opsDrafts: {} };
  }

  function normalizeProfile(p) {
    if (!p || !Array.isArray(p.attempts)) return emptyProfile();
    return {
      attempts: p.attempts.slice(-MAX_ATTEMPTS),
      casesOpened: Number(p.casesOpened) || 0,
      casesClosed: Number(p.casesClosed) || 0,
      opsDrafts: p.opsDrafts && typeof p.opsDrafts === "object" ? p.opsDrafts : {} // черновики кода операций
    };
  }

  function load() {
    const d = read();
    return { session: d.session || null, profile: normalizeProfile(d.profile) };
  }

  function save(session, profile) {
    try {
      profile.attempts = profile.attempts.slice(-MAX_ATTEMPTS);
      window.sessionStorage.setItem(KEY, JSON.stringify({ session, profile }));
      return true;
    } catch (e) {
      return false;
    }
  }

  function clear() {
    try { window.sessionStorage.removeItem(KEY); } catch (e) { /* нет доступа */ }
  }

  return { load, save, clear, emptyProfile };
})();
