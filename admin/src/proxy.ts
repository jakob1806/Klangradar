import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

// "/einladung": Team-Einladungsseite — das Token ist der Zugang, Annehmen
// verlangt dort zusätzlich einen Login (siehe einladung/[token]).
const PUBLIC_PATHS = ["/login", "/auth/callback", "/no-access", "/impressum", "/datenschutz", "/nutzungsbedingungen", "/einladung", "/f/", "/e/"];
// Erfordert Login, aber NICHT admin/editor-Rolle — Veranstalter-Portal,
// Berechtigung läuft pro Zeile über entity_claims (RLS), nicht über die
// globale user_roles-Gate. Bewusst ein eigenes Array statt in PUBLIC_PATHS
// gemischt: PUBLIC_PATHS bedeutet "kein Login nötig", eine stärkere
// Garantie als "Login nötig, Rolle egal" — Vermischen wäre eine leichte
// Falle für eine spätere versehentliche vollständige Öffnung.
const AUTH_ONLY_PATHS = ["/veranstalter"];

// Webhooks (Stripe) authentifizieren sich per Signatur, nicht per Login.
// Vorher leitete der Proxy sie auf /login um — Stripe folgt keinen
// Redirects, bezahlte Promotionen blieben dadurch auf "Zahlung ausstehend".
// "/.well-known/": Apple-App-Site-Association für Universal Links.
const MACHINE_PATHS = ["/api/webhooks/", "/api/cron/", "/api/calendar/", "/api/email/", "/.well-known/"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (MACHINE_PATHS.some((path) => pathname.startsWith(path))) {
    return NextResponse.next();
  }
  const { response, user, supabase } = await updateSession(request);

  // "/" braucht einen exakten Vergleich statt startsWith — sonst wäre
  // JEDER Pfad ("/events" etc.) über "/".startsWith("/") mit-öffentlich.
  if (pathname === "/" || PUBLIC_PATHS.some((path) => pathname.startsWith(path))) {
    return response;
  }

  if (!user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirectTo", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Veranstalter-Portal: jeder eingeloggte Nutzer darf rein, VOR dem
  // user_roles-Check — sonst würde jeder Nicht-Redaktions-Nutzer sofort
  // nach /no-access umgeleitet, bevor er das Portal je zu sehen bekäme.
  if (AUTH_ONLY_PATHS.some((path) => pathname.startsWith(path))) {
    return response;
  }

  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);

  const isAuthorized = roles?.some((r) => r.role === "admin" || r.role === "editor");
  if (!isAuthorized) {
    return NextResponse.redirect(new URL("/no-access", request.url));
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|prototypes(?:/|$)|liess(?:/|$)|app-preview/|email/|favicon.ico|.*\\.svg$).*)"],
};
