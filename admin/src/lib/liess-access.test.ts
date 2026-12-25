import { afterEach, describe, expect, it, vi } from "vitest";
import { checkLiessPassword, hasLiessAccess, isLiessPath, isOpenLiessFile, liessGatePage } from "./liess-access";

afterEach(() => vi.unstubAllEnvs());

describe("Liess-Sperre", () => {
  it("erkennt nur Adressen unter /liess", () => {
    expect(["/liess", "/liess/", "/liess/buecher3d.html", "/liess/assets/x.js"].every(isLiessPath)).toBe(true);
    expect(["/liessmann", "/", "/events"].some(isLiessPath)).toBe(false);
  });

  it("lässt nur Manifest und Symbole offen", () => {
    expect(isOpenLiessFile("/liess/icon-192.png")).toBe(true);
    expect(["/liess", "/liess/index.html", "/liess/wohnung3d.html", "/liess/sw.js"].some(isOpenLiessFile)).toBe(false);
  });

  it("bleibt ohne oder mit zu kurzem Passwort gesperrt", async () => {
    for (const value of ["", "kurz"]) {
      vi.stubEnv("LIESS_PASSWORT", value);
      expect(await checkLiessPassword(value)).toBeNull();
      expect(await hasLiessAccess("")).toBe(false);
      expect(liessGatePage()).not.toContain("<form");
    }
  });

  it("öffnet nur mit richtigem Passwort und sperrt nach einem Wechsel", async () => {
    vi.stubEnv("LIESS_PASSWORT", "ein-langes-passwort");
    expect(await checkLiessPassword("falsch")).toBeNull();
    const token = await checkLiessPassword("ein-langes-passwort");
    expect(await hasLiessAccess(token!)).toBe(true);
    expect(await hasLiessAccess("ein-langes-passwort")).toBe(false);
    vi.stubEnv("LIESS_PASSWORT", "ein-anderes-passwort");
    expect(await hasLiessAccess(token!)).toBe(false);
  });
});
