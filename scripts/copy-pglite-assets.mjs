#!/usr/bin/env node
import { copyFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = join(root, "node_modules", "@electric-sql", "pglite", "dist");
const outputDir = join(root, ".vercel", "output", "functions", "__server.func", "_libs");

for (const asset of ["initdb.wasm", "pglite.data", "pglite.wasm"]) {
  await copyFile(join(sourceDir, asset), join(outputDir, asset));
}
