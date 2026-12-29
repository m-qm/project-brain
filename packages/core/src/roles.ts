/**
 * Who can do what with a brain.
 *
 * Three roles, smallest set that covers the job:
 *
 *   reader  searches and reads
 *   editor  also proposes a draft, and rewording one
 *   owner   also confirms or rejects a draft, and changes this table
 *
 * The table lives in the brain (`brain/access.md`), versioned in git, so a
 * change of access is a commit someone can review and revert. An identity is
 * whatever the transport can vouch for, as `scheme:value`: `telegram:601334941`,
 * `web:hello@example.com`, `mcp:local`.
 *
 * Two defaults, both deliberate:
 * - no row, or no identity, is a reader. Access is never granted by omission.
 * - no table at all means the person who started the process is the only owner,
 *   so a brain on one machine keeps working without a table.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export const ROLES = ["reader", "editor", "owner"] as const;
export type Role = (typeof ROLES)[number];

/** Where the table lives, repo-relative. */
export const ROLES_FILE = "brain/access.md";

/**
 * The shape to copy from. A brain in a public repository keeps the real table
 * out of git and this file in it; a private client brain can version the real
 * table instead.
 */
export const ROLES_EXAMPLE_FILE = "brain/access.example.md";

/** Identity of the process that runs the server when the transport says nothing. */
export const LOCAL_IDENTITY = "mcp:local";

const IDENTITY_RE = /^[a-z][a-z0-9+.-]*:\S{1,120}$/;

export type RoleRow = {
  identity: string;
  role: Role;
  note: string;
};

export type RoleProblem = { line: number; message: string };

export type RoleTable = {
  /** Repo-relative path of the table. */
  path: string;
  rows: RoleRow[];
  problems: RoleProblem[];
};

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/** True for an identity shaped `scheme:value`. */
export function isIdentity(value: string): boolean {
  return IDENTITY_RE.test(value.trim());
}

const HEADER_RE = /^\|\s*identity\s*\|/i;
const SEPARATOR_RE = /^\|?[\s:-]+\|[\s:|-]*$/;

/** Read the table out of markdown. Anything outside the first identity table is ignored. */
export function parseRoleTable(text: string): { rows: RoleRow[]; problems: RoleProblem[] } {
  const lines = text.split(/\r?\n/);
  const rows: RoleRow[] = [];
  const problems: RoleProblem[] = [];
  const seen = new Set<string>();
  let inTable = false;

  lines.forEach((line, index) => {
    const at = index + 1;
    if (!inTable) {
      if (HEADER_RE.test(line.trim())) inTable = true;
      return;
    }
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) {
      inTable = false;
      return;
    }
    if (SEPARATOR_RE.test(trimmed)) return;

    const cells = trimmed
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
    const [identity = "", role = "", note = ""] = cells;
    if (!identity) {
      problems.push({ line: at, message: "row has no identity" });
      return;
    }
    if (!isIdentity(identity)) {
      problems.push({ line: at, message: `identity \`${identity}\` must look like telegram:601334941` });
      return;
    }
    if (!isRole(role)) {
      problems.push({ line: at, message: `role \`${role}\` must be one of ${ROLES.join(", ")}` });
      return;
    }
    if (seen.has(identity)) {
      problems.push({ line: at, message: `${identity} appears twice; the first row wins` });
      return;
    }
    seen.add(identity);
    rows.push({ identity, role, note });
  });

  return { rows, problems };
}

