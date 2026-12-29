/**
 * The capture loop, without the automatic approval.
 *
 * The useful half of a capture loop is the classification: an agent that finds
 * something checks whether it can verify it before bothering anyone. Here that
 * is one function, and it writes nothing. A checked proposal is still a draft
 * in `brain/drafts/` and still waits for an owner's yes; the check only removes
 * the doubt about the quote.
 *
 * (The first version of this loop wrote verified facts straight into
 * `brain/facts/` and kept the rest in `brain/_inbox/`. That is gone: one door
 * into `brain/facts/`, and it is `brain_confirm_draft`.)
 */
import { quoteIsInSource, readFactSourceText, splitFactSource } from "./fact-format.js";

export type ProposalCheck =
  | { checked: true; file: string }
  | { checked: false; reason: "no-file" | "file-missing" | "quote-not-found"; message: string };

/**
 * Can the brain check this quote by itself?
 *
 * - `checked: true` when the source is a repo path and the quote is in that file.
 * - `no-file`: the source is a ref like `telegram:...`; no file to read.
 * - `file-missing`: the source names a path that is not there (yet).
 * - `quote-not-found`: the file is there and the words are not. That is a wrong
 *   quote, not a fact waiting for a person, so the caller should refuse it.
 */
export async function checkProposal(
  dir: string,
  input: { source: string; quote: string },
): Promise<ProposalCheck> {
  const source = (input.source ?? "").trim();
  const quote = (input.quote ?? "").trim();
  const { path } = splitFactSource(source);

  if (!path) {
    return {
      checked: false,
      reason: "no-file",
      message: `\`${source}\` is not a file, so nothing can check these words. Only a person can confirm them.`,
    };
  }

  const text = await readFactSourceText(dir, source);
  if (text === null) {
    return {
      checked: false,
      reason: "file-missing",
      message: `${path} does not exist, so the quote cannot be checked. Only a person can confirm it.`,
    };
  }

  if (!(await quoteIsInSource(dir, source, quote))) {
    return {
      checked: false,
      reason: "quote-not-found",
      message: `the quote is not in ${path}; cite the words that are.`,
    };
  }

  return { checked: true, file: path };
}
