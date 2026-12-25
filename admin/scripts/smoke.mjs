// Smoke-Test der Webseite: node scripts/smoke.mjs [URL] [--ohne-datenbank]
// Läuft in der CI gegen den frischen Build und per uptime.yml gegen
// klangradar.com.
const base = (process.argv[2] ?? "https://klangradar.com").replace(/\/$/, "");
const withDatabase = !process.argv.includes("--ohne-datenbank");

/** @type {Array<{path: string, status: number, type?: string, contains?: string, location?: string, warnOn?: number, warning?: string}>} */
const checks = [
  { path: "/", status: 200, type: "text/html", contains: "application/ld+json" },
  { path: "/datenschutz", status: 200, contains: "Datenschutz" },
  { path: "/impressum", status: 200, contains: "Impressum" },
  { path: "/nutzungsbedingungen", status: 200 },
  { path: "/login", status: 200 },
  { path: "/robots.txt", status: 200, type: "text/plain", contains: "Sitemap:" },
  { path: "/sitemap.xml", status: 200, type: "xml", contains: "<urlset" },
  { path: "/og.png", status: 200, type: "image/png" },
  { path: "/icon.png", status: 200, type: "image/png" },
  { path: "/apple-icon.png", status: 200, type: "image/png" },
  { path: "/diese-seite-gibt-es-nicht", status: 404, contains: "Diese Seite gibt es nicht" },
  // Geschützte Bereiche dürfen ohne Anmeldung nie Inhalte liefern.
  { path: "/events", status: 307, location: "/login" },
  { path: "/users", status: 307, location: "/login" },
  { path: "/veranstalter", status: 307, location: "/login" },
  // Liess ist privat: ohne Passwort weder App noch 3D-Seiten.
  ...["/liess", "/liess/index.html", "/liess/wohnung3d.html", "/liess/buecher3d.html"].map((path) => ({ path, status: 401, contains: "Privater Bereich" })),
  // 500 heißt: gesperrt, aber die täglichen Jobs laufen nicht. Nur Warnung,
  // damit der Uptime-Alarm für echte Ausfälle reserviert bleibt.
  { path: "/api/cron/daily", status: 401, warnOn: 500, warning: "CRON_SECRET fehlt in Vercel, tägliche Mails und Newsletter laufen nicht" },
  ...(withDatabase ? [{ path: "/api/health", status: 200, contains: '"ok":true' }] : []),
];

async function run(check) {
  const response = await fetch(base + check.path, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
  const body = await response.text();
  const problems = [];
  if (check.warnOn === response.status) {
    console.log(`::warning::${check.path}: ${check.warning}`);
    return problems;
  }
  if (response.status !== check.status) problems.push(`Status ${response.status} statt ${check.status}`);
  if (check.type && !response.headers.get("content-type")?.includes(check.type)) problems.push(`Typ ${response.headers.get("content-type")}`);
  if (check.contains && !body.includes(check.contains)) problems.push(`„${check.contains}“ fehlt`);
  if (check.location && !response.headers.get("location")?.includes(check.location)) problems.push(`Weiterleitung nach ${response.headers.get("location")}`);
  return problems;
}

const results = await Promise.all(checks.map(async (check) => {
  // Ein zweiter Versuch, damit ein einzelner Netzaussetzer keinen Alarm auslöst.
  for (const wait of [5000, 0]) {
    const problems = await run(check).catch((error) => [String(error)]);
    if (!problems.length || !wait) return { path: check.path, problems };
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}));

for (const { path, problems } of results) console.log(problems.length ? `FEHLER ${path}: ${problems.join(", ")}` : `ok     ${path}`);
const failed = results.filter((result) => result.problems.length);
if (failed.length) {
  console.error(`${failed.length} von ${results.length} Prüfungen fehlgeschlagen (${base})`);
  process.exit(1);
}
