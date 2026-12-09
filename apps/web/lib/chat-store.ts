/**
 * Where a chat lives between two messages.
 *
 * The bot is stateless: every webhook delivery is a fresh function call. A chat
 * that lasts more than one round therefore needs somewhere to keep the
 * transcript and the answers already collected.
 *
 * Two backends, picked at runtime:
 * - Upstash / Vercel KV over its REST API when KV_REST_API_URL and
 *   KV_REST_API_TOKEN are set. This is the one that survives a deploy and is
 *   shared by every instance.
 * - A JSON file otherwise, which is what the Telegram bot used until now. It is
 *   fine on a laptop and useless on Vercel, where /tmp is per instance.
 *
 * No new dependency: the KV backend is two fetch calls.
 */

export type ChatStore = {
  read(key: string): Promise<string | null>;
  write(key: string, value: string, ttlSeconds?: number): Promise<void>;
};

const KEY_PREFIX = "agentkbase:chat:";
const CHAT_TTL_SECONDS = 60 * 60 * 24 * 30;
const SEEN_TTL_SECONDS = 60 * 60 * 24 * 3;

function kvUrl(): string {
  return (process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL ?? "").trim().replace(/\/$/, "");
}

function kvToken(): string {
  return (process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN ?? "").trim();
}

export function kvConfigured(): boolean {
  return Boolean(kvUrl() && kvToken());
}

function fullKey(key: string): string {
  return key.startsWith(KEY_PREFIX) ? key : `${KEY_PREFIX}${key}`;
}

export function kvStore(url = kvUrl(), token = kvToken()): ChatStore {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    async read(key) {
      const response = await fetch(`${url}/get/${encodeURIComponent(fullKey(key))}`, { headers, cache: "no-store" });
      if (!response.ok) return null;
      const body = (await response.json().catch(() => null)) as { result?: string | null } | null;
      return body?.result ?? null;
    },
    async write(key, value, ttlSeconds = CHAT_TTL_SECONDS) {
      const query = ttlSeconds > 0 ? `?EX=${Math.round(ttlSeconds)}` : "";
      await fetch(`${url}/set/${encodeURIComponent(fullKey(key))}${query}`, {
        method: "POST",
        headers,
        body: value,
        cache: "no-store",
      });
    },
  };
}

export function fileStore(dir: string): ChatStore {
  return {
    async read(key) {
      try {
        const { readFile } = await import("node:fs/promises");
        return await readFile(pathFor(dir, key), "utf8");
      } catch {
        return null;
      }
    },
    async write(key, value) {
      const { mkdir, writeFile } = await import("node:fs/promises");
      const file = pathFor(dir, key);
      await mkdir(dir, { recursive: true });
      await writeFile(file, value);
    },
  };
}

/** Only used by tests. */
export function memoryStore(initial: Record<string, string> = {}): ChatStore {
  const all = new Map(Object.entries(initial));
  return {
    async read(key) {
      return all.get(fullKey(key)) ?? null;
    },
    async write(key, value) {
      all.set(fullKey(key), value);
    },
  };
}

function pathFor(dir: string, key: string): string {
  const safe = fullKey(key).replace(/[^a-zA-Z0-9._-]/g, "_");
  return `${dir.replace(/\/$/, "")}/${safe}.json`;
}

/** The store this deployment should use. */
export function chatStore(channel: "telegram" | "whatsapp" = "whatsapp"): ChatStore {
  if (kvConfigured()) return kvStore();
  const dir =
    channel === "telegram"
      ? process.env.TELEGRAM_ONBOARDING_DIR || "/tmp/agentkbase-telegram"
      : process.env.WHATSAPP_ONBOARDING_DIR || "/tmp/agentkbase-whatsapp";
  return fileStore(dir);
}

/**
 * Meta and Telegram both retry a delivery when the reply is slow. Without this,
 * one message from a person can produce two or three replies.
 *
 * Best effort: two deliveries of the same id landing in the same second can both
 * pass. A duplicate reply is better than a dropped one, so the check never
 * blocks on a store that is down.
 */
export async function firstTime(
  key: string,
  store: ChatStore = chatStore(),
  ttlSeconds = SEEN_TTL_SECONDS,
): Promise<boolean> {
  const seen = await store.read(key).catch(() => null);
  if (seen) return false;
  await store.write(key, "1", ttlSeconds).catch(() => undefined);
  return true;
}

export function chatKey(channel: "telegram" | "whatsapp", from: string): string {
  return `${channel}:chat:${from}`;
}

export function seenKey(channel: "telegram" | "whatsapp", messageId: string): string {
  return `${channel}:seen:${messageId}`;
}

export const TTL = { chat: CHAT_TTL_SECONDS, seen: SEEN_TTL_SECONDS };
