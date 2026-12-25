"use client";

// Greift nur, wenn das Root-Layout selbst scheitert. Deshalb eigenes
// <html>/<body> und Inline-Styles statt globals.css.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="de">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "-apple-system, system-ui, sans-serif", textAlign: "center", color: "#1d1d1f" }}>
        <main role="alert" style={{ padding: 24 }}>
          <title>Fehler | Klangradar</title>
          <h1 style={{ fontSize: 32, margin: 0 }}>Klangradar ist gerade nicht erreichbar.</h1>
          <p style={{ color: "#48484a" }}>Versuch es bitte in ein paar Minuten noch einmal.</p>
          <button type="button" onClick={retry} style={{ marginTop: 16, border: 0, borderRadius: 999, padding: "12px 20px", background: "#2D2A6E", color: "#fff", fontSize: 14, fontWeight: 600 }}>
            Erneut laden
          </button>
        </main>
      </body>
    </html>
  );
}
