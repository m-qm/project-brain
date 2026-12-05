import { sendWaitlistEmail, waitlistResendKey, type WaitlistPayload } from "../../../lib/waitlist-notify";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Placeholder / example addresses that should not be stored. */
const BLOCKED_EMAILS = new Set([
  "you@company.com",
  "email@example.com",
  "name@company.com",
  "test@test.com",
  "user@example.com",
]);

const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_IP = 5;
const MAX_PER_EMAIL = 2;
const hits = new Map<string, number[]>();

/** Best-effort in-memory limit (per server instance). Returns true when over the limit. */
function overLimit(key: string, max: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= max) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (v.every((t) => now - t >= WINDOW_MS)) hits.delete(k);
  }
  return false;
}

export async function POST(req: Request) {
  let body: { email?: string; source?: string; website?: string };
  try {
    body = (await req.json()) as { email?: string; source?: string; website?: string };
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }

  // Honeypot: real users never fill this hidden field. Pretend success, send nothing.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return Response.json({ ok: true, stored: false, subscriberNotified: false });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (overLimit(`ip:${ip}`, MAX_PER_IP)) {
    return Response.json({ error: "Too many requests. Try again later." }, { status: 429 });
  }

  const email = body.email?.trim().toLowerCase() ?? "";
  if (!EMAIL_RE.test(email)) {
    return Response.json({ error: "Valid email required." }, { status: 400 });
  }
  if (BLOCKED_EMAILS.has(email) || email.endsWith("@example.com")) {
    return Response.json(
      { error: "Use your real work email, not the placeholder in the form." },
      { status: 400 },
    );
  }

  if (overLimit(`email:${email}`, MAX_PER_EMAIL)) {
    return Response.json({ error: "Too many requests. Try again later." }, { status: 429 });
  }

  const source = body.source?.trim().slice(0, 64) || "company-brain";

  const payload: WaitlistPayload = {
    email,
    source,
    product: source.startsWith("kit") ? "company-brain-kit" : "content-ads-workers",
    at: new Date().toISOString(),
  };

  if (!waitlistResendKey()) {
    return Response.json({ error: "Waitlist is not configured on this server." }, { status: 503 });
  }

  const result = await sendWaitlistEmail(payload);
  if (!result.ok) {
    const domainPending =
      result.detail?.includes("not verified") || result.detail?.includes("validation_error");
    return Response.json(
      {
        error: domainPending
          ? "Waitlist mail is not live yet (domain verification). Email hello@agentkbase.com and we will add you."
          : "Could not save your signup. Try again or email hello@agentkbase.com.",
      },
      { status: domainPending ? 503 : 502 },
    );
  }

  console.info("[waitlist] ok", payload.email, result.channel ?? "domain");

  return Response.json({
    ok: true,
    stored: true,
    subscriberNotified: result.subscriberNotified === true,
  });
}
