import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseScrape } from "./scrape.ts";

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const pad = (n: number) => n.toString().padStart(2, "0");

function listing(dates: Date[]): string {
  const items = dates.map((d, i) =>
    `<li class="ev"><span class="d">${WEEKDAYS[d.getUTCDay()]}., ${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}. 19:00 Uhr</span>` +
    `<a href="/e/${i}"><h2>Konzert ${i}</h2></a></li>`
  ).join("");
  return `<ul>${items}</ul>`;
}

Deno.test("parseScrape: Wochentag verhindert, dass vergangene Termine ohne Jahr ins nächste Jahr rutschen", () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const past = new Date(Date.now() - 60 * dayMs);
  const future = new Date(Date.now() + 60 * dayMs);
  const { events } = parseScrape(listing([past, future]), {
    itemSelector: "li.ev",
    titleSelector: "h2",
    dateSelector: ".d",
    urlSelector: "a[href]",
    baseUrl: "https://example.org",
  });
  assertEquals(events.map((e) => e.startDateTime.slice(0, 10)), [
    past.toISOString().slice(0, 10),
    future.toISOString().slice(0, 10),
  ]);
});

Deno.test("parseScrape: venueAllowlist greift vor und nach venueNameMap, venueAfterSelector + venueStripPattern", () => {
  const html = `<ul>
    <li class="ev"><div class="m">12. Okt, 19:00 <a href="/a"><h2>A</h2></a><div class="t">Konzert</div>Neuer Konzertsaal, Rennweg 8, 1030 Wien</div></li>
    <li class="ev"><div class="m">13. Okt, 19:00 <a href="/b"><h2>B</h2></a><div class="t">Konzert</div>Großer Saal</div></li>
    <li class="ev"><div class="m">14. Okt, 19:00 <a href="/c"><h2>C</h2></a><div class="t">Konzert</div>Woanders</div></li>
  </ul>`;
  const { events } = parseScrape(html, {
    itemSelector: "li.ev",
    titleSelector: "h2",
    dateSelector: ".m",
    urlSelector: "a[href]",
    baseUrl: "https://example.org",
    venueAfterSelector: ".t",
    venueStripPattern: ",\\s*[^,]+,\\s*\\d{4}\\s+Wien.*$",
    venueNameMap: { "Neuer Konzertsaal": "mdw", "Großer Saal": "Konzerthaus Berlin" },
    venueAllowlist: ["mdw", "Großer Saal"],
  });
  assertEquals(events.map((e) => [e.title, e.venueName, e.startDateTime.slice(11, 16)]), [
    ["A", "mdw", "19:00"],
    ["B", "Konzerthaus Berlin", "19:00"],
  ]);
});

Deno.test("parseScrape: externalIdWithDate trennt mehrere Termine unter einer URL", () => {
  const html = `<ul>
    <li class="ev"><p class="m0">Di., <strong>08. Dezember</strong> 2026 19:00 Uhr</p><h3><a href="/t/traviata/">La traviata</a></h3></li>
    <li class="ev"><p class="m0">Fr., <strong>11. Dezember</strong> 2026 19:00 Uhr</p><h3><a href="/t/traviata/">La traviata</a></h3></li>
  </ul>`;
  const config = { itemSelector: "li.ev", titleSelector: "h3 a", urlSelector: "h3 a", dateSelector: "p.m0", baseUrl: "https://example.org" };
  assertEquals(parseScrape(html, { ...config, externalIdWithDate: true }).events.map((e) => e.externalId), [
    "https://example.org/t/traviata/#2026-12-08T19:00",
    "https://example.org/t/traviata/#2026-12-11T19:00",
  ]);
  assertEquals(new Set(parseScrape(html, config).events.map((e) => e.externalId)).size, 1);
});

Deno.test("parseScrape: volle Stunde ohne Minuten (hfm-berlin.de „19 H“)", () => {
  const html = `<ul><li class="ev"><span class="d">09.12.2026 <br>19 H</span><h3>Trompetenklasse</h3></li>
    <li class="ev"><span class="d">10.12.2026 <br>19.30 H</span><h3>Gitarrenklasse</h3></li></ul>`;
  const { events } = parseScrape(html, { itemSelector: "li.ev", titleSelector: "h3", dateSelector: ".d" });
  assertEquals(events.map((e) => e.startDateTime), ["2026-12-09T19:00:00+01:00", "2026-12-10T19:30:00+01:00"]);
});
