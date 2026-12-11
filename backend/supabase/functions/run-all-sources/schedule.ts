// Abruftakt einer Quelle inklusive Rückzug bei Fehlern (Claude Code, 07.12.2026).

export interface SourceSchedule {
  last_run_at: string | null;
  crawl_frequency_minutes: number | null;
  consecutive_failures: number | null;
}

const DAILY_MINUTES = 1440;

/** Untergrenze 12 h (Claude Code, 11.12.2026): Supabase-Free-Plan über
 * Kontingent (Logs 689 %, Egress 128 %). 24 Quellen liefen stündlich;
 * Konzertdaten ändern sich selten, zweimal täglich reicht. */
export const MIN_MINUTES = 720;

/** Eine scheiternde Quelle wird immer seltener versucht (Takt verdoppelt sich
 * je Fehlschlag), höchstens aber auf täglich gestreckt. Vorher liefen kaputte
 * Quellen stündlich ins Leere (über 600 Fehlläufe pro Tag). */
export function effectiveFrequencyMinutes(s: SourceSchedule): number {
  const base = Math.max(s.crawl_frequency_minutes ?? DAILY_MINUTES, MIN_MINUTES);
  const failures = Math.min(Math.max(s.consecutive_failures ?? 0, 0), 10);
  return Math.max(base, Math.min(base * 2 ** failures, DAILY_MINUTES));
}
