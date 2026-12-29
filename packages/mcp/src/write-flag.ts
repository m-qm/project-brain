/**
 * Writing is off unless the person starting the server asks for it. Without the
 * flag the server is exactly what it was before: seven read-only tools, no
 * writes anywhere.
 *
 * On: `BRAIN_WRITE=1` (or `true`, `yes`, `on`), or the `--write` argument.
 * Off: everything else, including a typo in the flag.
 */
export function writeEnabled(
  env: NodeJS.ProcessEnv = process.env,
  argv: string[] = process.argv.slice(2),
): boolean {
  const flag = env.BRAIN_WRITE?.trim().toLowerCase();
  if (flag === "1" || flag === "true" || flag === "yes" || flag === "on") return true;
  return argv.some((arg) => arg === "--write" || arg === "--write=true");
}
