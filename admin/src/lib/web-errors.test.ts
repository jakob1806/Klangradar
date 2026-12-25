import { describe, expect, it } from "vitest";
import { describeWebError } from "./web-errors";

const context = { routePath: "/einladung/[token]", routeType: "render" };

describe("describeWebError", () => {
  it("entfernt Query-String, Tokens und E-Mail-Adressen", () => {
    const token = "a".repeat(40);
    const result = describeWebError(new Error(`Kein Konto für anna@example.org mit ${token}`), { path: `/einladung/${token}?email=anna@example.org`, method: "GET" }, context);
    expect(result.path).toBe("/einladung/[Token]");
    expect(JSON.stringify(result)).not.toMatch(/anna|aaaa/);
  });

  it("kommt mit Werten zurecht, die keine Error-Objekte sind", () => {
    expect(describeWebError("kaputt", { path: "/", method: "GET" }, context)).toMatchObject({ message: "kaputt", digest: null });
  });
});
