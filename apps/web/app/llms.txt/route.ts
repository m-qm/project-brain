import { readFileSync } from "node:fs";
import { join } from "node:path";

export const dynamic = "force-static";

/**
 * The manual for agents that operate a brain lives in `content/llms.txt`,
 * next to the rest of the copy, so it is edited as plain text and not as a
 * string literal. Read at build time (`force-static`).
 */
export function GET() {
  const body = readFileSync(join(process.cwd(), "content", "llms.txt"), "utf8");

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
