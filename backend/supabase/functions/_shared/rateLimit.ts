// Rate-Limits für öffentlich erreichbare Edge Functions. Gezählt wird in
// Postgres (consume_rate_limit, Migration 20261231000190), weil Edge-Instanzen
// keinen gemeinsamen Speicher haben.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export type RateLimitRule = { bucket: string; limit: number; windowSeconds: number };
type Consume = (rule: RateLimitRule, subject: string) => Promise<boolean | null>;

const consumeInDatabase: Consume = async (rule, subject) => {
  const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
  const { data, error } = await db.rpc("consume_rate_limit", {
    p_bucket: rule.bucket,
    p_subject: subject,
    p_limit: rule.limit,
    p_window_seconds: rule.windowSeconds,
  });
  if (error) {
    console.error(`rateLimit ${rule.bucket}: ${error.message}`);
    return null;
  }
  return data as boolean;
};

/** true = erlaubt. Fällt der Zähler aus (z. B. Migration noch nicht
 * freigegeben), bleibt die Funktion nutzbar: Verfügbarkeit geht hier vor. */
export async function withinRateLimit(subject: string, rules: RateLimitRule[], consume: Consume = consumeInDatabase): Promise<boolean> {
  const results = await Promise.all(rules.map((rule) => consume(rule, subject).catch(() => null)));
  return results.every((allowed) => allowed !== false);
}

/** Wer ruft auf? Angemeldete Person, sonst (gehashte) IP-Adresse; null bei
 * internen Aufrufen mit dem Service-Role-Key. */
export async function rateLimitSubject(req: Request): Promise<string | null> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (serviceKey && token === serviceKey) return null;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (token && token !== anonKey) {
    const { data } = await createClient(Deno.env.get("SUPABASE_URL") ?? "", anonKey).auth.getUser(token).catch(() => ({ data: { user: null } }));
    if (data.user) return `user:${data.user.id}`;
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unbekannt";
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${serviceKey ?? ""}${ip}`)));
  return `ip:${Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
