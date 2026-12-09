/**
 * WhatsApp transport for the shared chat engine.
 *
 * Two things are WhatsApp's own and do not exist on Telegram:
 * - a text message can carry at most 4096 characters, so a long answer is sent
 *   as two or three messages split on paragraph breaks;
 * - a free-form reply is only allowed inside the 24 hour customer service
 *   window. Outside it Meta answers 131047 and the message is lost. We do not
 *   buy a template for that: the person writes to us, so the window is open.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { readChat, replyToLead, writeChat, type LeadChat } from "./lead-chat";

export type WhatsAppChat = LeadChat;

const MAX_TEXT = 3500;

export async function readWhatsAppChat(from: string): Promise<WhatsAppChat | null> {
  return readChat("whatsapp", from);
}

export async function writeWhatsAppChat(chat: WhatsAppChat): Promise<void> {
  await writeChat({ ...chat, channel: "whatsapp" });
}

export async function replyToWhatsAppLead(
  chat: WhatsAppChat | null,
  input: { from: string; text: string; localeHint?: "en" | "es" },
): Promise<{ chat: WhatsAppChat; reply: string }> {
  return replyToLead(chat, { ...input, channel: "whatsapp" });
}

/** Split on paragraph breaks first, then on spaces, so no word is cut in half. */
export function whatsappChunks(text: string, max = MAX_TEXT): string[] {
  const body = text.trim();
  if (!body) return [];
  if (body.length <= max) return [body];

  const chunks: string[] = [];
  let rest = body;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const cut = Math.max(window.lastIndexOf("\n\n"), window.lastIndexOf(". "), window.lastIndexOf(" "));
    const at = cut > max / 2 ? cut + 1 : max;
    chunks.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

export type SendResult = { ok: boolean; errorCode?: number };

export async function sendWhatsAppText(
  token: string,
  phoneNumberId: string,
  to: string,
  body: string,
  fetcher: typeof fetch = fetch,
): Promise<SendResult> {
  const chunks = whatsappChunks(body);
  if (!chunks.length) return { ok: false };

  for (const chunk of chunks) {
    const response = await fetcher(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { preview_url: false, body: chunk },
      }),
    }).catch(() => undefined);

    if (!response?.ok) {
      const detail = (await response?.json().catch(() => null)) as { error?: { code?: number } } | null;
      return { ok: false, errorCode: detail?.error?.code };
    }
  }
  return { ok: true };
}

/**
 * Meta signs the raw body with the app secret. Without this check anyone who
 * finds the URL can make the bot reply, and every reply costs money.
 *
 * In production a missing secret rejects the call: an unsigned webhook is not a
 * message from Meta. In development it is allowed so the route can be tried with
 * a local payload.
 */
export function signatureOk(raw: string, header: string | null, secret: string | undefined): boolean {
  if (!secret) return process.env.NODE_ENV !== "production";
  const given = (header ?? "").replace(/^sha256=/i, "").trim();
  if (!given) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest("hex");
  const a = Buffer.from(given, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
