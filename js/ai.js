/*
 * NEUROTRACE — слой объяснений (ИИ-адаптер).
 *
 * AI.explain(ctx) → Promise<{ source, misconceptionTitle, diagnosis, analogy, hint, aiText }>
 *   source: "local" — проверенная база, "llm" — ответ серверной функции.
 *
 * Правильный ответ всегда берётся из базы и передаётся ИИ как факт: ИИ только
 * объясняет, но не проверяет и не может изменить, что считается верным.
 */
const AI = (function () {
  "use strict";

  function config() {
    return (typeof window !== "undefined" && window.NEUROTRACE_CONFIG) || {};
  }

  function isConnected() {
    return !!config().aiEndpoint;
  }

  function local(ctx) {
    const mis = ctx.bank.MISCONCEPTIONS[ctx.diagnosis.misconception] || {};
    return {
      source: "local",
      misconceptionTitle: mis.title || "",
      diagnosis: ctx.diagnosis.text,
      analogy: mis.analogy || "",
      hint: ctx.hint,
      aiText: null
    };
  }

  // Убираем разметку и ограничиваем длину: ответ модели выводится только как текст.
  function clean(text) {
    return String(text).replace(/<[^>]*>/g, "").trim().slice(0, 1200);
  }

  async function explain(ctx) {
    const base = local(ctx);
    const cfg = config();
    if (!cfg.aiEndpoint || typeof fetch !== "function") return base;

    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), cfg.aiTimeoutMs || 9000) : null;
    try {
      const q = ctx.question;
      const res = await fetch(cfg.aiEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller ? controller.signal : undefined,
        body: JSON.stringify({
          type: "explain",
          lang: typeof I18N !== "undefined" ? I18N.get() : "ru", // язык ответа: kk | ru | en
          topic: q.topicName,
          question: q.text,
          code: q.code,
          options: q.options,
          chosenAnswer: q.options[ctx.chosen],
          correctAnswer: q.options[ctx.correctOption], // из проверенной базы
          misconception: base.misconceptionTitle,
          diagnosis: base.diagnosis,
          reasoningSteps: ctx.trace
        })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (!data || typeof data.explanation !== "string" || !data.explanation.trim()) {
        throw new Error(L("пустой ответ"));
      }
      return Object.assign({}, base, {
        source: "llm",
        aiText: clean(data.explanation),
        analogy: typeof data.analogy === "string" && data.analogy.trim() ? clean(data.analogy) : base.analogy
      });
    } catch (e) {
      return Object.assign({}, base, { fallback: true });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return { explain, isConnected };
})();
