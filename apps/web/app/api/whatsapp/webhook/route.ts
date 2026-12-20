import { firstTime, seenKey } from "@/lib/chat-store";
import { inboundMessages } from "@/lib/whatsapp-onboarding";
import {
  readWhatsAppChat,
  replyToWhatsAppLead,
  sendWhatsAppText,
  signatureOk,
  writeWhatsAppChat,
} from "@/lib/whatsapp-chat";

/** The agent call takes a few seconds; WhatsApp gives up on a slow webhook and retries. */
export const maxDuration = 60;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  if (mode === "subscribe" && expected && token === expected && challenge) {
    return new Response(challenge, { status: 200 });
  }
  return new Response("forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!signatureOk(raw, req.headers.get("x-hub-signature-256"), process.env.WHATSAPP_APP_SECRET?.trim())) {
    return new Response("forbidden", { status: 403 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ ok: true });
  }

  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const messages = inboundMessages(body);
  if (!token || !phoneNumberId || !messages.length) {
    return Response.json({ ok: true });
  }

  for (const message of messages) {
    if (message.id && !(await firstTime(seenKey("whatsapp", message.id)))) continue;

    const previous = await readWhatsAppChat(message.from);
    const turn = await replyToWhatsAppLead(previous, { from: message.from, text: message.text });
    await writeWhatsAppChat(turn.chat);
    await sendWhatsAppText(token, phoneNumberId, message.from, turn.reply).catch(() => undefined);
  }

  return Response.json({ ok: true });
}
