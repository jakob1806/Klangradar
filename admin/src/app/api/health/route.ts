import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

// Für das Uptime-Monitoring (.github/workflows/uptime.yml): läuft die
// Webseite und antwortet die Datenbank? Gibt bewusst keine Details preis.
export const dynamic = "force-dynamic";

export async function GET() {
  let database = false;
  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    const { error } = await db.from("city_regions").select("id").limit(1).abortSignal(AbortSignal.timeout(8000));
    if (error) console.error("Health-Check:", error.message);
    database = !error;
  } catch (error) {
    console.error("Health-Check:", error);
  }
  return NextResponse.json({ ok: database, database }, { status: database ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
