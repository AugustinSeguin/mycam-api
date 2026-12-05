import { describe, expect, it } from "vitest";
import { generateHumanCode, hmac, normalizeHumanCode, safeEqual } from "../../src/shared/crypto";

describe("crypto", () => {
  it("génère des codes lisibles XXXX-XXXX-XXXX sans caractères ambigus", () => {
    const code = generateHumanCode();
    expect(code).toMatch(/^[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/);
  });

  it("normalise la saisie utilisateur (casse, espaces, tirets)", () => {
    expect(normalizeHumanCode(" ab2c-de3f ghj4 ")).toBe("AB2CDE3FGHJ4");
  });

  it("produit un HMAC stable et sensible à l'entrée", () => {
    expect(hmac("x")).toBe(hmac("x"));
    expect(hmac("x")).not.toBe(hmac("y"));
  });

  it("compare des chaînes en temps constant, longueurs différentes comprises", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});
