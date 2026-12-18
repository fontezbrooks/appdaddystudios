import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { clientAddress } from "@/lib/client-address";
import { cleanEmailAddress } from "@/lib/contact-email";
import {
  EMAIL_ADDRESS_ERROR,
  HIDDEN_FIELD,
  MISSING_FIELDS_ERROR,
  isBlank,
  isHiddenFieldFilled,
} from "@/lib/contact-form";
import { contactSubject } from "@/lib/contact-subject";
import { CONTACT_SEND_LIMIT, CONTACT_WINDOW_MS, createRateLimiter } from "@/lib/rate-limit";

// In memory: per server instance, and forgotten on a cold start.
const contactLimiter = createRateLimiter({ limit: CONTACT_SEND_LIMIT, windowMs: CONTACT_WINDOW_MS });

function tooManyRequests(retryAfterMs: number) {
  return NextResponse.json(
    { error: "You've sent several messages in a short time. Please try again in a few minutes." },
    { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } },
  );
}

function badRequest(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}

function sendFailed() {
  return NextResponse.json({ error: "Failed to send email." }, { status: 500 });
}

export async function POST(req: NextRequest) {
  const limit = contactLimiter.check(clientAddress(req.headers));
  if (!limit.allowed) {
    console.warn("Contact form: send limit reached, mail not sent.");
    return tooManyRequests(limit.retryAfterMs);
  }

  try {
    const body = await req.json();
    const { name, businessName, phone, email, message } = body;

    // Answer like a real success, so a script learns nothing.
    if (isHiddenFieldFilled(body[HIDDEN_FIELD])) {
      console.warn("Contact form: hidden field filled, mail not sent.");
      return NextResponse.json({ success: true });
    }

    if (isBlank(name) || isBlank(businessName) || isBlank(email)) {
      return badRequest(MISSING_FIELDS_ERROR);
    }

    const replyTo = cleanEmailAddress(email);
    if (!replyTo) return badRequest(EMAIL_ADDRESS_ERROR);

    const resend = new Resend(process.env.RESEND_API_KEY);

    // resend does not throw when it refuses a mail: it answers { data: null, error }.
    const { error } = await resend.emails.send({
      from: "App Daddy Studios <noreply@appdaddystudios.com>",
      to: "hi@appdaddystudios.com",
      replyTo,
      subject: contactSubject(String(name), String(businessName)),
      text: `
New contact form submission from appdaddystudios.com

Name: ${name}
Business: ${businessName}
Email: ${email}
Phone: ${phone || "Not provided"}

Message:
${message || "No message provided."}
      `.trim(),
    });

    // Only the kind of error: Resend's message can repeat what the visitor typed.
    if (error) {
      console.error(`Contact form: Resend refused the mail (${error.name}, status ${error.statusCode}).`);
      return sendFailed();
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Contact form error:", err);
    return sendFailed();
  }
}
