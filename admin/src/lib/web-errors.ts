import { portalEmail, redaktionEmail, sendPortalEmail } from "@/lib/portal-email";
import { createAdminClient } from "@/lib/supabase/admin";

type RequestInfo = { path: string; method: string };
type ErrorContext = { routePath: string; routeType: string };

/** Nur technische Angaben: ohne Query-String (kann Tokens oder Suchbegriffe
 * enthalten), mit unkenntlichen E-Mail-Adressen und langen Token-Segmenten. */
export function describeWebError(error: unknown, request: RequestInfo, context: ErrorContext) {
  const redact = (value: string) => value.replace(/[^\s@/]+@[^\s@/]+/g, "[E-Mail]").replace(/[A-Za-z0-9_-]{32,}/g, "[Token]");
  const digest = typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : null;
  return {
    message: redact(error instanceof Error ? error.message : String(error)).slice(0, 500),
    digest,
    route: context.routePath,
    type: context.routeType,
    method: request.method,
    path: redact(request.path.split("?")[0]).slice(0, 200),
  };
}

/** Wirft nie: Fehlermeldungen dürfen keine weiteren Fehler auslösen. */
export async function reportWebError(error: unknown, request: RequestInfo, context: ErrorContext): Promise<void> {
  try {
    const details = describeWebError(error, request, context);
    const db = createAdminClient();
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count, error: countError } = await db
      .from("system_logs")
      .select("id", { count: "exact", head: true })
      .eq("entity_type", "web")
      .eq("action", "web_error")
      .gte("created_at", hourAgo);
    // Bei einer Fehlerflut nicht auch noch die Datenbank füllen.
    if ((count ?? 0) >= 50) return;
    await db.from("system_logs").insert({ entity_type: "web", entity_id: null, action: "web_error", actor: "system", after: details });
    if (countError || count !== 0) return;
    await sendPortalEmail(redaktionEmail(), portalEmail({
      subject: `Fehler auf klangradar.com: ${details.route}`,
      eyebrow: "Sofort-Alarm",
      title: "Auf der Webseite ist ein Fehler aufgetreten",
      paragraphs: ["Weitere Fehler in der nächsten Stunde werden nur protokolliert (system_logs, Aktion web_error)."],
      facts: [["Seite", `${details.method} ${details.path}`], ["Meldung", details.message], ["Kennung", details.digest ?? "keine"]],
      footer: "Automatische Meldung an die Klangradar-Redaktion.",
    }));
  } catch (reportError) {
    console.error("Webfehler konnte nicht gemeldet werden:", reportError);
  }
}
