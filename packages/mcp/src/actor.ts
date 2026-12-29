/**
 * Who is calling.
 *
 * The identity comes from the process that started the server (`BRAIN_ACTOR`),
 * never from a tool argument: a model that could pass its own identity could
 * promote itself to owner. The transport that verified the person sets it, for
 * example `BRAIN_ACTOR=telegram:601334941`.
 *
 * A malformed value is used as-is instead of falling back to the local default,
 * so a typo makes the caller match no row (a reader) instead of quietly making
 * them the owner.
 */
import { LOCAL_IDENTITY } from "@agentkbase/core";

export function processIdentity(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.BRAIN_ACTOR?.trim();
  return raw ? raw : LOCAL_IDENTITY;
}
