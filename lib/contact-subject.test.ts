import { describe, expect, it } from "vitest";
import {
  SUBJECT_BUSINESS_MAX,
  SUBJECT_NAME_MAX,
  cleanSubjectText,
  contactSubject,
} from "./contact-subject";

const LIMIT = 10;
/** Anything that would end or split a header line, or hide in one. */
const LINE_BREAKING = /[\p{Cc}\u2028\u2029]/u;

/** Characters a person sees, counted the way the cleaning must count them. */
function visibleLength(text: string): number {
  return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].length;
}

describe("limits", () => {
  it("keeps 100 visible characters of a name and of a business name", () => {
    expect(SUBJECT_NAME_MAX).toBe(100);
    expect(SUBJECT_BUSINESS_MAX).toBe(100);
  });
});

describe("cleanSubjectText: control characters", () => {
  it.each([
    ["line feed", "\n"],
    ["carriage return", "\r"],
    ["CR LF", "\r\n"],
    ["tab", "\t"],
    ["NUL", "\u0000"],
    ["escape", "\u001b"],
    ["delete", "\u007f"],
    ["next line (U+0085)", "\u0085"],
    ["line separator (U+2028)", "\u2028"],
    ["paragraph separator (U+2029)", "\u2029"],
  ])("turns a %s between two words into one space", (_label, control) => {
    expect(cleanSubjectText(`Jane${control}Smith`, LIMIT * 10)).toBe("Jane Smith");
  });

  it("turns a run of mixed breaks into one space", () => {
    expect(cleanSubjectText("Jane\r\n\r\n\t\u2028Smith", LIMIT * 10)).toBe("Jane Smith");
  });

  it("drops breaks and spaces at both ends", () => {
    expect(cleanSubjectText("\r\n  Jane Smith \n", LIMIT * 10)).toBe("Jane Smith");
  });

  it("keeps a header someone tried to inject on the same line, as plain text", () => {
    const cleaned = cleanSubjectText("Jane\r\nBcc: victim@example.com", LIMIT * 10);

    expect(cleaned).toBe("Jane Bcc: victim@example.com");
    expect(cleaned).not.toMatch(LINE_BREAKING);
  });

  it("gives empty text for a field of only spaces", () => {
    expect(cleanSubjectText("     ", LIMIT)).toBe("");
  });

  it("gives empty text for a field of only line breaks", () => {
    expect(cleanSubjectText("\n\r\n\u2028", LIMIT)).toBe("");
  });

  it("keeps ordinary spaces inside the text", () => {
    expect(cleanSubjectText("Mary  Ann", LIMIT)).toBe("Mary  Ann");
  });
});

describe("cleanSubjectText: length", () => {
  it("keeps text at exactly the limit", () => {
    const text = "a".repeat(LIMIT);

    expect(cleanSubjectText(text, LIMIT)).toBe(text);
  });

  it("cuts text one above the limit to the limit", () => {
    expect(cleanSubjectText("a".repeat(LIMIT + 1), LIMIT)).toBe("a".repeat(LIMIT));
  });

  it("cuts very long text to the limit", () => {
    expect(cleanSubjectText("a".repeat(100_000), LIMIT)).toBe("a".repeat(LIMIT));
  });

  it("does not end on a space when the cut falls after one", () => {
    expect(cleanSubjectText(`${"a".repeat(LIMIT - 1)} b`, LIMIT)).toBe("a".repeat(LIMIT - 1));
  });

  it("counts the length after the breaks are cleaned", () => {
    expect(cleanSubjectText(`ab${"\n".repeat(50)}cd`, 5)).toBe("ab cd");
  });

  it("never cuts in the middle of an emoji made of several code points", () => {
    const family = "👨‍👩‍👧‍👦";
    const cleaned = cleanSubjectText(family.repeat(LIMIT + 1), LIMIT);

    expect(cleaned).toBe(family.repeat(LIMIT));
    expect(visibleLength(cleaned)).toBe(LIMIT);
  });

  it("never cuts a flag in half", () => {
    expect(cleanSubjectText("🇺🇸".repeat(LIMIT + 3), LIMIT)).toBe("🇺🇸".repeat(LIMIT));
  });

  it("never splits a letter from its accent", () => {
    const decomposedE = "e\u0301";
    const cleaned = cleanSubjectText(decomposedE.repeat(LIMIT + 1), LIMIT);

    expect(cleaned).toBe(decomposedE.repeat(LIMIT));
  });

  it("keeps the joiner inside an emoji", () => {
    expect(cleanSubjectText("Dev 👩‍💻", LIMIT)).toBe("Dev 👩‍💻");
  });
});

describe("cleanSubjectText: other scripts", () => {
  it.each([
    ["Japanese", "山田太郎"],
    ["Arabic", "مؤسسة النور"],
    ["Hindi", "नमस्ते डिज़ाइन"],
    ["accented Latin", "José Müller-Ñúñez"],
  ])("leaves %s text as it is", (_label, text) => {
    expect(cleanSubjectText(text, SUBJECT_NAME_MAX)).toBe(text);
  });

  it("cuts Hindi by visible characters, not by code points", () => {
    const syllable = "स्ते"; // one visible cluster of several code points
    const cleaned = cleanSubjectText(syllable.repeat(LIMIT + 2), LIMIT);

    expect(visibleLength(cleaned)).toBe(LIMIT);
    expect(syllable.repeat(LIMIT + 2).startsWith(cleaned)).toBe(true);
  });
});

describe("cleanSubjectText: purity", () => {
  it("returns new text and leaves what it was given alone", () => {
    const original = "Jane\nSmith";
    const copy = `${original}`;

    cleanSubjectText(original, LIMIT);

    expect(original).toBe(copy);
  });

  it("gives the same answer every time", () => {
    const text = `${"🇺🇸".repeat(LIMIT * 2)}\r\n`;

    expect(cleanSubjectText(text, LIMIT)).toBe(cleanSubjectText(text, LIMIT));
  });
});

describe("contactSubject", () => {
  it("builds the subject exactly as today for an ordinary name and business", () => {
    expect(contactSubject("Jane Smith", "Smith Roofing Co.")).toBe(
      "New inquiry from Jane Smith — Smith Roofing Co.",
    );
  });

  it("is one line when name and business hold line breaks", () => {
    const subject = contactSubject("Jane\r\nSmith", "Smith\u2028Roofing\tCo.");

    expect(subject).toBe("New inquiry from Jane Smith — Smith Roofing Co.");
    expect(subject).not.toMatch(LINE_BREAKING);
  });

  it("cuts a long name and a long business to their limits", () => {
    const subject = contactSubject("n".repeat(5_000), "b".repeat(5_000));

    expect(subject).toBe(
      `New inquiry from ${"n".repeat(SUBJECT_NAME_MAX)} — ${"b".repeat(SUBJECT_BUSINESS_MAX)}`,
    );
  });
});
