import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { handle } from "../blocks/staging/index.js";
import { catalog, room, settings } from "../blocks/staging/fixtures.js";
import { ContractError } from "../contracts/envelope.js";
import { createBus } from "./bus.js";
import { createFileJournal, createMemoryJournal } from "./journal.js";

function command() {
  return {
    type: "command",
    clientId: "client-1",
    turn: 2,
    payload: { action: "add", object: "DESK-140", params: {}, source: "client" }
  };
}

function context() {
  return { room, scene: [], catalog, settings };
}

function busWith(journal, blocks = { staging: handle }, now = () => 1000) {
  return createBus({
    blocks,
    routes: { command: "staging" },
    journal,
    now
  });
}

test("команда проходит шину, журнал помнит вход и выход, повтор даёт тот же ответ", () => {
  const journal = createMemoryJournal();
  let tick = 0;
  const bus = busWith(journal, { staging: handle }, () => {
    tick += 1;
    return tick;
  });
  const input = command();
  const first = bus.send(input, context());
  const entries = journal.read("client-1");
  assert.equal(entries.length, 2);
  assert.equal(entries[0].dir, "in");
  assert.equal(entries[0].block, "staging");
  assert.equal(entries[0].t, 1);
  assert.deepEqual(entries[0].packet, input);
  assert.equal(entries[1].dir, "out");
  assert.equal(entries[1].block, "staging");
  assert.equal(entries[1].t, 2);
  assert.deepEqual(entries[1].packet, first[0]);

  const replayJournal = createMemoryJournal();
  const replay = busWith(replayJournal);
  const again = entries
    .filter((entry) => entry.dir === "in")
    .flatMap((entry) => replay.send(entry.packet, context()));
  assert.deepEqual(again, first);
});

test("шина отвергает выходной пакет с неверным payload", () => {
  const bus = busWith(createMemoryJournal(), {
    staging: () => [{ type: "checked", clientId: "client-1", turn: 2, payload: { sku: "X" } }]
  });
  assert.throws(() => bus.send(command(), context()), (error) => error instanceof ContractError);
});

test("файловый журнал пишет отдельный jsonl на клиента", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sos-journal-"));
  try {
    const journal = createFileJournal(dir);
    const bus = busWith(journal);
    const output = bus.send(command(), context());
    const entries = journal.read("client-1");
    assert.equal(entries.length, 2);
    assert.equal(entries[0].dir, "in");
    assert.deepEqual(entries[1].packet, output[0]);
    const replay = busWith(createMemoryJournal());
    const again = replay.send(entries[0].packet, context());
    assert.deepEqual(again, output);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
