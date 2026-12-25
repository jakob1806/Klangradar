import type { Instrumentation } from "next";

// Serverfehler der Webseite und des Portals: in system_logs festhalten und
// die Redaktion sofort (höchstens eine Mail pro Stunde) benachrichtigen.
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === "edge" || process.env.NODE_ENV !== "production") return;
  const { reportWebError } = await import("@/lib/web-errors");
  await reportWebError(error, request, context);
};
