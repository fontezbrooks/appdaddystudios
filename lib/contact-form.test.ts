import { describe, it, expect } from "vitest";
import { isBlank, isHiddenFieldFilled } from "./contact-form";

const EMPTY: unknown[] = [undefined, null, "", "   ", "\n\t"];
const FILLED: unknown[] = ["x", "https://spam.example", " a ", 0, 1, true, false, {}, []];

describe("isHiddenFieldFilled", () => {
  it.each(EMPTY.map((value) => ({ value })))("is false for $value", ({ value }) => {
    expect(isHiddenFieldFilled(value)).toBe(false);
  });

  it.each(FILLED.map((value) => ({ value })))("is true for $value", ({ value }) => {
    expect(isHiddenFieldFilled(value)).toBe(true);
  });
});

describe("isBlank", () => {
  it.each([
    ["undefined", undefined],
    ["null", null],
    ["empty text", ""],
    ["spaces", "   "],
    ["tabs", "\t\t"],
    ["line breaks", "\n\r\n\u2028\u2029"],
    ["NUL and other control characters", "\u0000\u001b\u007f"],
    ["no-break and wide spaces", "\u00a0\u3000"],
    ["zero-width characters", "\u200b\u200d\u2060\ufeff"],
    ["soft hyphens", "\u00ad"],
    ["the empty Hangul letter", "\u3164"],
    ["the empty Braille pattern", "\u2800"],
    ["a list of one blank text", ["  "]],
  ])("is true for %s", (_label, value) => {
    expect(isBlank(value)).toBe(true);
  });

  it.each([
    ["one letter", "J"],
    ["one letter with spaces around it", "  J  "],
    ["a digit", "0"],
    ["a dash", "-"],
    ["an emoji with a joiner", "👩‍💻"],
    ["Japanese", "山田"],
    ["a number", 7],
  ])("is false for %s", (_label, value) => {
    expect(isBlank(value)).toBe(false);
  });

  it("answers at once for 100 000 spaces and one letter", () => {
    const start = performance.now();

    expect(isBlank(`${" ".repeat(100_000)}J`)).toBe(false);
    expect(performance.now() - start).toBeLessThan(100);
  });
});
