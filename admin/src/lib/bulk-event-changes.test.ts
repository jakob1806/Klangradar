import { describe, expect, it } from "vitest";
import { readBulkChanges, sharedValue } from "./bulk-event-changes";

function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(values)) fd.append(key, value);
  return fd;
}

describe("sharedValue", () => {
  it("liefert den gemeinsamen Wert oder mixed", () => {
    expect(sharedValue(["A", "A"])).toEqual({ mixed: false, value: "A" });
    expect(sharedValue([null, undefined, ""])).toEqual({ mixed: false, value: "" });
    expect(sharedValue([10, null])).toEqual({ mixed: true, value: "" });
    expect(sharedValue([false, false])).toEqual({ mixed: false, value: "false" });
  });
});

describe("readBulkChanges", () => {
  it("übernimmt nur geänderte Felder", () => {
    const { patch, perEvent } = readBulkChanges(["e1"], form({ title: "Neu", apply_subtitle: "on", subtitle: "Serenade" }));
    expect(patch).toEqual({ subtitle: "Serenade" });
    expect(perEvent.size).toBe(0);
  });

  it("leert Felder, schützt aber Pflichtfelder", () => {
    expect(readBulkChanges(["e1"], form({ apply_price_min: "on", price_min: "" })).patch).toEqual({ price_min: null });
    expect(() => readBulkChanges(["e1"], form({ apply_title: "on", title: " " }))).toThrow("Titel");
  });

  it("liest Ja/Nein-Felder und ignoriert „Verschieden“", () => {
    expect(readBulkChanges(["e1"], form({ apply_is_free: "on", is_free: "false" })).patch).toEqual({ is_free: false });
    expect(readBulkChanges(["e1"], form({ apply_is_free: "on", is_free: "" })).patch).toEqual({});
  });

  it("rechnet den Beginn je Termin als Münchner Zeit um und ignoriert fremde IDs", () => {
    const { perEvent } = readBulkChanges(["e1", "e2"], form({ start_e1: "2026-12-24T18:00", slug_fremd: "x" }));
    expect([...perEvent]).toEqual([["e1", { start_datetime: "2026-12-24T17:00:00.000Z" }]]);
  });
});
