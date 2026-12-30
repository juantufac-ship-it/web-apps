/**
 * Harmony Forge — unified free-tier Cloudflare Worker
 *   POST /api/ai                     AI proxy (OpenAI-compatible Chat Completions, SSE pass-through)
 *   GET  /api/remixes                list remixes (metadata + rating stats) from KV
 *   POST /api/remixes                multipart upload: title, artist, duration, audio (WAV) -> R2 + KV
 *   GET  /api/audio/:id              stream a remix's audio from R2
 *   POST /api/remixes/:id/rate       { score: 1-10, comment? } one vote per IP per remix
 *
 * Bindings (see wrangler.toml):
 *   KV namespace  REMIXES   (metadata, ratings, vote locks)
 *   R2 bucket     AUDIO     (audio files)
 * Secrets / vars:
 *   AI_API_KEY      provider API key (secret, never sent to the browser)
 *   AI_BASE_URL     e.g. https://api.x.ai/v1  |  https://api.openai.com/v1  |  https://openrouter.ai/api/v1
 *   AI_MODEL        default model, e.g. grok-3-mini
 *   ALLOWED_ORIGIN  optional, e.g. https://juantufac-ship-it.github.io  (default "*")
 * Zero dependencies.
 */
const MAX_AUDIO = 40 * 1024 * 1024;
const MAX_MESSAGES = 30;
const MAX_CHARS = 24000;

function cors(env, req) {
  const allowed = (env.ALLOWED_ORIGIN || "*").trim();
  const origin = req.headers.get("Origin") || "";
  const allow = allowed === "*" ? "*" : allowed.split(",").map((s) => s.trim()).includes(origin) ? origin : allowed.split(",")[0].trim();
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}
const json = (data, status, h) => new Response(JSON.stringify(data), { status: status || 200, headers: Object.assign({ "Content-Type": "application/json" }, h) });
const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

async function handleAi(req, env, h) {
  if (!env.AI_API_KEY) return json({ error: "AI_API_KEY secret is not set on the Worker." }, 500, h);
  let body;
  try { body = await req.json(); } catch (_) { return json({ error: "Invalid JSON" }, 400, h); }
  let messages = Array.isArray(body.messages) ? body.messages : [];
  messages = messages
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-MAX_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  if (!messages.length) return json({ error: "messages[] required" }, 400, h);
  const system = typeof body.system === "string" ? body.system.slice(0, MAX_CHARS) : "You are a helpful vocal production assistant.";
  const base = (env.AI_BASE_URL || "https://api.x.ai/v1").replace(/\/+$/, "");
  const stream = body.stream !== false;
  const upstream = await fetch(base + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.AI_API_KEY },
    body: JSON.stringify({ model: clean(body.model, 80) || env.AI_MODEL || "grok-3-mini", stream, messages: [{ role: "system", content: system }].concat(messages) }),
  });
  if (!upstream.ok) {
    const t = await upstream.text();
    return json({ error: "Upstream " + upstream.status, detail: t.slice(0, 500) }, 502, h);
  }
  const ct = upstream.headers.get("Content-Type") || (stream ? "text/event-stream" : "application/json");
  // Pass the SSE stream straight through to the browser.
  return new Response(upstream.body, { status: 200, headers: Object.assign({ "Content-Type": ct, "Cache-Control": "no-cache" }, h) });
}

async function listRemixes(env, h) {
  const index = (await env.REMIXES.get("index", "json")) || [];
  const items = await Promise.all(index.slice(0, 200).map((id) => env.REMIXES.get("remix:" + id, "json")));
  const remixes = items.filter(Boolean).map((r) => {
    const ratings = r.ratings || [];
    const votes = ratings.length;
    return {
      id: r.id, title: r.title, artist: r.artist, createdAt: r.createdAt, duration: r.duration,
      votes, avg: votes ? ratings.reduce((a, x) => a + x.score, 0) / votes : 0,
      comments: ratings.filter((x) => x.comment).slice(-5).map((x) => ({ text: x.comment, score: x.score, at: x.at })),
    };
  });
  return json({ remixes }, 200, Object.assign({ "Cache-Control": "no-store" }, h));
}

