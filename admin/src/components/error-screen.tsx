"use client";

// Gemeinsame Fehleransicht für error.tsx. Die Fehlermeldung selbst bleibt
// verborgen; die Kennung (digest) findet sich in system_logs wieder.
export function ErrorScreen({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : null;
  return (
    <main className="apple-font grid min-h-[70vh] place-items-center px-6 py-16 text-center">
      <div role="alert">
        <h1 className="type-heading text-4xl text-[#1d1d1f]">Das hat nicht geklappt.</h1>
        <p className="mt-3 text-[#48484a]">Beim Laden ist ein Fehler aufgetreten. Versuch es bitte noch einmal.</p>
        <button type="button" onClick={retry} className="mt-7 inline-flex rounded-full bg-[#2D2A6E] px-5 py-3 text-sm font-semibold text-white">
          Erneut laden
        </button>
        {digest && <p className="mt-6 text-xs text-[#6e6e73]">Fehlerkennung: {digest}</p>}
      </div>
    </main>
  );
}
