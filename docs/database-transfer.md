# Copy a PostgreSQL database to local PostgreSQL

`npm run db:copy:local` copies an entire PostgreSQL database (schema and data)
into an **empty local database**. It uses `pg_dump` and `pg_restore`, and
refuses non-local or non-empty destinations. It does not alter the source.

The copy includes every schema and table in the source database, including
authentication records and active sessions. Keep the connection URLs private
and protect the local database and any backups accordingly.

## Before running

- Install PostgreSQL command-line tools (`pg_dump` and `pg_restore`) and ensure
  they are on `PATH`. If they are installed but not on `PATH`, set `PG_BIN` to
  their `bin` folder (for example, `C:\Program Files\PostgreSQL\17\bin`).
- Create a new, empty database in local PostgreSQL. Do not select a database
  containing data you need to keep.
- Have the cloud source PostgreSQL URL and local target URL ready. Do not commit
  them or paste them into chat.

In the same terminal where you run the copy, set these environment variables:

- `SOURCE_DATABASE_URL`: cloud PostgreSQL URL. If the app's `DATABASE_URL` is
  already set to Neon, the copy command uses it as the source when
  `SOURCE_DATABASE_URL` is unset.
- `TARGET_DATABASE_URL`: local URL such as
  `postgresql://postgres:your-local-password@localhost:5432/app_copy`.

Then run:

```text
npm run db:copy:local
```

The utility stores a temporary dump outside the project directory and removes
it after the copy. A successful copy is followed by a relation-count check.
The source and target PostgreSQL major versions should be compatible; the local
server should be the same version or newer than the source.

## Windows: one-command copy

1. In the Neon console, open your project, choose **Connect**, and copy its
   **direct** PostgreSQL connection URL (not the pooled URL).
2. In pgAdmin, create a new empty database, for example `app_copy`.
3. Use your local PostgreSQL URL in this form, replacing the username,
   password, and database name:

   ```text
   postgresql://postgres:<local-password>@localhost:5432/app_copy
   ```

4. In a PowerShell terminal opened at the project folder, run:

```powershell
.\scripts\copy-from-neon.ps1
```

The helper prompts for both URLs with hidden input, finds the installed
PostgreSQL command-line tools automatically, and removes the temporary
environment variables. Never paste either URL into chat.

After a successful copy, the helper sets `DATABASE_URL` to the local target in
that PowerShell window. Start or restart the app from the same window to use the
local database instead of the temporary in-memory preview database. The setting
lasts only for that window. Keep the deployed app's database configuration
separate; a PostgreSQL server bound only to your computer is not reachable by a
deployed app.
