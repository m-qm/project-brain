/**
 * Query rewrite: runs before the query reaches the index.
 * Deterministic by default (normalize, drop stopwords, expand synonyms).
 * An optional async rewriter (e.g. an LLM) can add terms; any failure falls back to the plain result.
 */

export type RewrittenQuery = {
  original: string;
  /** Normalized terms from the original query (what the user actually asked). */
  terms: string[];
  /** Extra terms added from synonyms or the optional rewriter. Weighted lower than `terms`. */
  expansions: string[];
  /** Synonyms per original term, used to tell whether a hit covers each term. */
  synonymsOf: Record<string, string[]>;
  /** "plain" when nothing was added or the rewriter failed. */
  source: "plain" | "synonyms" | "rewriter";
};

export type QueryRewriter = (query: string) => Promise<string[] | string>;

const STOP = new Set([
  "a", "an", "the", "of", "for", "to", "in", "on", "is", "are", "was", "were", "be", "do", "does", "did",
  "what", "how", "much", "many", "can", "we", "you", "your", "our", "it", "its", "this", "that", "with",
  "and", "or", "not", "about", "into", "when", "where", "which", "who", "why", "any", "all", "have", "has",
  "el", "la", "los", "las", "un", "una", "de", "del", "que", "como", "cuanto", "cuanta", "es", "en", "y", "o",
  "por", "para", "con", "se", "su", "sus", "lo", "al",
]);

/** Small EN/ES groups. Each group is treated as one meaning. Projects can add more in brain/synonyms.md. */
const BASE_SYNONYMS: string[][] = [
  ["price", "prices", "pricing", "cost", "costs", "fee", "fees", "precio", "precios", "coste", "costes", "tarifa", "cuesta"],
  ["customer", "customers", "client", "clients", "cliente", "clientes"],
  ["publish", "publishing", "post", "live", "publicar", "publica"],
  ["approve", "approval", "approved", "yes", "aprobar", "aprobacion"],
  ["remote", "hosted", "http", "streamable"],
  ["setup", "onboarding", "install", "installation", "instalacion"],
  ["limit", "limits", "restriction", "restrictions", "limite", "limites"],
  ["launch", "release", "lanzamiento", "lanzar"],
  ["monthly", "month", "mensual", "mes", "recurring", "retainer"],
  ["guess", "invent", "invented", "inventar", "adivinar"],
];

export function foldAccents(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** Lowercase, strip accents, split on non-alphanumerics, light plural stemming. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const m of foldAccents(text.toLowerCase()).matchAll(/[a-z0-9]+/g)) {
    out.push(stem(m[0]));
  }
  return out;
}

function stem(t: string): string {
  if (t.length > 4 && t.endsWith("ies")) return `${t.slice(0, -3)}y`;
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

function buildSynonymIndex(extra: string[][]): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const group of [...BASE_SYNONYMS, ...extra]) {
    const stems = [...new Set(group.flatMap((w) => tokenize(w)))];
    for (const s of stems) index.set(s, [...new Set([...(index.get(s) ?? []), ...stems])]);
  }
  return index;
}

/** Parse `brain/synonyms.md`: one group per bullet, words separated by commas. */
export function parseSynonymGroups(markdown: string): string[][] {
  const groups: string[][] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const m = line.match(/^\s*[-*]\s+(.+)$/);
    if (!m) continue;
    const words = m[1].split(",").map((w) => w.trim()).filter(Boolean);
    if (words.length >= 2) groups.push(words);
  }
  return groups;
}

export function rewriteQuery(query: string, opts: { synonyms?: string[][] } = {}): RewrittenQuery {
  const original = query.trim();
  // Stopwords are checked on the raw word: stemming first turns "does" into "doe" and misses the list.
  const raw = [...foldAccents(original.toLowerCase()).matchAll(/[a-z0-9]+/g)].map((m) => m[0]);
  const all = raw.map(stem);
  const terms = [...new Set(raw.filter((w) => !STOP.has(w) && w.length > 1).map(stem))];
  const effective = terms.length > 0 ? terms : [...new Set(all)];
  const index = buildSynonymIndex(opts.synonyms ?? []);
  const expansions: string[] = [];
  const synonymsOf: Record<string, string[]> = {};
  for (const t of effective) {
    synonymsOf[t] = (index.get(t) ?? []).filter((s) => s !== t);
    for (const s of synonymsOf[t]) {
      if (!effective.includes(s) && !expansions.includes(s)) expansions.push(s);
    }
  }
  return {
    original,
    terms: effective,
    expansions,
    synonymsOf,
    source: expansions.length > 0 ? "synonyms" : "plain",
  };
}

/** Same as rewriteQuery, plus an optional rewriter. A throwing or empty rewriter never breaks search. */
export async function rewriteQueryWith(
  query: string,
  rewriter?: QueryRewriter,
  opts: { synonyms?: string[][] } = {},
): Promise<RewrittenQuery> {
  const base = rewriteQuery(query, opts);
  if (!rewriter) return base;
  try {
    const raw = await rewriter(query);
    const extra = (Array.isArray(raw) ? raw.join(" ") : raw);
    const added = tokenize(extra).filter(
      (t) => !STOP.has(t) && t.length > 1 && !base.terms.includes(t) && !base.expansions.includes(t),
    );
    if (added.length === 0) return base;
    return { ...base, expansions: [...base.expansions, ...new Set(added)], source: "rewriter" };
  } catch {
    return base;
  }
}
