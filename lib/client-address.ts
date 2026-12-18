/** Shared bucket for requests that carry no client address header. */
export const UNKNOWN_CLIENT = "unknown";

/**
 * The visitor's address as Vercel passes it. Vercel overwrites
 * x-forwarded-for with the client's public IP, so a visitor cannot spoof it;
 * x-real-ip holds the same value. Without either, all such requests share
 * one bucket, so they are still limited together.
 */
export function clientAddress(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;

  const real = headers.get("x-real-ip")?.trim();
  return real || UNKNOWN_CLIENT;
}
