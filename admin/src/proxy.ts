import { NextResponse, type NextRequest } from "next/server";
import { hasLiessAccess, isLiessPath, isOpenLiessFile, LIESS_COOKIE, liessGatePage } from "@/lib/liess-access";
import { isMachinePath, isProtectedSection, isPublicPath } from "@/lib/public-routes";
import { updateSession } from "@/lib/supabase/proxy";

// Erfordert Login, aber NICHT admin/editor-Rolle — Veranstalter-Portal,
// Berechtigung läuft pro Zeile über entity_claims (RLS), nicht über die
// globale user_roles-Gate. Bewusst ein eigenes Array statt in PUBLIC_PATHS
// gemischt: PUBLIC_PATHS bedeutet "kein Login nötig", eine stärkere
// Garantie als "Login nötig, Rolle egal" — Vermischen wäre eine leichte
// Falle für eine spätere versehentliche vollständige Öffnung.
const AUTH_ONLY_PATHS = ["/veranstalter"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Private Familien-App: eigenes Passwort, kein Klangradar-Login.
  if (isLiessPath(pathname)) {
    const open = isOpenLiessFile(pathname) || (await hasLiessAccess(request.cookies.get(LIESS_COOKIE)?.value));
    const response = open
      ? NextResponse.next()
      : new NextResponse(liessGatePage(), {
          status: 401,
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
    response.headers.set("x-robots-tag", "noindex, nofollow");
    return response;
  }
  if (isMachinePath(pathname)) {
    return NextResponse.next();
  }
  const { response, user, supabase } = await updateSession(request);

  if (isPublicPath(pathname)) {
    return response;
  }

  if (!user) {
    // Unbekannte Adresse: 404-Seite statt Login (Rewrite auf eine Route, die
    // es nicht gibt, damit Next not-found.tsx mit Status 404 ausliefert).
    if (!isProtectedSection(pathname)) {
      return NextResponse.rewrite(new URL("/_nicht-gefunden", request.url));
    }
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
  matcher: ["/((?!_next/static|_next/image|prototypes(?:/|$)|app-preview/|email/|favicon.ico|.*\\.svg$).*)"],
};
