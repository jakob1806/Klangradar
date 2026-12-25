// Passwortsperre für die Familien-App unter /liess. Sie nutzt nur die Domain
// mit und ist nicht öffentlich. Das Passwort steht in LIESS_PASSWORT (Vercel).
// Fehlt es oder ist es zu kurz, bleibt /liess für alle gesperrt.

export const LIESS_COOKIE = "liess_zugang";
const MIN_LENGTH = 12;

// Ohne Cookie abrufbar, weil Browser Manifest und Symbole beim Ablegen auf dem
// Home-Bildschirm ohne Cookies laden. Enthalten nur Name und App-Symbol.
const OPEN_FILES = new Set(["/liess/manifest.webmanifest", "/liess/icon-180.png", "/liess/icon-192.png", "/liess/icon-512.png"]);

export function isLiessPath(pathname: string): boolean {
  return pathname === "/liess" || pathname.startsWith("/liess/");
}

export function isOpenLiessFile(pathname: string): boolean {
  return OPEN_FILES.has(pathname);
}

export function liessPassword(): string | null {
  const password = process.env.LIESS_PASSWORT?.trim();
  return password && password.length >= MIN_LENGTH ? password : null;
}

/** Cookie-Wert zum Passwort. Ein neues Passwort sperrt damit alle alten Geräte aus. */
export async function liessToken(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode("liess-zugang-v1"));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

export async function hasLiessAccess(cookie: string | undefined): Promise<boolean> {
  const password = liessPassword();
  return !!password && !!cookie && sameText(cookie, await liessToken(password));
}

/** Prüft die Eingabe; liefert bei Erfolg den Cookie-Wert. */
export async function checkLiessPassword(input: string): Promise<string | null> {
  const password = liessPassword();
  if (!password) return null;
  const expected = await liessToken(password);
  return sameText(await liessToken(input.trim() || "-"), expected) ? expected : null;
}

/** Eigenständige Seite. Lädt nach Erfolg dieselbe Adresse neu, damit Links aus
 * Bestätigungsmails (Token hinter dem #) erhalten bleiben. */
export function liessGatePage(): string {
  const form = liessPassword()
    ? `<form id="f"><label for="p">Passwort</label><input id="p" type="password" autocomplete="current-password" required autofocus>
<button>Öffnen</button><p id="m" role="alert"></p></form>
<script>
const f=document.getElementById("f"),m=document.getElementById("m"),b=f.querySelector("button");
f.addEventListener("submit",async(e)=>{e.preventDefault();b.disabled=true;m.textContent="";
try{const r=await fetch("/api/liess-zugang",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({passwort:document.getElementById("p").value})});
if(r.ok){location.reload();return}
m.textContent=r.status===401?"Das Passwort stimmt nicht.":"Das hat nicht geklappt. Bitte versuche es noch einmal."}
catch{m.textContent="Keine Verbindung. Bitte versuche es noch einmal."}b.disabled=false});
</script>`
    : `<p>Der Zugang ist noch nicht eingerichtet.</p>`;
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Privat</title><style>
:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.4 -apple-system,system-ui,sans-serif}
main{width:min(320px,86vw)}h1{font-size:24px}form{display:grid;gap:10px}input,button{font:inherit;padding:12px;border-radius:10px;border:1px solid #8888}
button{background:#5856d6;color:#fff;border:0}button:disabled{opacity:.6}#m{min-height:1.4em;margin:0}</style></head>
<body><main><h1>Privater Bereich</h1>${form}</main></body></html>`;
}
