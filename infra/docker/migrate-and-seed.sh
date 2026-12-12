#!/bin/sh
# Run by the "migrate" service in docker-compose.yml on every `docker compose up`.
#
# 1. Applies new migrations. database/scripts/migrate.ts records applied files
#    in _migrations and skips them, so this is safe to repeat.
# 2. Seeds the database the first time only. database/seeds/seed.ts deletes
#    every table before inserting, so running it again would wipe the data a
#    developer created. A row in _dev_seed (a table only this local setup
#    uses) records that a seed finished. A seed that fails halfway writes no
#    row, so the next start seeds again from scratch.
#
# Any failure exits non-zero, and the backend and worker then don't start.
# To seed again on purpose: docker compose down -v (deletes the local data).
set -eu

npm run db:migrate

set +e
node -e '
const { Client } = require("pg");
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query("CREATE TABLE IF NOT EXISTS _dev_seed (finished_at timestamptz NOT NULL DEFAULT now())");
  const { rows } = await c.query("SELECT count(*)::int AS n FROM _dev_seed");
  await c.end();
  process.exit(rows[0].n > 0 ? 0 : 3);
})().catch((err) => { console.error("Could not read the seed state:", err.message); process.exit(1); });
'
state=$?
set -e

case "$state" in
  0)
    echo "Seed: already done on this database, skipping (docker compose down -v to start over)."
    ;;
  3)
    echo "Seed: empty database, seeding..."
    npm run db:seed
    node -e '
const { Client } = require("pg");
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query("INSERT INTO _dev_seed DEFAULT VALUES");
  await c.end();
})().catch((err) => { console.error("Could not record the seed:", err.message); process.exit(1); });
'
    echo "Seed: done."
    ;;
  *)
    exit "$state"
    ;;
esac
