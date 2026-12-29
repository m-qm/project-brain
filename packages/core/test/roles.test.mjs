import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ROLES_FILE,
  applyRoleChange,
  canConfirm,
  canManageRoles,
  canPropose,
  parseRoleTable,
  readRoleTable,
  renderRoleTable,
  resolveRole,
  writeRoleTable,
} from "../dist/roles.js";

const table = `# Who can do what

| identity           | role   | note     |
| ------------------ | ------ | -------- |
| telegram:601334941 | owner  | Mireia   |
| web:ana@example.com | editor | agency   |
| mcp:local          | reader | this Mac |
`;

test("the table parses rows, roles and notes", () => {
  const parsed = parseRoleTable(table);
  assert.deepEqual(parsed.problems, []);
  assert.deepEqual(parsed.rows, [
    { identity: "telegram:601334941", role: "owner", note: "Mireia" },
    { identity: "web:ana@example.com", role: "editor", note: "agency" },
    { identity: "mcp:local", role: "reader", note: "this Mac" },
  ]);
});

test("a broken row is reported, not guessed", () => {
  const parsed = parseRoleTable(`| identity | role | note |
| --- | --- | --- |
| Mireia | owner | no scheme |
| telegram:1 | king | not a role |
| telegram:2 | editor | |
| telegram:2 | owner | duplicate |
`);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].identity, "telegram:2");
  assert.equal(parsed.rows[0].role, "editor");
  assert.equal(parsed.problems.length, 3);
  assert.match(parsed.problems[0].message, /must look like/);
  assert.match(parsed.problems[1].message, /role/);
  assert.match(parsed.problems[2].message, /appears twice/);
});

test("what is rendered can be parsed again", async () => {
  const rows = [
    { identity: "telegram:601334941", role: "owner", note: "Mireia" },
    { identity: "web:ana@example.com", role: "editor", note: "" },
  ];
  const parsed = parseRoleTable(renderRoleTable(rows));
  assert.deepEqual(parsed.problems, []);
  assert.deepEqual(parsed.rows, rows);
});

test("no row, or no identity, is a reader", () => {
  const parsed = parseRoleTable(table);
  const asTable = { path: ROLES_FILE, ...parsed };
  assert.equal(resolveRole(asTable, "telegram:601334941", "mcp:local").role, "owner");
  assert.equal(resolveRole(asTable, "web:ana@example.com", "mcp:local").role, "editor");
  assert.equal(resolveRole(asTable, "telegram:999", "mcp:local").role, "reader");
  assert.equal(resolveRole(asTable, "", "mcp:local").role, "reader");
});

test("with no table, the process that started the server is the only owner", () => {
  assert.deepEqual(resolveRole(null, "mcp:local", "mcp:local"), {
    identity: "mcp:local",
    role: "owner",
    source: "default",
  });
  assert.equal(resolveRole(null, "telegram:601334941", "mcp:local").role, "reader");
});

test("the role decides what the tools allow", () => {
  assert.equal(canPropose("reader"), false);
  assert.equal(canPropose("editor"), true);
  assert.equal(canPropose("owner"), true);
  assert.equal(canConfirm("editor"), false);
  assert.equal(canConfirm("owner"), true);
  assert.equal(canManageRoles("owner"), true);
  assert.equal(canManageRoles("editor"), false);
});

test("a change cannot leave the brain with no owner", () => {
  const rows = [{ identity: "telegram:1", role: "owner", note: "" }];
  assert.deepEqual(applyRoleChange(rows, { identity: "telegram:1", remove: true }), {
    error: "That would leave the brain with no owner. Give someone else the owner role first.",
  });
  const demote = applyRoleChange(rows, { identity: "telegram:1", role: "reader" });
  assert.match(demote.error, /no owner/);

  const promoted = applyRoleChange(rows, { identity: "web:ana@example.com", role: "owner" });
  assert.equal(promoted.changed, true);
  const removed = applyRoleChange(promoted.rows, { identity: "telegram:1", remove: true });
  assert.equal(removed.changed, true);
  assert.deepEqual(removed.rows, [{ identity: "web:ana@example.com", role: "owner", note: "" }]);
});

test("a change that says nothing new writes nothing", () => {
  const rows = [{ identity: "telegram:1", role: "owner", note: "Mireia" }];
  const same = applyRoleChange(rows, { identity: "telegram:1", role: "owner", note: "Mireia" });
  assert.equal(same.changed, false);
  const renamed = applyRoleChange(rows, { identity: "telegram:1", role: "owner", note: "Mireia Q" });
  assert.equal(renamed.changed, true);
  assert.equal(renamed.rows[0].note, "Mireia Q");
});

test("a malformed identity is refused", () => {
  assert.match(applyRoleChange([], { identity: "Mireia", role: "owner" }).error, /must look like/);
  assert.match(applyRoleChange([], { identity: "telegram:1" }).error, /role must be one of/);
});

test("the example table this repo ships parses, and keeps the local machine an owner", async () => {
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  const parsed = parseRoleTable(await readFile(join(repo, "brain/access.example.md"), "utf8"));
  assert.deepEqual(parsed.problems, []);
  const owners = parsed.rows.filter((row) => row.role === "owner").map((row) => row.identity);
  assert.deepEqual(owners.sort(), ["mcp:local", "telegram:000000000"]);
  assert.ok(parsed.rows.some((row) => row.role === "editor"), "the example shows all three roles");
  for (const row of parsed.rows) {
    if (row.identity.startsWith("telegram:")) {
      assert.match(row.identity, /^telegram:0+$/, "the example must use a placeholder, never a real id");
    }
  }
});

test("the table round-trips through disk", async () => {
  const root = await mkdtemp(join(tmpdir(), "agentkbase-roles-"));
  assert.equal(await readRoleTable(root), null);
  await writeRoleTable(root, [{ identity: "telegram:1", role: "owner", note: "Mireia" }]);
  const read = await readRoleTable(root);
  assert.equal(read.rows.length, 1);
  assert.equal(read.path, ROLES_FILE);
  assert.match(await readFile(join(root, ROLES_FILE), "utf8"), /telegram:1/);

  await writeFile(join(root, ROLES_FILE), "not a table at all\n");
  const empty = await readRoleTable(root);
  assert.deepEqual(empty.rows, []);
});
