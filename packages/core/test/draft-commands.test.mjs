import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDraftCommand, draftCommandHelp, unknownPositionReply } from "../dist/draft-commands.js";

test("the five commands, in the owner's words", () => {
  assert.deepEqual(parseDraftCommand("borradores"), { kind: "list" });
  assert.deepEqual(parseDraftCommand("Borradores."), { kind: "list" });
  assert.deepEqual(parseDraftCommand("  borradores  "), { kind: "list" });
  assert.deepEqual(parseDraftCommand("ver 3"), { kind: "show", position: 3 });
  assert.deepEqual(parseDraftCommand("ver 3."), { kind: "show", position: 3 });
  assert.deepEqual(parseDraftCommand("ok 12"), { kind: "confirm", position: 12 });
  assert.deepEqual(parseDraftCommand("OK 1"), { kind: "confirm", position: 1 });
  assert.deepEqual(parseDraftCommand("no 2"), { kind: "reject", position: 2 });
  assert.deepEqual(parseDraftCommand("cambia 2 el estudio cuesta 180 euros"), {
    kind: "reword",
    position: 2,
    text: "el estudio cuesta 180 euros",
  });
});

test("a new wording keeps its punctuation and drops a wrapping quote", () => {
  const command = parseDraftCommand('cambia 4 "El estudio cuesta 180 €, IVA aparte."');
  assert.equal(command.kind, "reword");
  assert.equal(command.text, "El estudio cuesta 180 €, IVA aparte.");
});

test("words after the number do not change which draft it is", () => {
  assert.deepEqual(parseDraftCommand("ok 3 por favor"), { kind: "confirm", position: 3 });
});

test("conversation is not a command", () => {
  for (const text of [
    "hola",
    "no tengo precio para eso",
    "ver la web",
    "ok",
    "no",
    "cambia el precio cuando quieras",
    "¿cuánto cuesta el estudio?",
    "",
  ]) {
    assert.equal(parseDraftCommand(text), null, `"${text}" must reach the chat, not the commands`);
  }
});

test("a malformed command says so instead of guessing", () => {
  assert.deepEqual(parseDraftCommand("cambia 2"), { kind: "invalid", reason: "missing_text" });
  assert.deepEqual(parseDraftCommand("cambia 2   "), { kind: "invalid", reason: "missing_text" });
  assert.deepEqual(parseDraftCommand("ver 0"), { kind: "invalid", reason: "bad_position" });
  assert.deepEqual(parseDraftCommand("ok 250"), { kind: "invalid", reason: "bad_position" });
});

test("the short help names every command", () => {
  const es = draftCommandHelp("es");
  for (const piece of ["borradores", "ver N", "ok N", "no N", "cambia N"]) {
    assert.match(es, new RegExp(piece.replace(" ", "\\s")));
  }
  assert.match(draftCommandHelp("en"), /Commands:/);
  assert.match(unknownPositionReply("es"), /borradores/);
});
