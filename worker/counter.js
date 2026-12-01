// God Openly counter + signup receiver: Cloudflare Worker + D1. No cookies.
// GET  /hit?k=a,b                      -> increments today's and total counters
// GET  /stats                          -> {"total": {key: n}, "days": {"2026-11-25": {key: n}}}
// GET  /go/<slug>                      -> 302 to the partner link + click counter
// POST /signup  {email,name,night,src} -> stores the lead, returns {ok:true}
// GET  /signups?token=...              -> recent leads (JSON), token from env SIGNUPS_TOKEN
const KEY_RE = /^[a-z0-9-]{1,60}$/;
const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless/i;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Cache-Control": "no-store",
};
// Partner redirects. Links change here, not in articles or the profile header.
const LINKS = {
  halo: "",
  praybefore: "https://praybefore.app/", // temporarily: the /r/<slug> affiliate link comes after approval
};

async function ensureSignupsSchema(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS signups (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       email TEXT NOT NULL,
       name TEXT,
       night TEXT,
       src TEXT,
       day TEXT NOT NULL,
       created_at TEXT NOT NULL,
       UNIQUE(email, day)
     )`
  ).run();
}

async function bump(env, keys) {
  const day = new Date().toISOString().slice(0, 10);
  const stmt = env.DB.prepare(
    "INSERT INTO hits (key, day, n) VALUES (?1, ?2, 1) ON CONFLICT(key, day) DO UPDATE SET n = n + 1"
  );
  if (keys.length) await env.DB.batch(keys.flatMap((k) => [stmt.bind(k, day), stmt.bind(k, "total")]));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

    if (url.pathname === "/hit") {
      if (BOT_RE.test(req.headers.get("user-agent") || "")) return new Response("bot", { headers: CORS });
      const keys = [...new Set((url.searchParams.get("k") || "").split(","))].filter((k) => KEY_RE.test(k)).slice(0, 6);
      await bump(env, keys);
      return new Response("ok", { headers: CORS });
    }

    if (url.pathname === "/go/") return new Response("no slug", { status: 404, headers: CORS });
    if (url.pathname.startsWith("/go/")) {
      const slug = url.pathname.slice(4).replace(/[^a-z0-9-]/gi, "").slice(0, 40);
      const to = LINKS[slug];
      if (!to) return new Response("link not ready", { status: 404, headers: CORS });
      await bump(env, [`go-${slug}`]);
      return new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store" } });
    }

    if (url.pathname === "/stats") {
      const { results } = await env.DB.prepare(
        "SELECT key, day, n FROM hits WHERE day = 'total' OR day >= date('now', '-14 days') ORDER BY day DESC"
      ).all();
      const out = { total: {}, days: {} };
      for (const r of results) {
        if (r.day === "total") out.total[r.key] = r.n;
        else (out.days[r.day] ||= {})[r.key] = r.n;
      }
      return Response.json(out, { headers: CORS });
    }

    if (url.pathname === "/signup" && req.method === "POST") {
      let data = {};
      const type = req.headers.get("content-type") || "";
      try {
        if (type.includes("application/json")) data = await req.json();
        else {
          const fd = await req.formData();
          for (const [k, v] of fd.entries()) data[k] = String(v);
        }
      } catch (e) {
        return Response.json({ ok: false, error: "bad body" }, { status: 400, headers: CORS });
      }
      const email = String(data.email || "").trim().toLowerCase().slice(0, 120);
      if (!EMAIL_RE.test(email)) return Response.json({ ok: false, error: "bad email" }, { status: 400, headers: CORS });
      const name = String(data.name || "").trim().slice(0, 60);
      const night = String(data.night || "").trim().slice(0, 60);
      const src = String(data.src || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 24) || "direct";
      if (BOT_RE.test(req.headers.get("user-agent") || "")) return Response.json({ ok: true }, { headers: CORS });
      await ensureSignupsSchema(env);
      const now = new Date();
      try {
        await env.DB.prepare(
          "INSERT INTO signups (email, name, night, src, day, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)"
        ).bind(email, name, night, src, now.toISOString().slice(0, 10), now.toISOString()).run();
        await bump(env, ["signup", `signup-src-${src}`]);
      } catch (e) {
        // UNIQUE(email, day): a second submit from the same address today is not an error
        return Response.json({ ok: true, duplicate: true }, { headers: CORS });
      }
      return Response.json({ ok: true }, { headers: CORS });
    }

    if (url.pathname === "/signups") {
      const token = url.searchParams.get("token") || "";
      if (!env.SIGNUPS_TOKEN || token !== env.SIGNUPS_TOKEN) {
        return Response.json({ ok: false }, { status: 403, headers: CORS });
      }
      await ensureSignupsSchema(env);
      const { results } = await env.DB.prepare(
        "SELECT email, name, night, src, day, created_at FROM signups ORDER BY id DESC LIMIT 200"
      ).all();
      return Response.json({ ok: true, count: results.length, signups: results }, { headers: CORS });
    }

    return new Response("God Openly counter", { headers: CORS });
  },
};
