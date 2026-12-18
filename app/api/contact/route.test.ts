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