/** The canonical file, so a tool that changes one row rewrites it in one shape. */
export function renderRoleTable(rows: RoleRow[]): string {
  const width = Math.max("identity".length, ...rows.map((row) => row.identity.length));
  const roleWidth = Math.max("role".length, ...rows.map((row) => row.role.length));
  const pad = (value: string, size: number) => value.padEnd(size, " ");
  return [
    "# Who can do what",
    "",
    "Roles for this brain. In a private brain this file is versioned in git, so a change here is a commit someone reviews;",
    "in a brain in a public repository it stays on the machine (copy access.example.md) because the ids are real people.",
    "",
    "* `reader` searches and reads.",
    "* `editor` also proposes a draft, and rewording one.",
    "* `owner` also confirms or rejects a draft, and changes this table.",
    "",
    "No row, or no identity, is a reader. Never grant access by leaving a row out.",
    "",
    `| ${pad("identity", width)} | ${pad("role", roleWidth)} | note |`,
    `| ${"-".repeat(width)} | ${"-".repeat(roleWidth)} | ---- |`,
    ...rows.map((row) => `| ${pad(row.identity, width)} | ${pad(row.role, roleWidth)} | ${row.note} |`),
    "",
  ].join("\n");
}

/** The table on disk, or null when the brain has none. */
export async function readRoleTable(dir: string): Promise<RoleTable | null> {
  let text: string;
  try {
    text = await readFile(join(dir, ROLES_FILE), "utf8");
  } catch {
    return null;
  }
  const parsed = parseRoleTable(text);
  return { path: ROLES_FILE, rows: parsed.rows, problems: parsed.problems };
}

export type ResolvedRole = {
  identity: string;
  role: Role;
  /** Where the role came from: the table, or the process default. */
  source: "table" | "default";
};

/**
 * The role of one identity. `processIdentity` is the person who started the
 * server: with no table, they are the only owner.
 */
export function resolveRole(
  table: RoleTable | null,
  identity: string,
  processIdentity: string,
): ResolvedRole {
  const who = identity.trim();
  if (table) {
    const row = table.rows.find((item) => item.identity === who);
    return { identity: who, role: row?.role ?? "reader", source: "table" };
  }
  const owner = who === processIdentity;
  return { identity: who, role: owner ? "owner" : "reader", source: "default" };
}

export function canPropose(role: Role): boolean {
  return role === "editor" || role === "owner";
}

export function canConfirm(role: Role): boolean {
  return role === "owner";
}

export function canManageRoles(role: Role): boolean {
  return role === "owner";
}

export type SetRoleInput = {
  identity: string;
  role?: Role;
  note?: string;
  remove?: boolean;
  now?: Date;
};

/**
 * Add, change or remove one row. Never leaves the brain without an owner: a
 * table with no owner is a brain nobody can confirm a fact in.
 */
export function applyRoleChange(
  rows: RoleRow[],
  input: SetRoleInput,
): { rows: RoleRow[]; changed: boolean } | { error: string } {
  const identity = input.identity.trim();
  if (!isIdentity(identity)) {
    return { error: `identity \`${identity}\` must look like telegram:601334941 or web:someone@example.com` };
  }
  const existing = rows.find((row) => row.identity === identity);

  if (input.remove) {
    if (!existing) return { error: `${identity} has no row.` };
    const next = rows.filter((row) => row.identity !== identity);
    if (!next.some((row) => row.role === "owner")) {
      return { error: "That would leave the brain with no owner. Give someone else the owner role first." };
    }
    return { rows: next, changed: true };
  }

  if (!input.role || !isRole(input.role)) {
    return { error: `role must be one of ${ROLES.join(", ")}` };
  }

  if (existing) {
    if (existing.role === input.role && (input.note === undefined || input.note === existing.note)) {
      return { rows, changed: false };
    }
    const next = rows.map((row) =>
      row.identity === identity
        ? { identity, role: input.role as Role, note: input.note ?? row.note }
        : row,
    );
    if (!next.some((row) => row.role === "owner")) {
      return { error: "That would leave the brain with no owner. Give someone else the owner role first." };
    }
    return { rows: next, changed: true };
  }

  return {
    rows: [...rows, { identity, role: input.role, note: input.note ?? "" }],
    changed: true,
  };
}

/** Write the table back. Creates `brain/` when it is missing, never deletes the file. */
export async function writeRoleTable(dir: string, rows: RoleRow[]): Promise<void> {
  const target = resolve(dir, ROLES_FILE);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, renderRoleTable(rows), "utf8");
}
