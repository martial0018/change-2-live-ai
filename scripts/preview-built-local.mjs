import { spawn } from "node:child_process";
import { access, copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = join(root, ".vercel", "output");
const serverEntry = join(output, "functions", "__server.func", "index.mjs");
const staticDirectory = join(output, "static");
const librariesDirectory = join(
  output,
  "functions",
  "__server.func",
  "_libs",
);
const srvxEntry = join(root, "node_modules", "srvx", "bin", "srvx.mjs");

await Promise.all([
  access(serverEntry),
  access(staticDirectory),
  access(srvxEntry),
]);

if (!process.env.DATABASE_URL?.trim()) {
  const pgliteDirectory = join(root, "node_modules", "@electric-sql", "pglite", "dist");
  await mkdir(librariesDirectory, { recursive: true });
  await Promise.all(
    ["pglite.data", "pglite.wasm", "initdb.wasm"].map((asset) =>
      copyFile(join(pgliteDirectory, asset), join(librariesDirectory, asset)),
    ),
  );
}

const child = spawn(
  process.execPath,
  [
    srvxEntry,
    "serve",
    "--prod",
    "--entry",
    serverEntry,
    "--static",
    staticDirectory,
    "--host",
    "0.0.0.0",
    "--port",
    process.env.PORT?.trim() || "8080",
  ],
  { cwd: root, env: process.env, stdio: "inherit" },
);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}

child.on("error", (error) => {
  console.error("[preview:built-local] Failed to start srvx:", error);
  process.exitCode = 1;
});

child.on("exit", (code, signal) => {
  process.exitCode = signal ? 1 : (code ?? 1);
});