async function createRemix(req, env, h) {
  const len = Number(req.headers.get("Content-Length") || 0);
  if (len > MAX_AUDIO + 100000) return json({ error: "Upload too large (40 MB max)" }, 413, h);
  let form;
  try { form = await req.formData(); } catch (_) { return json({ error: "Expected multipart/form-data" }, 400, h); }
  const audio = form.get("audio");
  if (!audio || typeof audio === "string") return json({ error: "audio file required" }, 400, h);
  if (audio.size > MAX_AUDIO) return json({ error: "Audio too large (40 MB max)" }, 413, h);
  const type = audio.type || "audio/wav";
  if (!/^audio\//.test(type)) return json({ error: "Only audio uploads are allowed" }, 415, h);
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  await env.AUDIO.put("remix/" + id, audio.stream(), { httpMetadata: { contentType: type } });
  const rec = {
    id,
    title: clean(form.get("title"), 80) || "Untitled",
    artist: clean(form.get("artist"), 40) || "anonymous",
    duration: Math.max(0, Math.min(3600, Number(form.get("duration")) || 0)),
    createdAt: Date.now(),
    ratings: [],
  };
  await env.REMIXES.put("remix:" + id, JSON.stringify(rec));
  const index = (await env.REMIXES.get("index", "json")) || [];
  index.unshift(id);
  await env.REMIXES.put("index", JSON.stringify(index.slice(0, 1000)));
  return json({ id }, 201, h);
}

async function getAudio(id, env, h) {
  const obj = await env.AUDIO.get("remix/" + id);
  if (!obj) return json({ error: "Not found" }, 404, h);
  return new Response(obj.body, { headers: Object.assign({ "Content-Type": (obj.httpMetadata && obj.httpMetadata.contentType) || "audio/wav", "Cache-Control": "public, max-age=86400", "Accept-Ranges": "bytes" }, h) });
}

async function rate(id, req, env, h) {
  let body;
  try { body = await req.json(); } catch (_) { return json({ error: "Invalid JSON" }, 400, h); }
  const score = Math.round(Number(body.score));
  if (!(score >= 1 && score <= 10)) return json({ error: "score must be 1-10" }, 400, h);
  const rec = await env.REMIXES.get("remix:" + id, "json");
  if (!rec) return json({ error: "Not found" }, 404, h);
  const ip = req.headers.get("CF-Connecting-IP") || "0";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip + ":" + id));
  const voter = Array.from(new Uint8Array(digest)).slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
  const lockKey = "vote:" + id + ":" + voter;
  if (await env.REMIXES.get(lockKey)) return json({ error: "You already rated this remix." }, 409, h);
  rec.ratings = (rec.ratings || []).concat([{ score, comment: clean(body.comment, 140), at: Date.now() }]).slice(-2000);
  await env.REMIXES.put("remix:" + id, JSON.stringify(rec));
  await env.REMIXES.put(lockKey, "1", { expirationTtl: 60 * 60 * 24 * 365 });
  return json({ ok: true }, 200, h);
}

export default {
  async fetch(req, env) {
    const h = cors(env, req);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, "");
    try {
      if (p === "/api/ai" && req.method === "POST") return await handleAi(req, env, h);
      if (p === "/api/remixes" && req.method === "GET") return await listRemixes(env, h);
      if (p === "/api/remixes" && req.method === "POST") return await createRemix(req, env, h);
      let m = p.match(/^\/api\/audio\/([\w-]{4,40})$/);
      if (m && req.method === "GET") return await getAudio(m[1], env, h);
      m = p.match(/^\/api\/remixes\/([\w-]{4,40})\/rate$/);
      if (m && req.method === "POST") return await rate(m[1], req, env, h);
      if (p === "" || p === "/api") return json({ ok: true, app: "Harmony Forge Worker" }, 200, h);
      return json({ error: "Not found" }, 404, h);
    } catch (err) {
      return json({ error: "Worker error", detail: String((err && err.message) || err).slice(0, 300) }, 500, h);
    }
  },
};
