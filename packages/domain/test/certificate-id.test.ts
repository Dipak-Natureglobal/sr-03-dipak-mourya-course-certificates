import { describe, it, expect } from "vitest";
import { generateCertificateId, normalizeCertificateId, CERT_ID_PATTERN } from "../src/certificate-id";

// D7: random, unguessable (80 bits), not sequential. Randomness is injected so the rule stays pure.
const bytes = (...b: number[]) => () => Uint8Array.from(b);
const TEN_ZERO = bytes(0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
const TEN_FF = bytes(255, 255, 255, 255, 255, 255, 255, 255, 255, 255);

describe("generateCertificateId", () => {
  it("asks the random source for exactly 10 bytes (80 bits)", () => {
    let asked = -1;
    generateCertificateId((n) => {
      asked = n;
      return new Uint8Array(n);
    });
    expect(asked).toBe(10);
  });

  it("all-zero bytes give the lowest id, all-ones the highest (every bit is used)", () => {
    expect(generateCertificateId(TEN_ZERO)).toBe("CERT-0000-0000-0000-0000");
    expect(generateCertificateId(TEN_FF)).toBe("CERT-ZZZZ-ZZZZ-ZZZZ-ZZZZ");
  });

  it("is deterministic for the same bytes and differs when one bit differs", () => {
    const a = generateCertificateId(bytes(1, 2, 3, 4, 5, 6, 7, 8, 9, 10));
    expect(generateCertificateId(bytes(1, 2, 3, 4, 5, 6, 7, 8, 9, 10))).toBe(a);
    expect(generateCertificateId(bytes(1, 2, 3, 4, 5, 6, 7, 8, 9, 11))).not.toBe(a);
  });

  it("always matches the public format and never uses I, L, O or U", () => {
    for (let i = 0; i < 200; i++) {
      const id = generateCertificateId(() => Uint8Array.from({ length: 10 }, (_, k) => (i * 37 + k * 91) % 256));
      expect(id).toMatch(CERT_ID_PATTERN);
      expect(id).not.toMatch(/[ILOU]/);
    }
  });

  it("the default random source gives distinct, well-formed ids", () => {
    const ids = new Set(Array.from({ length: 500 }, () => generateCertificateId()));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(CERT_ID_PATTERN);
  });

  it("rejects a random source that returns the wrong number of bytes", () => {
    expect(() => generateCertificateId(bytes(1, 2, 3))).toThrow();
  });
});

describe("normalizeCertificateId", () => {
  it("trims and upper-cases a well-formed id", () => {
    expect(normalizeCertificateId("  cert-0000-0000-0000-0000 ")).toBe("CERT-0000-0000-0000-0000");
  });

  it.each(["", "CERT-0000", "CERT-0000-0000-0000-000I", "XXXX-0000-0000-0000-0000", "CERT-0000-0000-0000-0000-0000", "' OR 1=1 --", "CERT-0000-0000\n-0000-0000", "CERT-0000-0000-0000-0000\nX"])(
    "returns null for %j",
    (bad) => {
      expect(normalizeCertificateId(bad)).toBeNull();
    },
  );

  it("a trailing newline from a paste is trimmed, not rejected", () => {
    expect(normalizeCertificateId("CERT-0000-0000-0000-0000\n")).toBe("CERT-0000-0000-0000-0000");
  });

  it("returns null for a non-string", () => {
    expect(normalizeCertificateId(undefined as unknown as string)).toBeNull();
  });
});
