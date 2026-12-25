import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { rateLimitSubject, withinRateLimit } from "./rateLimit.ts";

const rules = [{ bucket: "kurz", limit: 1, windowSeconds: 60 }, { bucket: "tag", limit: 9, windowSeconds: 86_400 }];

Deno.test("withinRateLimit: ein überschrittenes Fenster sperrt", async () => {
  assertEquals(await withinRateLimit("x", rules, () => Promise.resolve(true)), true);
  assertEquals(await withinRateLimit("x", rules, (r) => Promise.resolve(r.bucket !== "tag")), false);
});

Deno.test("withinRateLimit: ausgefallener Zähler blockiert niemanden", async () => {
  assertEquals(await withinRateLimit("x", rules, () => Promise.resolve(null)), true);
  assertEquals(await withinRateLimit("x", rules, () => Promise.reject(new Error("offline"))), true);
});

Deno.test("rateLimitSubject: IP nie im Klartext, gleiche IP = gleicher Schlüssel", async () => {
  const from = (ip: string) => rateLimitSubject(new Request("https://x.test", { headers: { "x-forwarded-for": ip } }));
  const a = await from("203.0.113.7, 10.0.0.1");
  assertEquals(a, await from("203.0.113.7"));
  assertEquals(a?.includes("203.0.113.7"), false);
  assertEquals(a === await from("203.0.113.8"), false);
});
