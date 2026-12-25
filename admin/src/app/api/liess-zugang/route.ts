import { NextResponse, type NextRequest } from "next/server";
import { checkLiessPassword, LIESS_COOKIE } from "@/lib/liess-access";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const input = typeof body?.passwort === "string" ? body.passwort.slice(0, 200) : "";
  const token = await checkLiessPassword(input);
  if (!token) {
    // Bremst Durchprobieren zusätzlich zur Mindestlänge des Passworts.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(LIESS_COOKIE, token, {
    path: "/liess",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  return response;
}
