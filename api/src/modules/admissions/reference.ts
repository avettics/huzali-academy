import { randomInt } from "node:crypto";

/* Unambiguous characters: no 0/O, 1/I/L. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/*
 * A random, unguessable application reference such as "HZ-7K3M-Q9XD"
 * (about 40 bits). It is shown to the applicant, and together with their
 * phone number lets them check status and report payments.
 */
export function newApplicationReference(): string {
  const pick = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `HZ-${pick()}-${pick()}`;
}

export function normaliseReference(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, "");
}
