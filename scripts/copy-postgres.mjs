#!/usr/bin/env node
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import pg from "pg";

const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
const libpqOptions = {
  sslmode: "PGSSLMODE",
  sslrootcert: "PGSSLROOTCERT",
  sslcert: "PGSSLCERT",
  sslkey: "PGSSLKEY",
  application_name: "PGAPPNAME",
  connect_timeout: "PGCONNECT_TIMEOUT",
  gssencmode: "PGGSSENCMODE",
  channel_binding: "PGCHANNELBINDING",
  target_session_attrs: "PGTARGETSESSIONATTRS",
};

function parseConnection(name) {
  const raw =
    process.env[name] ||
    (name === "SOURCE_DATABASE_URL" ? process.env.DATABASE_URL : undefined);
  if (!raw) {
    const alternative = name === "SOURCE_DATABASE_URL" ? " or DATABASE_URL" : "";
    throw new Error(`${name}${alternative} must be set in the environment.`);
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} must be a valid PostgreSQL connection URL.`);
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error(`${name} must use the postgres:// or postgresql:// scheme.`);
  }
  if (!url.hostname || !url.pathname || url.pathname === "/") {
    throw new Error(`${name} must include a host and database name.`);
  }

  return {
    raw,
    host: url.hostname.replace(/^\[|\]$/g, ""),
    port: url.port || "5432",
    database: decodeURIComponent(url.pathname.slice(1)),
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    params: url.searchParams,
  };
}

function libpqEnv(connection) {
  const env = { ...process.env };
  for (const key of [
    "DATABASE_URL",
    "SOURCE_DATABASE_URL",
    "TARGET_DATABASE_URL",
    "PGHOSTADDR",
    "PGSERVICE",
    "PGSERVICEFILE",
    "PGPASSFILE",
    "PGOPTIONS",
  ]) {
    delete env[key];
  }

  env.PGHOST = connection.host;
  env.PGPORT = connection.port;
  env.PGDATABASE = connection.database;
  env.PGUSER = connection.username;
  if (connection.password) env.PGPASSWORD = connection.password;
  else delete env.PGPASSWORD;
  for (const [parameter, variable] of Object.entries(libpqOptions)) {
    const value = connection.params.get(parameter);
    if (value) env[variable] = value;
  }
  return env;
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: "inherit" });
    child.once("error", (error) => {
      reject(
        new Error(
          `${command} could not start. Install PostgreSQL command-line tools and ensure ${command} is on PATH. (${error.message})`,
        ),
      );
    });
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} failed${signal ? ` (${signal})` : ` with exit code ${code}`}.`));
    });
  });
}

function postgresTool(command) {
  const executable = process.platform === "win32" ? `${command}.exe` : command;
  return process.env.PG_BIN ? join(process.env.PG_BIN, executable) : executable;
}

async function getIdentity(pool) {
  const { rows } = await pool.query(
    "select current_database() as database, inet_server_addr()::text as address, inet_server_port() as port",
  );
  return rows[0];
}

async function getUserObjectCounts(pool) {
  const { rows } = await pool.query(`
    select
      (select count(*)::int
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname not in ('pg_catalog', 'information_schema')
         and n.nspname not like 'pg_toast%'
         and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')) as relations,
      (select count(*)::int
       from pg_namespace
       where nspname not in ('pg_catalog', 'information_schema', 'public')
         and nspname not like 'pg_%') as schemas
  `);
  return rows[0];
}

async function main() {
  const source = parseConnection("SOURCE_DATABASE_URL");
  const target = parseConnection("TARGET_DATABASE_URL");
  if (!localHosts.has(target.host.toLowerCase())) {
    throw new Error("TARGET_DATABASE_URL must point to PostgreSQL on this computer (localhost, 127.0.0.1, or ::1).");
  }

  const sourcePool = new pg.Pool({ connectionString: source.raw, max: 1 });
  const targetPool = new pg.Pool({ connectionString: target.raw, max: 1 });
  let tempDir;
  try {
    const [sourceIdentity, targetIdentity] = await Promise.all([
      getIdentity(sourcePool),
      getIdentity(targetPool),
    ]);
    if (
      sourceIdentity.database === targetIdentity.database &&
      sourceIdentity.address === targetIdentity.address &&
      sourceIdentity.port === targetIdentity.port
    ) {
      throw new Error("Source and target resolve to the same PostgreSQL database; refusing to copy.");
    }

    const targetObjects = await getUserObjectCounts(targetPool);
    if (targetObjects.relations > 0 || targetObjects.schemas > 0) {
      throw new Error(
        `Target database "${targetIdentity.database}" is not empty (${targetObjects.relations} relations, ${targetObjects.schemas} extra schemas). Use a new empty local database; existing objects are never overwritten.`,
      );
    }

    tempDir = await mkdtemp(join(tmpdir(), "change-2-live-ai-db-copy-"));
    const archive = join(tempDir, "database.dump");
    console.log(`Copying database "${sourceIdentity.database}" to local database "${targetIdentity.database}"...`);
    await run(postgresTool("pg_dump"), ["--format=custom", "--no-owner", "--no-acl", "--file", archive], libpqEnv(source));
    await run(
      postgresTool("pg_restore"),
      ["--exit-on-error", "--single-transaction", "--no-owner", "--no-acl", archive],
      libpqEnv(target),
    );

    const [sourceCounts, targetCounts] = await Promise.all([
      getUserObjectCounts(sourcePool),
      getUserObjectCounts(targetPool),
    ]);
    if (sourceCounts.relations !== targetCounts.relations) {
      throw new Error(
        `Restore completed, but relation counts differ (source ${sourceCounts.relations}, target ${targetCounts.relations}). Check the PostgreSQL restore output before using the target.`,
      );
    }
    console.log(`Copy complete. Verified ${targetCounts.relations} database relations.`);
  } finally {
    await Promise.all([sourcePool.end(), targetPool.end()]);
    if (tempDir) await rm(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[db:copy:local] ${error.message}`);
  process.exitCode = 1;
});
