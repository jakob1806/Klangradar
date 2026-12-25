import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PROTECTED_SECTIONS, isMachinePath, isProtectedSection, isPublicPath } from "./public-routes";

const app = path.resolve(import.meta.dirname, "../app");
const folders = (group: string) => readdirSync(path.join(app, group), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

describe("öffentliche Adressen", () => {
  it("gibt Suchmaschinen- und Vorschaudateien ohne Login frei", () => {
    for (const file of ["/robots.txt", "/sitemap.xml", "/icon.png", "/apple-icon.png", "/og.png", "/api/health"]) {
      expect(isMachinePath(file), file).toBe(true);
    }
  });

  it("öffnet keinen geschützten Bereich", () => {
    for (const section of PROTECTED_SECTIONS) {
      expect(isPublicPath(`/${section}`), section).toBe(false);
      expect(isMachinePath(`/${section}`), section).toBe(false);
    }
    expect(isMachinePath("/robots.txt/events")).toBe(false);
  });

  it("kennt alle Bereiche des Dashboards und des Veranstalterportals", () => {
    const sections = [...folders("(dashboard)"), ...folders("(organizer)")].sort();
    expect([...PROTECTED_SECTIONS].sort()).toEqual(sections);
  });

  it("erkennt unbekannte Adressen", () => {
    expect(isProtectedSection("/gibt-es-nicht")).toBe(false);
    expect(isProtectedSection("/events/123")).toBe(true);
  });
});
