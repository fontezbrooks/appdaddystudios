/**
 * Longest name, in characters a person sees, that goes into the mail subject.
 * Far above any real full name; an inbox shows less than this of a subject,
 * and the mail body still carries the name in full.
 */
export const SUBJECT_NAME_MAX = 100;
/** Same for the business name: longer than real trading names, full text stays in the body. */
export const SUBJECT_BUSINESS_MAX = 100;

/** A run of control characters (line breaks, tab, NUL, ...) or Unicode line/paragraph separators. */
const LINE_BREAKING_RUN = /[\p{Cc}\p{Zl}\p{Zp}]+/gu;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first `max` characters a person sees; never splits an emoji or an accented letter. */
function firstCharacters(text: string, max: number): string {
  let count = 0;
  for (const { index } of graphemes.segment(text)) {
    if (count === max) return text.slice(0, index);
    count++;
  }
  return text;
}

/**
 * One line of at most `maxCharacters` visible characters: each run of control
 * characters becomes one space, the ends are trimmed. Returns new text.
 */
export function cleanSubjectText(text: string, maxCharacters: number): string {
  const oneLine = text.replace(LINE_BREAKING_RUN, " ").trim();
  return firstCharacters(oneLine, maxCharacters).trimEnd();
}

/** The subject of the mail the contact form sends. */
export function contactSubject(name: string, businessName: string): string {
  const cleanName = cleanSubjectText(name, SUBJECT_NAME_MAX);
  const cleanBusiness = cleanSubjectText(businessName, SUBJECT_BUSINESS_MAX);
  return `New inquiry from ${cleanName} — ${cleanBusiness}`;
}
