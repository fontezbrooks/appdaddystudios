import { describe, expect, it } from "vitest";
import { cleanEmailAddress } from "./contact-email";

const DOMAIN = "@example.com"; // 12 characters
/** Far above what a linear check needs, far below what a slow regular expression takes. */
const AT_ONCE_MS = 100;

describe("cleanEmailAddress: addresses real people have", () => {
  it.each([
    ["a plain address", "jane@example.com"],
    ["a plus tag", "jane+site@example.com"],
    ["dots before the @", "jane.q.smith@example.com"],
    ["hyphens", "jane-smith@my-shop.example.com"],
    ["an underscore", "jane_smith@example.com"],
    ["an apostrophe", "o'brien@example.com"],
    ["digits", "123jane456@example.com"],
    ["one letter before the @", "j@example.com"],
    ["subdomains", "jane@mail.shop.example.com"],
    ["a long last part", "jane@smith.photography"],
    ["upper case, kept as typed", "Jane.Smith@Example.COM"],
    ["a dot right before the @, as some Japanese phone addresses have", "jane.@example.com"],
    ["an accent before the @", "josé@example.com"],
    ["an accent in the domain", "info@müller.example"],
    ["an accent typed as letter plus mark", "jose\u0301@example.com"],
    ["Japanese", "山田@例え.テスト"],
    ["Hindi", "संपर्क@उदाहरण.परीक्षा"],
    ["a domain in its ASCII form", "info@xn--mller-kva.example"],
  ])("accepts %s", (_label, address) => {
    expect(cleanEmailAddress(address)).toBe(address);
  });
});

describe("cleanEmailAddress: not of the form name@domain.tld", () => {
  it.each([
    ["no @", "jane.example.com"],
    ["two @", "jane@home@example.com"],
    ["two @ in a row", "jane@@example.com"],
    ["nothing before the @", "@example.com"],
    ["nothing after the @", "jane@"],
    ["only an @", "@"],
    ["no dot in the domain", "jane@example"],
    ["a dot at the start of the domain", "jane@.example.com"],
    ["a dot at the end of the domain", "jane@example.com."],
    ["two dots in a row in the domain", "jane@example..com"],
    ["a name and angle brackets", "Name <a@b.co>"],
    ["angle brackets alone", "<a@b.co>"],
    ["a list with a comma", "jane,bob@example.com"],
    ["a list of two addresses", "a@b.co,c@d.co"],
    ["a semicolon", "jane;bob@example.com"],
    ["a colon", "mailto:jane@example.com"],
    ["a quoted name", '"jane"@example.com'],
    ["a comment in brackets", "jane(home)@example.com"],
    ["empty text", ""],
  ])("refuses %s", (_label, address) => {
    expect(cleanEmailAddress(address)).toBeNull();
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["a number", 5],
    ["a list", ["jane@example.com"]],
    ["an object", { address: "jane@example.com" }],
  ])("refuses %s instead of text", (_label, value) => {
    expect(cleanEmailAddress(value)).toBeNull();
  });
});

describe("cleanEmailAddress: one line, nothing hidden", () => {
  const BREAKS: [string, string][] = [
    ["LF", "\n"],
    ["CR", "\r"],
    ["CR LF", "\r\n"],
    ["a tab", "\t"],
    ["NUL", "\u0000"],
    ["escape", "\u001b"],
    ["delete", "\u007f"],
    ["next line (U+0085)", "\u0085"],
    ["U+2028", "\u2028"],
    ["U+2029", "\u2029"],
  ];

  it.each([
    ...BREAKS,
    ["a space", " "],
    ["a no-break space", "\u00a0"],
    ["a zero-width space", "\u200b"],
    ["a right-to-left override", "\u202e"],
  ])("refuses %s before or after the @", (_label, character) => {
    expect(cleanEmailAddress(`ja${character}ne@example.com`)).toBeNull();
    expect(cleanEmailAddress(`jane@exam${character}ple.com`)).toBeNull();
  });

  it.each(BREAKS)("refuses %s at either end", (_label, character) => {
    expect(cleanEmailAddress(`jane@example.com${character}`)).toBeNull();
    expect(cleanEmailAddress(`${character}jane@example.com`)).toBeNull();
  });

  it("refuses a second header after a line break", () => {
    expect(cleanEmailAddress("jane@example.com\r\nBcc: victim@example.com")).toBeNull();
  });
});

describe("cleanEmailAddress: spaces at the two ends", () => {
  it.each([
    ["before", "  jane@example.com"],
    ["after", "jane@example.com "],
    ["on both sides", " jane@example.com  "],
    ["as no-break spaces", "\u00a0jane@example.com\u00a0"],
  ])("cuts spaces %s", (_label, address) => {
    expect(cleanEmailAddress(address)).toBe("jane@example.com");
  });
});

describe("cleanEmailAddress: length", () => {
  it("accepts an address of 254 characters", () => {
    const address = "a".repeat(254 - DOMAIN.length) + DOMAIN;

    expect(address).toHaveLength(254);
    expect(cleanEmailAddress(address)).toBe(address);
  });

  it("refuses an address of 255 characters", () => {
    expect(cleanEmailAddress("a".repeat(255 - DOMAIN.length) + DOMAIN)).toBeNull();
  });

  it("does not count spaces it cuts off", () => {
    const address = "a".repeat(254 - DOMAIN.length) + DOMAIN;

    expect(cleanEmailAddress(`  ${address}  `)).toBe(address);
  });

  it.each([
    ["one letter", "a".repeat(100_000)],
    ["@", "@".repeat(100_000)],
    ["domain parts", `a@${"a.".repeat(50_000)}`],
    ["spaces between letters", `a${" ".repeat(100_000)}a`],
    ["line breaks", "\n".repeat(100_000)],
  ])("refuses a text of 100 000 characters of %s at once", (_label, text) => {
    const start = performance.now();

    expect(cleanEmailAddress(text)).toBeNull();
    expect(performance.now() - start).toBeLessThan(AT_ONCE_MS);
  });
});
