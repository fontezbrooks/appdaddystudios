// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { CONTACT_SEND_LIMIT, CONTACT_WINDOW_MS } from "../../../lib/rate-limit";
import { HIDDEN_FIELD } from "../../../lib/contact-form";

// No test may reach Resend: the class is replaced and every send is recorded.
const { sendMock } = vi.hoisted(() => ({ sendMock: vi.fn() }));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: sendMock };
  },
}));

const ADDRESS_A = "203.0.113.5";
const ADDRESS_B = "198.51.100.7";
const START = new Date("2026-12-17T12:00:00Z");

const VALID_FORM = {
  name: "Jane Smith",
  businessName: "Smith Roofing Co.",
  email: "jane@smithroofing.example",
  phone: "",
  message: "We need an app.",
  [HIDDEN_FIELD]: "",
};

type Post = (req: NextRequest) => Promise<Response>;
let POST: Post;

function request(body: unknown, address?: string): NextRequest {
  const headers = new Headers({ "content-type": "application/json" });
  if (address) headers.set("x-forwarded-for", address);
  return new NextRequest("http://localhost/api/contact", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

/** A copy of the valid form without one field. */
function formWithout(field: string): Record<string, string> {
  return Object.fromEntries(Object.entries(VALID_FORM).filter(([key]) => key !== field));
}

async function send(body: unknown, address?: string) {
  const res = await POST(request(body, address));
  return { status: res.status, json: await res.json(), headers: res.headers };
}

beforeEach(async () => {
  // Fresh module per test, so the in-memory limit starts empty.
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  sendMock.mockReset();
  sendMock.mockResolvedValue({ data: { id: "test" }, error: null });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  ({ POST } = await import("./route"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("POST /api/contact: normal send", () => {
  it("sends exactly one mail and answers success", async () => {
    const res = await send(VALID_FORM, ADDRESS_A);

    expect(res.status).toBe(200);
    expect(res.json).toEqual({ success: true });
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock.mock.calls[0][0]).toMatchObject({
      to: "hi@appdaddystudios.com",
      replyTo: VALID_FORM.email,
    });
  });

  it("still sends when the hidden field is left out entirely", async () => {
    const res = await send(formWithout(HIDDEN_FIELD), ADDRESS_A);

    expect(res.status).toBe(200);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("treats a hidden field that holds only spaces as empty and sends", async () => {
    const res = await send({ ...VALID_FORM, [HIDDEN_FIELD]: "   " }, ADDRESS_A);

    expect(res.status).toBe(200);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/contact: hidden field filled", () => {
  it("sends no mail and answers exactly like a real success", async () => {
    const real = await send(VALID_FORM, ADDRESS_B);
    sendMock.mockClear();

    const bot = await send(
      { ...VALID_FORM, [HIDDEN_FIELD]: "https://spam.example" },
      ADDRESS_A,
    );

    expect(sendMock).not.toHaveBeenCalled();
    expect(bot.status).toBe(real.status);
    expect(bot.json).toEqual(real.json);
  });

  it("answers success even when the other fields are missing", async () => {
    const res = await send({ [HIDDEN_FIELD]: "x" }, ADDRESS_A);

    expect(res.status).toBe(200);
    expect(res.json).toEqual({ success: true });
    expect(sendMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/contact: required fields", () => {
  it.each(["name", "businessName", "email"])(
    "answers 400 when %s is missing",
    async (field) => {
      const res = await send(formWithout(field), ADDRESS_A);

      expect(res.status).toBe(400);
      expect(res.json).toEqual({ error: "Missing required fields." });
      expect(sendMock).not.toHaveBeenCalled();
    },
  );

  it("answers 400 when a required field is empty", async () => {
    const res = await send({ ...VALID_FORM, name: "" }, ADDRESS_A);

    expect(res.status).toBe(400);
    expect(res.json).toEqual({ error: "Missing required fields." });
    expect(sendMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/contact: limit on sends", () => {
  async function fillLimit(address?: string) {
    for (let i = 0; i < CONTACT_SEND_LIMIT; i++) {
      expect((await send(VALID_FORM, address)).status).toBe(200);
    }
  }

  it("refuses sends above the limit with 429 and sends no mail", async () => {
    await fillLimit(ADDRESS_A);

    const res = await send(VALID_FORM, ADDRESS_A);

    expect(res.status).toBe(429);
    expect(res.json.error).toMatch(/try again/i);
    expect(res.headers.get("retry-after")).toBe(String(CONTACT_WINDOW_MS / 1000));
    expect(sendMock).toHaveBeenCalledTimes(CONTACT_SEND_LIMIT);
  });

  it("does not hold up a send from another address", async () => {
    await fillLimit(ADDRESS_A);

    const res = await send(VALID_FORM, ADDRESS_B);

    expect(res.status).toBe(200);
    expect(sendMock).toHaveBeenCalledTimes(CONTACT_SEND_LIMIT + 1);
  });

  it("lets the first address send again after the window has passed", async () => {
    await fillLimit(ADDRESS_A);
    vi.setSystemTime(START.getTime() + CONTACT_WINDOW_MS - 1);
    expect((await send(VALID_FORM, ADDRESS_A)).status).toBe(429);

    vi.setSystemTime(START.getTime() + CONTACT_WINDOW_MS);
    const res = await send(VALID_FORM, ADDRESS_A);

    expect(res.status).toBe(200);
  });

  it("counts sends with the hidden field filled, so a flood still stops", async () => {
    const bot = { ...VALID_FORM, [HIDDEN_FIELD]: "x" };
    for (let i = 0; i < CONTACT_SEND_LIMIT; i++) await send(bot, ADDRESS_A);

    const res = await send(bot, ADDRESS_A);

    expect(res.status).toBe(429);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("limits requests without a client address together in one bucket", async () => {
    await fillLimit(undefined);

    const res = await send(VALID_FORM, undefined);
    const withAddress = await send(VALID_FORM, ADDRESS_A);

    expect(res.status).toBe(429);
    expect(withAddress.status).toBe(200);
  });
});

/** What resend 6.x hands back, without throwing, when it refuses a mail. */
const REFUSAL = {
  data: null,
  error: {
    name: "validation_error",
    statusCode: 422,
    message: `Invalid \`reply_to\` field: ${VALID_FORM.email}`,
  },
  headers: null,
};
const SEND_FAILED = { error: "Failed to send email." };

function loggedText(spy: unknown): string {
  return JSON.stringify(vi.mocked(spy as (...args: unknown[]) => void).mock.calls);
}

function sentSubject(): string {
  return sendMock.mock.calls[0][0].subject;
}

describe("POST /api/contact: Resend refuses the mail", () => {
  beforeEach(() => {
    sendMock.mockResolvedValue(REFUSAL);
  });

  it("answers with an error status, not success", async () => {
    const res = await send(VALID_FORM, ADDRESS_A);

    expect(res.status).toBe(500);
    expect(res.json).toEqual(SEND_FAILED);
  });

  it("gives the visitor nothing from inside Resend", async () => {
    const res = await send(VALID_FORM, ADDRESS_A);
    const answer = JSON.stringify(res.json);

    expect(answer).not.toContain(REFUSAL.error.name);
    expect(answer).not.toContain(REFUSAL.error.message);
    expect(answer).not.toContain("422");
  });

  it("logs one line that names the kind of error", async () => {
    await send(VALID_FORM, ADDRESS_A);

    expect(console.error).toHaveBeenCalledTimes(1);
    expect(console.warn).not.toHaveBeenCalled();
    expect(loggedText(console.error)).toContain("validation_error");
  });

  it("logs no visitor data, not even what Resend echoed back", async () => {
    await send({ ...VALID_FORM, phone: "555-0100" }, ADDRESS_A);
    const logged = loggedText(console.error);

    for (const value of [
      VALID_FORM.name,
      VALID_FORM.businessName,
      VALID_FORM.email,
      VALID_FORM.message,
      "555-0100",
      REFUSAL.error.message,
    ]) {
      expect(logged).not.toContain(value);
    }
  });

  it("counts a refused send toward the limit, like any send that passed the hidden field", async () => {
    for (let i = 0; i < CONTACT_SEND_LIMIT; i++) {
      expect((await send(VALID_FORM, ADDRESS_A)).status).toBe(500);
    }

    const res = await send(VALID_FORM, ADDRESS_A);

    expect(res.status).toBe(429);
    expect(sendMock).toHaveBeenCalledTimes(CONTACT_SEND_LIMIT);
  });
});

describe("POST /api/contact: Resend throws", () => {
  it("answers 500 with the same text as before", async () => {
    sendMock.mockRejectedValue(new Error("network down"));

    const res = await send(VALID_FORM, ADDRESS_A);

    expect(res.status).toBe(500);
    expect(res.json).toEqual(SEND_FAILED);
  });
});

describe("POST /api/contact: mail subject", () => {
  it("is exactly as today for an ordinary name and business", async () => {
    await send(VALID_FORM, ADDRESS_A);

    expect(sentSubject()).toBe("New inquiry from Jane Smith — Smith Roofing Co.");
  });

  it.each([
    ["LF", "\n"],
    ["CR", "\r"],
    ["CR LF", "\r\n"],
    ["a tab", "\t"],
    ["U+2028", "\u2028"],
    ["U+2029", "\u2029"],
  ])("is one line when the name and business hold %s", async (_label, control) => {
    await send(
      {
        ...VALID_FORM,
        name: `Jane${control}Bcc: victim@example.com`,
        businessName: `Smith${control}Roofing`,
      },
      ADDRESS_A,
    );

    expect(sentSubject()).toBe("New inquiry from Jane Bcc: victim@example.com — Smith Roofing");
  });

  it("cuts a long name and business, and the body keeps both in full", async () => {
    const name = "N".repeat(150);
    const businessName = "B".repeat(150);

    await send({ ...VALID_FORM, name, businessName }, ADDRESS_A);
    const mail = sendMock.mock.calls[0][0];

    expect(mail.subject).toBe(`New inquiry from ${"N".repeat(100)} — ${"B".repeat(100)}`);
    expect(mail.text).toContain(`Name: ${name}`);
    expect(mail.text).toContain(`Business: ${businessName}`);
  });

  it("leaves the body and reply-to as they were", async () => {
    const name = "Jane\nSmith";

    await send({ ...VALID_FORM, name }, ADDRESS_A);
    const mail = sendMock.mock.calls[0][0];

    expect(mail.text).toContain(`Name: ${name}`);
    expect(mail.replyTo).toBe(VALID_FORM.email);
  });

  it("accepts a name of one letter with spaces around it", async () => {
    const res = await send({ ...VALID_FORM, name: "  J  " }, ADDRESS_A);

    expect(res.status).toBe(200);
    expect(sentSubject()).toBe("New inquiry from J — Smith Roofing Co.");
  });
});

const MISSING_FIELDS = { error: "Missing required fields." };
const WRONG_ADDRESS = { error: "Check your email address." };

/** Everything the route logged, warnings and errors. */
function allLogged(): string {
  return loggedText(console.warn) + loggedText(console.error);
}

describe("POST /api/contact: a required field that shows nothing is missing", () => {
  const BLANKS: [string, string][] = [
    ["spaces", "   "],
    ["tabs", "\t\t"],
    ["line breaks", "\n\r\n\u2028"],
    ["zero-width spaces", "\u200b\u200b"],
  ];

  describe.each(["name", "businessName", "email"])("%s", (field) => {
    it.each(BLANKS)("of only %s gets the answer of a missing field", async (_label, blank) => {
      const res = await send({ ...VALID_FORM, [field]: blank }, ADDRESS_A);

      expect(res.status).toBe(400);
      expect(res.json).toEqual(MISSING_FIELDS);
      expect(sendMock).not.toHaveBeenCalled();
    });
  });

  it("answers the same when every field holds only spaces", async () => {
    const res = await send(
      { name: " ", businessName: " ", email: " ", phone: " ", message: " " },
      ADDRESS_A,
    );

    expect(res.status).toBe(400);
    expect(res.json).toEqual(MISSING_FIELDS);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it.each([
    ["phone", "  "],
    ["message", "\n\n"],
  ])("still sends when the optional %s shows nothing", async (field, blank) => {
    const res = await send({ ...VALID_FORM, [field]: blank }, ADDRESS_A);

    expect(res.status).toBe(200);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("names the missing field first when the address is wrong too", async () => {
    const res = await send({ ...VALID_FORM, name: " ", email: "jane" }, ADDRESS_A);

    expect(res.json).toEqual(MISSING_FIELDS);
  });
});

describe("POST /api/contact: the email address", () => {
  it.each([
    ["no @", "jane.example.com"],
    ["no dot in the domain", "jane@example"],
    ["a line break and a second header", "jane@example.com\r\nBcc: victim@example.com"],
    ["a line break at the end", "jane@example.com\n"],
    ["U+2028", "jane@example.com\u2028x"],
    ["a name and angle brackets", "Name <a@b.co>"],
    ["255 characters", `${"a".repeat(243)}@example.com`],
    ["a list instead of text", ["jane@example.com", "bob@example.com"]],
  ])("answers 400 and sends no mail for %s", async (_label, email) => {
    const res = await send({ ...VALID_FORM, email }, ADDRESS_A);

    expect(res.status).toBe(400);
    expect(res.json).toEqual(WRONG_ADDRESS);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it.each(["jane+site@example.com", "o'brien@mail.example.photography", "Jane@Example.com"])(
    "sends with %s as reply-to",
    async (email) => {
      const res = await send({ ...VALID_FORM, email }, ADDRESS_A);

      expect(res.status).toBe(200);
      expect(sendMock.mock.calls[0][0].replyTo).toBe(email);
    },
  );

  it("cuts spaces at the ends before the address goes into reply-to", async () => {
    const res = await send({ ...VALID_FORM, email: "  jane@example.com " }, ADDRESS_A);

    expect(res.status).toBe(200);
    expect(sendMock.mock.calls[0][0].replyTo).toBe("jane@example.com");
  });

  it("still answers a filled hidden field like a success, whatever the address", async () => {
    const res = await send({ ...VALID_FORM, email: "jane", [HIDDEN_FIELD]: "x" }, ADDRESS_A);

    expect(res.status).toBe(200);
    expect(res.json).toEqual({ success: true });
    expect(sendMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/contact: a form that is refused", () => {
  const REFUSED: [string, Record<string, string>][] = [
    ["a missing field", formWithout("name")],
    ["a field of only spaces", { ...VALID_FORM, name: "  " }],
    ["a wrong address", { ...VALID_FORM, email: "jane@secret" }],
  ];

  it.each(REFUSED)("counts %s toward the send limit", async (_label, form) => {
    for (let i = 0; i < CONTACT_SEND_LIMIT; i++) {
      expect((await send(form, ADDRESS_A)).status).toBe(400);
    }

    expect((await send(VALID_FORM, ADDRESS_A)).status).toBe(429);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it.each(REFUSED)("repeats nothing the visitor typed for %s", async (_label, form) => {
    const res = await send({ ...form, phone: "555-0100" }, ADDRESS_A);
    const said = JSON.stringify(res.json) + allLogged();

    expect(res.status).toBe(400);
    for (const typed of ["Jane", "Roofing", "smithroofing", "secret", "need an app", "555-0100"]) {
      expect(said).not.toContain(typed);
    }
  });
});

describe("POST /api/contact: the whole mail", () => {
  it("is exactly as before for a normal form", async () => {
    await send({ ...VALID_FORM, phone: "555-0100" }, ADDRESS_A);

    expect(sendMock.mock.calls).toEqual([
      [
        {
          from: "App Daddy Studios <noreply@appdaddystudios.com>",
          to: "hi@appdaddystudios.com",
          replyTo: "jane@smithroofing.example",
          subject: "New inquiry from Jane Smith — Smith Roofing Co.",
          text: [
            "New contact form submission from appdaddystudios.com",
            "",
            "Name: Jane Smith",
            "Business: Smith Roofing Co.",
            "Email: jane@smithroofing.example",
            "Phone: 555-0100",
            "",
            "Message:",
            "We need an app.",
          ].join("\n"),
        },
      ],
    ]);
  });
});
