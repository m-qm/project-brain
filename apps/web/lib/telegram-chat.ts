/**
 * Telegram transport for the shared chat engine.
 * The behaviour lives in `lead-chat.ts`; this file only fixes the channel.
 */
import { readChat, replyToLead, writeChat, type LeadChat } from "./lead-chat";

export type TelegramChat = LeadChat;

export async function readTelegramChat(from: string): Promise<TelegramChat | null> {
  return readChat("telegram", from);
}

export async function writeTelegramChat(chat: TelegramChat): Promise<void> {
  await writeChat({ ...chat, channel: "telegram" });
}

export async function replyToTelegramLead(
  chat: TelegramChat | null,
  input: { from: string; text: string; localeHint?: "en" | "es" },
): Promise<{ chat: TelegramChat; reply: string }> {
  return replyToLead(chat, { ...input, channel: "telegram" });
}
