import { describe, it, expect } from "vitest";
import { UNKNOWN_CLIENT, clientAddress } from "./client-address";

describe("clientAddress", () => {
  it("reads the address Vercel puts in x-forwarded-for", () => {
    const headers = new Headers({ "x-forwarded-for": "203.0.113.5" });

    expect(clientAddress(headers)).toBe("203.0.113.5");
  });

  it("takes the first address when x-forwarded-for holds a list", () => {
    const headers = new Headers({ "x-forwarded-for": " 203.0.113.5 , 10.0.0.1" });

    expect(clientAddress(headers)).toBe("203.0.113.5");
  });

  it("falls back to x-real-ip", () => {
    const headers = new Headers({ "x-real-ip": "198.51.100.7" });

    expect(clientAddress(headers)).toBe("198.51.100.7");
  });

  it("returns the shared unknown bucket when no header is set", () => {
    expect(clientAddress(new Headers())).toBe(UNKNOWN_CLIENT);
  });

  it("returns the shared unknown bucket when the headers are blank", () => {
    const headers = new Headers({ "x-forwarded-for": " , ", "x-real-ip": "" });

    expect(clientAddress(headers)).toBe(UNKNOWN_CLIENT);
  });
});
