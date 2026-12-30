/**
 * Harmony Forge — minimal AI-only Cloudflare Worker proxy (zero dependencies).
 * Use this if you only want AI Studio; harmony-forge-worker.js also adds the remix gallery.
 * Secrets: AI_API_KEY. Vars: AI_BASE_URL (default https://api.x.ai/v1), AI_MODEL, ALLOWED_ORIGIN (default "*").
 * Accepts POST { messages, system?, model?, stream? } on any path and forwards to {AI_BASE_URL}/chat/completions.
 */
export default {
  async fetch(req, env) {
    const h = {
      "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
    };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    const out = (o, s) => new Response(JSON.stringify(o), { status: s, headers: Object.assign({ "Content-Type": "application/json" }, h) });
    if (req.method !== "POST") return out({ error: "POST only" }, 405);
    if (!env.AI_API_KEY) return out({ error: "AI_API_KEY secret is not set" }, 500);
    let b;
    try { b = await req.json(); } catch (_) { return out({ error: "Invalid JSON" }, 400); }
    const messages = (Array.isArray(b.messages) ? b.messages : [])
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-30).map((m) => ({ role: m.role, content: m.content.slice(0, 24000) }));
    if (!messages.length) return out({ error: "messages[] required" }, 400);
    const system = typeof b.system === "string" ? b.system.slice(0, 24000) : "You are a helpful vocal production assistant.";
    const stream = b.stream !== false;
    const base = (env.AI_BASE_URL || "https://api.x.ai/v1").replace(/\/+$/, "");
    const up = await fetch(base + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.AI_API_KEY },
      body: JSON.stringify({ model: (typeof b.model === "string" && b.model.slice(0, 80)) || env.AI_MODEL || "grok-3-mini", stream, messages: [{ role: "system", content: system }].concat(messages) }),
    });
    if (!up.ok) return out({ error: "Upstream " + up.status, detail: (await up.text()).slice(0, 500) }, 502);
    return new Response(up.body, { headers: Object.assign({ "Content-Type": up.headers.get("Content-Type") || "text/event-stream", "Cache-Control": "no-cache" }, h) });
  },
};
