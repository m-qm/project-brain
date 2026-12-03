export type GoldenQuery = {
  query: string;
  /** Any of these `path` or `path:line` keys counts as a correct hit. */
  expect: string[];
};

export type RetrievalMetrics = {
  queries: number;
  recallAt: Record<number, number>;
  mrr: number;
  misses: string[];
};

/** `search` returns ranked keys (`path:line`). Recall@k = share of queries with a correct key in the top k. */
export async function evalRetrieval(
  golden: GoldenQuery[],
  search: (query: string) => Promise<string[]> | string[],
  ks: number[] = [1, 3, 5],
): Promise<RetrievalMetrics> {
  const recall: Record<number, number> = Object.fromEntries(ks.map((k) => [k, 0]));
  let rr = 0;
  const misses: string[] = [];
  for (const g of golden) {
    const ranked = await search(g.query);
    const rank = ranked.findIndex((key) => g.expect.some((e) => key === e || key.startsWith(`${e}:`)));
    if (rank < 0) {
      misses.push(g.query);
      continue;
    }
    rr += 1 / (rank + 1);
    for (const k of ks) if (rank < k) recall[k] += 1;
  }
  const n = golden.length || 1;
  return {
    queries: golden.length,
    recallAt: Object.fromEntries(ks.map((k) => [k, recall[k] / n])),
    mrr: rr / n,
    misses,
  };
}
