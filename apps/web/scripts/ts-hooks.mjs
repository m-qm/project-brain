/**
 * Lets `node --experimental-strip-types --test` import our TypeScript files.
 *
 * The web app imports without a file extension (`./chat-store`), which the
 * bundler resolves and plain Node does not. This hook adds `.ts`/`.tsx` when a
 * relative specifier has no extension, so the tests run on Node alone, with no
 * test framework installed.
 */
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^\.{1,2}\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
      const url = new URL(specifier, context.parentURL);
      for (const ext of [".ts", ".tsx"]) {
        if (existsSync(fileURLToPath(url) + ext)) return nextResolve(specifier + ext, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
