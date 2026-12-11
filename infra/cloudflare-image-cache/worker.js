// Erstellt von Claude Code (11.12.2026): Bild-Cache vor dem Supabase-Storage.
// Supabase-Free-Plan: Egress über Kontingent. Bilder werden hier einmal aus
// dem öffentlichen Storage geholt und danach aus dem Cloudflare-Cache
// ausgeliefert (kostenlos, kein Supabase-Egress).
//   https://<IMG_HOST>/<bucket>/<pfad>
//     -> https://<ref>.supabase.co/storage/v1/object/public/<bucket>/<pfad>
// Nur öffentliche Buckets, nur GET/HEAD, kein Schlüssel nötig.
const ORIGIN = "https://zqgzcspeqllrihfwmayn.supabase.co/storage/v1/object/public";
const ALLOWED_BUCKETS = new Set(["ingested-images", "entity-photos", "list-covers", "profile-avatars"]);
const TTL = 604800; // 7 Tage: überschriebene Dateien (Avatare) werden nach spätestens einer Woche aktuell.

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/+/, "");
    const bucket = path.split("/")[0];
    if (!ALLOWED_BUCKETS.has(bucket) || path.includes("..")) {
      return new Response("Not found", { status: 404 });
    }
    const cache = caches.default;
    const cacheKey = new Request(`${url.origin}/${path}`, { method: "GET" });
    let response = await cache.match(cacheKey);
    if (!response) {
      const upstream = await fetch(`${ORIGIN}/${path}`, { cf: { cacheEverything: true, cacheTtl: TTL } });
      if (!upstream.ok) {
        return new Response(upstream.status === 404 ? "Not found" : "Upstream error", { status: upstream.status });
      }
      response = new Response(upstream.body, upstream);
      response.headers.set("Cache-Control", `public, max-age=${TTL}`);
      response.headers.set("Access-Control-Allow-Origin", "*");
      response.headers.delete("set-cookie");
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
    }
    return request.method === "HEAD" ? new Response(null, response) : response;
  },
};
