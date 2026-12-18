/**
 * Name of the hidden form field that only scripts fill in.
 * No word in it matches what browser autofill or a password manager looks
 * for (name, email, phone, company, address, url, website, user, login).
 */
export const HIDDEN_FIELD = "leave_blank";

/**
 * True when a script put something in the hidden field. Blank or
 * whitespace-only counts as empty, so a real visitor is never dropped for it.
 */
export function isHiddenFieldFilled(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  return true;
}
