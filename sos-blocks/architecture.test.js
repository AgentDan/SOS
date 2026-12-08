import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const blocksDir = path.join(root, "blocks");
const contractsDir = path.join(root, "contracts");
const busDir = path.join(root, "bus");

function walkJs(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJs(full, acc);
    else if (entry.name.endsWith(".js")) acc.push(full);
  }
  return acc;
}

function importSpecifiers(source) {
  const specs = [];
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) specs.push(match[1]);
  }
  return specs;
}

function isInside(file, dir) {
  const rel = path.relative(dir, file);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function forbiddenNode(spec) {
  const bare = spec.startsWith("node:") ? spec.slice(5) : spec;
  const top = bare.split("/")[0];
  return top === "fs" || top === "net" || top === "http" || top === "child_process";
}

function resolveSpecifier(fromFile, spec) {
  if (!spec.startsWith(".")) return null;
  return path.normalize(path.join(path.dirname(fromFile), spec));
}

test("блоки не импортируют шину, чужой блок и системные модули", () => {
  const problems = [];
  for (const file of walkJs(blocksDir)) {
    const fromBlock = path.relative(blocksDir, file).split(path.sep)[0];
    for (const spec of importSpecifiers(readFileSync(file, "utf8"))) {
      if (forbiddenNode(spec)) problems.push(`${file} импортирует ${spec}`);
      const resolved = resolveSpecifier(file, spec);
      if (!resolved) continue;
      if (isInside(resolved, busDir)) problems.push(`${file} импортирует шину ${spec}`);
      if (isInside(resolved, blocksDir)) {
        const toBlock = path.relative(blocksDir, resolved).split(path.sep)[0];
        if (toBlock !== fromBlock) problems.push(`${file} импортирует другой блок ${spec}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test("контракты остаются чистым кодом", () => {
  const problems = [];
  for (const file of walkJs(contractsDir)) {
    for (const spec of importSpecifiers(readFileSync(file, "utf8"))) {
      if (forbiddenNode(spec)) problems.push(`${file} импортирует ${spec}`);
      const resolved = resolveSpecifier(file, spec);
      if (!resolved) continue;
      if (isInside(resolved, busDir) || isInside(resolved, blocksDir)) {
        problems.push(`${file} импортирует ${spec}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});
