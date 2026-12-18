import { describe, it, expect } from "vitest";
import { isHiddenFieldFilled } from "./contact-form";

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
