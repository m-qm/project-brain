/**
 * The draft commands, in the words the owner asked for (Dec 29 2026):
 *
 *   borradores              list the pending drafts, numbered
 *   ver N                   one draft in full: the proposed fact, the source
 *                           words and the file it came from
 *   ok N                    confirm: validate format and source, check the
 *                           clash with an earlier fact, and only then write
 *   no N                    drop the draft
 *   cambia N <texto nuevo>  replace the draft's wording and show it again,
 *                           without writing anything to brain/facts/
 *
 * Numbers refer to the last listing, so a new listing renumbers.
 *
 * Anything else is conversation, not a command: the parser returns null and the
 * chat answers it. A malformed command (a number where none belongs, or a
 * `cambia` with no text) returns `invalid` so the reply can be short and say
 * which commands exist.
 */

export type DraftCommand =
  | { kind: "list" }
  | { kind: "show"; position: number }
  | { kind: "confirm"; position: number }
  | { kind: "reject"; position: number }
  | { kind: "reword"; position: number; text: string }
  | { kind: "invalid"; reason: "missing_text" | "bad_position" };

export const DRAFT_COMMANDS_HELP = {
  es: "Comandos: borradores · ver N · ok N · no N · cambia N <texto nuevo>",
  en: "Commands: borradores · ver N · ok N · no N · cambia N <new wording>",
} as const;

export type DraftCommandLocale = keyof typeof DRAFT_COMMANDS_HELP;

const MAX_POSITION = 99;

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function position(value: string): number | null {
  const token = value.replace(/[.,;:!?]+$/, "");
  if (!/^\d{1,3}$/.test(token)) return null;
  const parsed = Number(token);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_POSITION) return null;
  return parsed;
}

function stripQuotes(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "“" && last === "”") || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1).trim();
    }
  }
  return trimmed;
}

/**
 * Parse one message. `null` means "not a command": answer it as conversation.
 */
export function parseDraftCommand(text: string): DraftCommand | null {
  const message = clean(text ?? "");
  if (!message) return null;

  if (/^borradores[.!]*$/i.test(message)) return { kind: "list" };

  const match = message.match(/^(ver|ok|no|cambia)[.!]?(?:\s+(.*))?$/i);
  if (!match) return null;

  const verb = match[1].toLowerCase();
  const rest = clean(match[2] ?? "");
  if (!rest) return null; // "ok", "no", "ver" alone are conversation

  const [head, ...tail] = rest.split(" ");
  const number = position(head);
  if (number === null) {
    // A number that cannot exist ("ver 0", "ok 250") is a malformed command;
    // a word after the verb ("no tengo precio", "ver la web") is conversation.
    if (/^\d{1,4}$/.test(head.replace(/[.,;:!?]+$/, ""))) {
      return { kind: "invalid", reason: "bad_position" };
    }
    return null;
  }

  if (verb === "cambia") {
    const replacement = stripQuotes(tail.join(" "));
    if (!replacement) return { kind: "invalid", reason: "missing_text" };
    return { kind: "reword", position: number, text: replacement };
  }

  // Words after the number ("ok 3 por favor") do not change which draft it is.

  if (verb === "ver") return { kind: "show", position: number };
  if (verb === "ok") return { kind: "confirm", position: number };
  return { kind: "reject", position: number };
}

/** Short reply for a malformed command: say what the commands are, nothing else. */
export function draftCommandHelp(locale: DraftCommandLocale = "es"): string {
  return DRAFT_COMMANDS_HELP[locale];
}

/**
 * Reply when the number is not in the last listing. A new listing renumbers, so
 * the only safe answer is to ask for one.
 */
export function unknownPositionReply(locale: DraftCommandLocale = "es"): string {
  return locale === "es"
    ? "Ese número no está en el último listado. Escribe borradores y vuelve a mirar."
    : "That number is not in the last listing. Send borradores and look again.";
}

/**
 * How a draft is shown, so every transport says the same thing. The marker a
 * person needs first is whether the brain could check the quote: a checked
 * draft is one whose words are in the file it names, and an unchecked one is a
 * price, a promise or a decision only a person can confirm. Neither skips the yes.
 */
export type DraftListEntry = {
  n: number;
  statement: string;
  checked: boolean;
  origin: string;
};

export type DraftDetailEntry = DraftListEntry & {
  id: string;
  quote: string;
  source: string;
  target: string;
};

const CONFIRM_MARKER = / ?\[(?:CONFIRM|CONFIRMAR)\]/gi;

function plain(statement: string): string {
  return statement.replace(CONFIRM_MARKER, "").replace(/\s{2,}/g, " ").trim();
}

function marker(checked: boolean, locale: DraftCommandLocale): string {
  if (locale === "es") return checked ? "[comprobado]" : "[sin comprobar]";
  return checked ? "[checked]" : "[not checked]";
}

/** "borradores": the numbered list a person answers with ok N / no N. */
export function draftListReply(entries: DraftListEntry[], locale: DraftCommandLocale = "es"): string {
  if (entries.length === 0) {
    return locale === "es" ? "No hay borradores pendientes." : "No drafts waiting.";
  }
  const head = locale === "es" ? `Borradores (${entries.length}):` : `Drafts (${entries.length}):`;
  const lines = entries.map(
    (entry) => `${entry.n}. ${marker(entry.checked, locale)} ${plain(entry.statement)}\n   ${locale === "es" ? "de" : "from"} ${entry.origin}`,
  );
  return [head, ...lines].join("\n");
}

/** "ver N": one draft in full, with the words it came from. */
export function draftDetailReply(entry: DraftDetailEntry, locale: DraftCommandLocale = "es"): string {
  const labels =
    locale === "es"
      ? { quote: "Cita", source: "Fuente", origin: "Origen", target: "Destino", id: "Id" }
      : { quote: "Quote", source: "Source", origin: "From", target: "Goes to", id: "Id" };
  return [
    `${entry.n}. ${marker(entry.checked, locale)} ${plain(entry.statement)}`,
    `${labels.quote}: "${entry.quote}"`,
    `${labels.source}: ${entry.source}`,
    `${labels.origin}: ${entry.origin}`,
    `${labels.target}: ${entry.target}`,
    `${labels.id}: ${entry.id}`,
  ].join("\n");
}
