import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

function clone(entry) {
  return structuredClone(entry);
}

export function createMemoryJournal() {
  const entries = [];
  return {
    record(entry) {
      entries.push(clone(entry));
    },
    read(clientId) {
      return entries
        .filter((entry) => entry.packet?.clientId === clientId)
        .map((entry) => clone(entry));
    }
  };
}

export function createFileJournal(dir) {
  mkdirSync(dir, { recursive: true });
  return {
    record(entry) {
      const file = path.join(dir, `${entry.packet.clientId}.jsonl`);
      appendFileSync(file, `${JSON.stringify(entry)}\n`, "utf8");
    },
    read(clientId) {
      const file = path.join(dir, `${clientId}.jsonl`);
      if (!existsSync(file)) return [];
      return readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line));
    }
  };
}
