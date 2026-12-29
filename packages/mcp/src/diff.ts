/**
 * A small unified diff, so every write the MCP server makes can be reviewed as
 * text before and after it happens. No dependencies: the files this runs on are
 * markdown fact files, not repositories.
 */

const CONTEXT_LINES = 3;
const MAX_DIFF_LINES = 1500;

type Op = { type: "equal" | "delete" | "insert"; line: string };

function splitLines(text: string): string[] {
  if (!text) return [];
  const lines = text.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function lcsOps(before: string[], after: string[]): Op[] {
  const n = before.length;
  const m = after.length;
  const width = m + 1;
  // lcs[i][j] = length of the longest common subsequence of before[i:] and after[j:].
  const lcs = new Int32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * width + j] =
        before[i] === after[j]
          ? lcs[(i + 1) * width + j + 1] + 1
          : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    }
  }

  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      ops.push({ type: "equal", line: before[i] });
      i++;
      j++;
    } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
      ops.push({ type: "delete", line: before[i] });
      i++;
    } else {
      ops.push({ type: "insert", line: after[j] });
      j++;
    }
  }
  while (i < n) {
    ops.push({ type: "delete", line: before[i] });
    i++;
  }
  while (j < m) {
    ops.push({ type: "insert", line: after[j] });
    j++;
  }
  return ops;
}

/**
 * Unified diff between two texts. An empty string means nothing changed.
 * `oldLabel` / `newLabel` are the repo-relative paths shown in the header.
 */
function oldHeader(label: string): string {
  return label === "/dev/null" ? "--- /dev/null" : `--- a/${label}`;
}

function newHeader(label: string): string {
  return label === "/dev/null" ? "+++ /dev/null" : `+++ b/${label}`;
}

export function unifiedDiff(
  before: string,
  after: string,
  opts: { oldLabel: string; newLabel: string },
): string {
  const a = splitLines(before);
  const b = splitLines(after);
  if (before === after) return "";

  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) {
    return [
      oldHeader(opts.oldLabel),
      newHeader(opts.newLabel),
      `@@ whole file @@`,
      `- (${a.length} lines before)`,
      `+ (${b.length} lines after)`,
    ].join("\n");
  }

  const ops = lcsOps(a, b);
  const positions: { a: number; b: number }[] = [];
  let aLine = 1;
  let bLine = 1;
  for (const op of ops) {
    positions.push({ a: aLine, b: bLine });
    if (op.type === "equal") {
      aLine++;
      bLine++;
    } else if (op.type === "delete") {
      aLine++;
    } else {
      bLine++;
    }
  }

  const changed = ops.flatMap((op, index) => (op.type === "equal" ? [] : [index]));
  if (changed.length === 0) return "";

  const groups: { start: number; end: number }[] = [];
  for (const index of changed) {
    const last = groups[groups.length - 1];
    if (last && index - last.end <= CONTEXT_LINES * 2) last.end = index;
    else groups.push({ start: index, end: index });
  }

  const hunks: string[] = [];
  for (const group of groups) {
    const start = Math.max(0, group.start - CONTEXT_LINES);
    const end = Math.min(ops.length - 1, group.end + CONTEXT_LINES);
    const slice = ops.slice(start, end + 1);
    const aStart = positions[start].a;
    const bStart = positions[start].b;
    const aCount = slice.filter((op) => op.type !== "insert").length;
    const bCount = slice.filter((op) => op.type !== "delete").length;
    const body = slice.map((op) =>
      op.type === "equal" ? ` ${op.line}` : op.type === "delete" ? `-${op.line}` : `+${op.line}`,
    );
    hunks.push([`@@ -${aStart},${aCount} +${bStart},${bCount} @@`, ...body].join("\n"));
  }

  return [oldHeader(opts.oldLabel), newHeader(opts.newLabel), ...hunks].join("\n");
}
