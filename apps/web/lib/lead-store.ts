/**
 * Leads and chat state, in Redis over the Upstash REST API.
 *
 * No SDK on purpose: the project builds from a frozen lockfile, and a new package
 * without a regenerated lockfile breaks the deploy. Two env vars, one fetch.
 * The names differ between the Marketplace integration and a hand-made Upstash
 * database, so both pairs are accepted.
 */

const LEAD_INDEX = "leads:indice";

export type LeadTranscriptEntry = { who: "lead" | "bot"; text: string; at: string };

export type LeadResearch = {
  estado: "pendiente" | "hecha" | "sinWeb" | "fallida";
  cuando?: string;
  urlConsultada?: string;
  queHacen?: string;
  webPropia?: "dominio propio" | "perfil social" | "en construccion" | "no responde";
  plataforma?: string;
  idioma?: string;
  tamanoSegunSuWeb?: string;
  notas?: string[];
};

export type LeadRecord = {
  leadId: string;
  channel: string;
  channelUserId: string;
  username?: string;
  profileName?: string;
  locale?: string;
  name?: string;
  company?: string;
  companySource?: "escrita" | "deducida";
  website?: string;
  websiteNormalized?: string;
  email?: string;
  phone?: string;
  summary?: string;
  firstMessage?: string;
  transcript?: LeadTranscriptEntry[];
  status?: "conversacion" | "contactable" | "completo";
  firstSeenAt?: string;
  lastSeenAt?: string;
  notifiedAt?: string;
  leadEmailSentAt?: string;
  research?: LeadResearch;
  /** The chat state the bot reads back on every message. */
  chat?: unknown;
};

function storeUrl(): string {
  const raw = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL ?? "";
  return raw.trim().replace(/\/+$/, "");
}

function storeToken(): string {
  return (process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN ?? "").trim();
}

/** False before the store is connected, so callers can fall back instead of crashing. */
export function leadStoreConfigured(): boolean {
  return Boolean(storeUrl() && storeToken());
}

async function command(parts: (string | number)[]): Promise<unknown> {
  const url = storeUrl();
  const token = storeToken();
  if (!url || !token) throw new Error("Lead store is not configured.");
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(parts.map((part) => String(part))),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Lead store failed (${response.status}).`);
  const body = (await response.json().catch(() => null)) as { result?: unknown } | null;
  return body?.result ?? null;
}

async function getJson<T>(key: string): Promise<T | null> {
  const raw = await command(["GET", key]);
  if (typeof raw !== "string" || !raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function leadKey(channel: string, id: string): string {
  return `lead:${channel}:${id}`;
}

export async function readLead(key: string): Promise<LeadRecord | null> {
  return getJson<LeadRecord>(key);
}

export async function writeLead(record: LeadRecord): Promise<void> {
  await command(["SET", record.leadId, JSON.stringify(record)]);
}

export async function addToLeadIndex(leadId: string, at: number): Promise<void> {
  await command(["ZADD", LEAD_INDEX, at, leadId]);
}

/** Newest first. The index holds one member per lead, so a re-chat does not duplicate. */
export async function leadIndex(limit = 200): Promise<string[]> {
  const raw = await command(["ZREVRANGE", LEAD_INDEX, 0, Math.max(0, limit - 1)]);
  return Array.isArray(raw) ? raw.filter((value): value is string => typeof value === "string") : [];
}
