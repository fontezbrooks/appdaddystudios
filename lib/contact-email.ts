/** Longest address mail can carry: RFC 5321 allows 256 characters with the two angle brackets. */
export const EMAIL_MAX = 254;

/** Control characters (line breaks, tab, NUL, ...) and Unicode line/paragraph separators. */
const LINE_BREAKING = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/**
 * name@domain.tld. Letters, marks and digits of any script, because addresses
 * like josé@example.com exist. Before the @ also the signs the browser's own
 * email field allows; none of them has a meaning in a mail header.
 */
const NAME_AT_DOMAIN =
  /^[\p{L}\p{M}\p{N}.!#$%&'*+/=?^_`{|}~-]+@[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)+$/u;

/**
 * The address without spaces at its ends, or null when it is not one line of
 * the form name@domain.tld. Checks the form only, not whether it exists.
 */
export function cleanEmailAddress(value: unknown): string | null {
  if (typeof value !== "string" || LINE_BREAKING.test(value)) return null;

  const address = value.trim();
  // Length first, so the pattern never runs on a long hostile text.
  if (address.length > EMAIL_MAX) return null;
  return NAME_AT_DOMAIN.test(address) ? address : null;
}
