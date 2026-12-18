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

  it.each([
    ["only spaces", "   "],
    ["only line breaks", "\n\r\n"],
  ])("still sends, as today, when the name holds %s", async (_label, name) => {
    const res = await send({ ...VALID_FORM, name }, ADDRESS_A);

    expect(res.status).toBe(200);
    expect(sentSubject()).toBe("New inquiry from  — Smith Roofing Co.");
  });
});
