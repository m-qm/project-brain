import { tokenize } from "./query-rewrite.js";

export type Bm25Doc = { id: string; text: string; boost?: number };
export type Bm25Hit = { id: string; score: number; matched: string[] };

const K1 = 1.2;
const B = 0.75;

export type Bm25Index = {
  score(terms: string[], expansions?: string[], expansionWeight?: number): Bm25Hit[];
};

/** Small in-memory BM25. Rebuilt per search; brains are tens of files, so no cache is needed yet. */
export function buildBm25(docs: Bm25Doc[]): Bm25Index {
  const tokens = docs.map((d) => tokenize(d.text));
  const tf = tokens.map((ts) => {
    const m = new Map<string, number>();
    for (const t of ts) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  });
  const df = new Map<string, number>();
  for (const m of tf) for (const t of m.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const n = docs.length;
  const avg = n === 0 ? 0 : tokens.reduce((s, t) => s + t.length, 0) / n;

  const idf = (t: string) => {
    const d = df.get(t) ?? 0;
    return Math.log(1 + (n - d + 0.5) / (d + 0.5));
  };

  return {
    score(terms, expansions = [], expansionWeight = 0.4) {
      const weighted: Array<[string, number]> = [
        ...terms.map((t): [string, number] => [t, 1]),
        ...expansions.map((t): [string, number] => [t, expansionWeight]),
      ];
      const hits: Bm25Hit[] = [];
      for (let i = 0; i < docs.length; i++) {
        let score = 0;
        const matched: string[] = [];
        const len = tokens[i].length || 1;
        for (const [t, w] of weighted) {
          const f = tf[i].get(t) ?? 0;
          if (f === 0) continue;
          matched.push(t);
          score += w * idf(t) * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * len) / (avg || 1))));
        }
        if (score > 0) hits.push({ id: docs[i].id, score: score * (docs[i].boost ?? 1), matched });
      }
      hits.sort((a, b) => b.score - a.score);
      return hits;
    },
  };
}
