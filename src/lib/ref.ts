import { randomInt } from "node:crypto";

// No 0/O, 1/I/L: easy to read out over the phone.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** A short, hard-to-guess booking reference such as "ML-7KQ4XA". */
export function newBookingRef(): string {
  let code = "";
  for (let i = 0; i < 6; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return `ML-${code}`;
}
