import { telegramInbound, sendTelegramText } from "@/lib/telegram-onboarding";
import { readTelegramChat, replyToTelegramLead, writeTelegramChat } from "@/lib/telegram-chat";
import { notifyNewChat } from "@/lib/whatsapp-onboarding";

export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (secret && req.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return new Response("forbidden", { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: true });
  }

  const inbound = telegramInbound(body);
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!inbound || !token) return Response.json({ ok: true });

  const previous = await readTelegramChat(inbound.from);
  const turn = await replyToTelegramLead(previous, {
    from: inbound.from,
    text: inbound.text,
    localeHint: inbound.localeHint,
  });
  await writeTelegramChat(turn.chat, { profileName: inbound.profileName, username: inbound.username });
  await sendTelegramText(token, inbound.from, turn.reply).catch((error) => {
    console.error("[telegram] send failed", inbound.from, String(error).slice(0, 300));
  });

  // A new conversation reaches the operator even when the person gives no field at all.
  if (!previous) {
    await notifyNewChat({
      channel: "telegram",
      from: inbound.from,
      profileName: inbound.profileName,
      username: inbound.username,
      text: inbound.text,
    }).catch((error) => {
      console.error("[telegram] new-chat alert failed", String(error).slice(0, 300));
      return false;
    });
  }

  return Response.json({ ok: true });
}
