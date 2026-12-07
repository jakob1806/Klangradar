import { assertEquals } from "jsr:@std/assert@1";
import { effectiveFrequencyMinutes } from "./schedule.ts";

const s = (crawl: number | null, failures: number | null) => ({
  last_run_at: null,
  crawl_frequency_minutes: crawl,
  consecutive_failures: failures,
});

Deno.test("Takt: ohne Fehler unverändert, mit Fehlern gestreckt bis täglich", () => {
  assertEquals(effectiveFrequencyMinutes(s(60, 0)), 60);
  assertEquals(effectiveFrequencyMinutes(s(60, null)), 60);
  assertEquals(effectiveFrequencyMinutes(s(60, 2)), 240);
  assertEquals(effectiveFrequencyMinutes(s(60, 700)), 1440);
  assertEquals(effectiveFrequencyMinutes(s(3840, 3)), 3840);
  assertEquals(effectiveFrequencyMinutes(s(null, 1)), 1440);
});
