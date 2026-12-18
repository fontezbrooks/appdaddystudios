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

/** What the route answers with status 400. The page knows them and shows its own words. */
export const MISSING_FIELDS_ERROR = "Missing required fields.";
export const EMAIL_ADDRESS_ERROR = "Check your email address.";

/** Any character a person can see: no space, control or invisible character, no empty Braille cell. */
const VISIBLE = /[^\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\u2800]/u;

/** True when a required field is missing or holds nothing a person can see. */
export function isBlank(value: unknown): boolean {
  return !value || !VISIBLE.test(String(value));
}
