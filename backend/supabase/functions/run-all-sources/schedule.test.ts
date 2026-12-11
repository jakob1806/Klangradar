import { assertEquals } from "jsr:@std/assert@1";
import { effectiveFrequencyMinutes } from "./schedule.ts";

const s = (crawl: number | null, failures: number | null) => ({
  last_run_at: null,
  crawl_frequency_minutes: crawl,
  consecutive_failures: failures,
});

Deno.test("Takt: ohne Fehler unverändert, mindestens 12 h, mit Fehlern gestreckt bis täglich", () => {
  assertEquals(effectiveFrequencyMinutes(s(60, 0)), 720);
  assertEquals(effectiveFrequencyMinutes(s(60, null)), 720);
  assertEquals(effectiveFrequencyMinutes(s(60, 1)), 1440);
  assertEquals(effectiveFrequencyMinutes(s(960, 0)), 960);
  assertEquals(effectiveFrequencyMinutes(s(60, 700)), 1440);
  assertEquals(effectiveFrequencyMinutes(s(3840, 3)), 3840);
  assertEquals(effectiveFrequencyMinutes(s(null, 1)), 1440);
});
