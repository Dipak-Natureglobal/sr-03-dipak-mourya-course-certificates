// D7: certificate ids are random and unguessable, never sequential, because the public verification
// page is reachable by id alone. 10 random bytes = 80 bits = 16 base32 characters, shown as
// CERT-XXXX-XXXX-XXXX-XXXX. Crockford alphabet: no I, L, O or U, so ids are easy to read and type.
// Randomness is injected so the rule is pure and testable; the default is the platform CSPRNG.

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const BYTES = 10;

export const CERT_ID_PATTERN = /^CERT-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

export type RandomBytes = (n: number) => Uint8Array;

const platformRandom: RandomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export function generateCertificateId(randomBytes: RandomBytes = platformRandom): string {
  const bytes = randomBytes(BYTES);
  if (bytes.length !== BYTES) throw new Error(`random source must return ${BYTES} bytes`);

  let bits = 0;
  let acc = 0;
  let out = "";
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(acc >> (bits - 5)) & 31];
      bits -= 5;
    }
    acc &= (1 << bits) - 1;
  }
  return `CERT-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}-${out.slice(12, 16)}`;
}

/** Trim and upper-case, then accept only the exact public format. Anything else is null. */
export function normalizeCertificateId(input: string): string | null {
  if (typeof input !== "string") return null;
  const id = input.trim().toUpperCase();
  return CERT_ID_PATTERN.test(id) ? id : null;
}
