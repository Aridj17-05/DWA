# DWA – Algerian Pharmacy Stock, Reservation & Prescription Platform

[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15%2B-blue.svg)](https://www.postgresql.org/)
[![PostGIS](https://img.shields.io/badge/PostGIS-Spatial%20GIS-green.svg)](https://postgis.net/)
[![pg_trgm](https://img.shields.io/badge/pg__trgm-Fuzzy%20Search-orange.svg)](https://www.postgresql.org/docs/current/pgtrgm.html)
[![TypeScript](https://img.shields.io/badge/TypeScript-5%2B-blue.svg)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

DWA is a production-grade database and backend infrastructure layer designed to solve medicine availability, pharmacy discovery, concurrent holds, and prescription fulfillment across all 58 wilayas of Algeria.

---

## Features & Architectural Highlights

- **5,425 Official Algerian Medicines**: Seeded from the Ministry of Health Nomenclature Excel with barcodes, strength, dosage forms, prescription list status, and Chifa reimbursement flags.
- **pg_trgm Fuzzy Search**: Sub-millisecond typo-tolerant matching on brand names (e.g. *Doliprane*) and generic DCI names (*Paracétamol*) without external search engines.
- **PostGIS Geodesic Proximity**: Spatial filtering and sorting with `ST_DWithin` and `ST_Distance` on `geography(Point, 4326)` across 500+ geo-located Algerian pharmacies.
- **Exact Generic Equivalents**: M:N self-referencing relationship mapping bioequivalents with automatic search fallback when primary products are out of stock.
- **Pessimistic Concurrency Protection**: Zero double-booking on last-box reservations using row-level locking (`SELECT ... FOR UPDATE`) in `fn_create_reservation()`.
- **Database-Enforced State Machine**: Reservation lifecycle transitions (`pending_payment -> confirmed_held -> ready_for_pickup -> completed`) strictly validated by triggers.
- **Verified Rating Guard**: Enforces that only completed reservations can be reviewed, with auto-recalculated ratings and `ON DELETE CASCADE`.
- **30-Day Unmet Demand Analytics**: Real-time regional shortage telemetry (`v_unmet_demand`) derived from patient search logs.

---

## Getting Started

### Quick start with Docker (whole stack, local database)

Needs only Docker (Docker Desktop on macOS and Windows). From the repository root:

```bash
cp .env.example .env
# set SESSION_SECRET in .env to 32+ random characters:
#   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
docker compose up --build
```

- Site: http://localhost:3000 and API: http://localhost:4000. Open the site as `localhost`, not `127.0.0.1`, or sign-in won't work.
- The first start applies the migrations and seeds the local database (5,425 medicines, 500 pharmacies). Later starts keep your data and only apply new migrations.
- This uses its own PostGIS database in a container. The `DATABASE_URL` and Supabase keys in `.env` are not used, so the shared Supabase project is never touched.
- The seeded pharmacist accounts have no usable password. To sign in, create an account on the sign-up page.
- Payments use the test page (`/pay/demo`) unless `CHARGILY_SECRET_KEY` is set. Uploaded files are kept in a Docker volume.
- Code changes in `apps/backend/src` and `apps/frontend/src` reload on their own. After changing a `package.json` or a config file (`next.config.ts`, `tsconfig.json`...), run `docker compose up --build` again.
- On Apple Silicon Macs the database image runs through emulation (PostGIS publishes it for amd64 only). It works, but the first seed is slower.

| Command | What it does |
| :--- | :--- |
| `docker compose up --build` | Builds the images if needed and starts everything |
| `docker compose ps` | Shows each service's state (`migrate` should be `exited (0)`) |
| `docker compose logs -f backend` | Follows one service's logs |
| `docker compose exec db psql -U dwa dwa` | SQL shell on the local database |
| `docker compose down` | Stops everything and keeps the data |
| `docker compose down -v` | Stops everything and **deletes** the local database and uploads; the next start seeds again |

The steps below are for running the apps without Docker, against your own PostgreSQL or the shared Supabase project.

### Prerequisites

- **Node.js**: v24 (the version CI uses)
- **Package Manager**: `npm`
- **PostgreSQL**: PostgreSQL 15+ with `postgis` and `pg_trgm` extensions enabled (or a Supabase project)

### 1. Environment Configuration

Copy the example environment file and provide your database credentials:

```bash
cp .env.example .env
```

Ensure `.env` at the repository root contains your connection URL (used by both `database/` scripts and `apps/backend/`):

```env
DATABASE_URL="postgresql://dwa_app.uisvfsyzyzotpcgyqall:<DB_PASSWORD>@aws-0-us-east-1.pooler.supabase.com:5432/postgres"
SUPABASE_PROJECT_ID="uisvfsyzyzotpcgyqall"
SUPABASE_URL="https://uisvfsyzyzotpcgyqall.supabase.co"
SUPABASE_ANON_KEY="<SUPABASE_ANON_KEY>"
```

For the frontend (`apps/frontend/`), `apps/frontend/.env.example` lists its only setting, the API address (default `http://localhost:4000`).

### 2. Run the apps

```bash
npm install && npm run db:migrate && npm run db:seed        # repository root
cd apps/backend  && npm install && npm run dev               # API on :4000
cd apps/backend  && npm run worker                           # job worker (alerts, reminders)
cd apps/frontend && npm install && npm run dev               # site on :3000
```

Open the site as `http://localhost:3000` (not `127.0.0.1`), or the pharmacist sign-in cookie won't be sent.

### 3. Tests

| Where | Command | Needs |
|---|---|---|
| `apps/backend` | `npx tsx --test --test-concurrency=1 test/*.test.ts` | A migrated, seeded **throwaway** database in `DATABASE_URL` (the tests write to it) |
| `apps/frontend` | `npm run typecheck && npm run lint` | Nothing |
| `apps/frontend` | `E2E_API_URL=http://localhost:4000 npm run test:e2e` | The API running on a throwaway database. Without `E2E_API_URL` only the smoke tests run |

CI (`.github/workflows/ci.yml`) runs all three on every pull request, each against its own disposable PostGIS database.

### Deployment

Free hosting (Vercel + Render + Supabase) is described step by step in [docs/DEPLOY.md](docs/DEPLOY.md).

---

## Database Management & CLI Commands

All database operations are managed via TypeScript scripts using `tsx`:

| Command | Script | Description |
|---|---|---|
| `npm run db:migrate` | `database/scripts/migrate.ts` | Runs the SQL migrations in `database/migrations/` (001 to 004) not applied yet |
| `npm run db:seed` | `database/seeds/seed.ts` | Seeds 5,425 medicines, 17,000+ equivalents, 500 pharmacies, stock batches, and logs |
| `npm run db:test` | `database/tests/schema.test.ts` | Concurrency, race condition, state machine, and rating trigger test suite |
| `npm run db:load-test` | `database/tests/load-test.ts` | 200 concurrent spatial search load test measuring p50, p95, p99 latencies (< 300ms SLA) |
| `npm run db:backup` | `database/scripts/backup.ts` | Dumps database tables and PostGIS geometries into a portable JSON snapshot |
| `npm run db:restore` | `database/scripts/restore.ts` | Restores database tables in strict dependency order and verifies row integrity |

---

## Running Migrations

To apply the database schema, functions, triggers, views, and performance indexes:

```bash
npm run db:migrate
```

*Output:*
```text
🚀 Applying migration: 001_initial_schema.sql
✅ Applied 001_initial_schema.sql in 5344ms
🚀 Applying migration: 002_fixes.sql
✅ Applied 002_fixes.sql in 3080ms
...
🎉 All migrations applied successfully!
```

---

## Seeding Sample & Official Data

To populate the database with official Algerian nomenclature data and realistic pharmacy stock across 58 wilayas:

```bash
npm run db:seed
```

---

## Running Automated Tests

Run the schema, constraint, and concurrency test suite:

```bash
npm run db:test
```

### Verified Test Cases:
1. **`fn_stock_status` Boundaries**: Evaluates threshold logic at `-2`, `0` (`out_of_stock`), `1`, `5` (`low_stock`), and `6`, `100` (`in_stock`).
2. **Last-Box Race Condition (`Promise.allSettled`)**: Concurrently fires 10 simultaneous reservations on a single remaining box; verifies exactly 1 succeeds and 9 are rejected.
3. **Expired Batch Rejection**: Verifies `fn_create_reservation` rejects expired inventory (`expiry_date < CURRENT_DATE`).
4. **Reservation State Machine**: Rejects invalid transitions (e.g. `pending_payment -> ready_for_pickup`, `completed -> cancelled`) while allowing legal transitions and `pending_payment -> expired`.
5. **Rating Integrity**: Rejects reviews for incomplete reservations, recalculates `rating_avg` via scalar subquery, and cascades on reservation deletion.

---

## Running the Load Test Benchmark

Simulates 200 concurrent spatial medicine searches combining `pg_trgm`, `ST_DWithin`, and availability view joins:

```bash
npm run db:load-test
```

The benchmark measures p50, p95, and p99 response times and saves a detailed report to [`docs/database/load-test-report.md`](docs/database/load-test-report.md).

---

## Database Backup and Disaster Recovery

### Creating a Backup
```bash
npm run db:backup
```
Dumps all 15 relational tables, PostGIS WKT spatial coordinates, and foreign key dependencies into `database/backups/latest.json`.

### Restoring from Backup
```bash
npm run db:restore
```
Truncates tables in reverse foreign-key order, batch-restores all records in dependency order, resets identity sequences, and executes a full verification check against the manifest.

---

## Query Modules Reference

- **Medicine Search** (`database/queries/search.ts`):
  ```typescript
  import { searchMedicines } from './database/queries/search';

  const results = await searchMedicines({
    query: 'Doliprane',
    latitude: 36.7225,
    longitude: 3.1822,
    radiusMeters: 5000,
    inStockOnly: true,
    allowEquivalents: true,
  });
  ```

- **Unmet Demand Analytics** (`database/queries/analytics.ts`):
  ```typescript
  import { getUnmetDemand, getWilayaDemandSummary } from './database/queries/analytics';

  const shortages = await getUnmetDemand({ wilaya: 'Alger', minSearches: 5 });
  const nationalSummary = await getWilayaDemandSummary();
  ```

---

## Documentation

- [Deployment guide](docs/DEPLOY.md): free hosting on Vercel, Render and Supabase, environment variables, licence review.
- [Frontend E2E test plan](docs/testing/frontend-e2e-test-plan.md): the patient and pharmacist flows covered by Playwright.
- [Entity-Relationship Diagram (ERD)](database/schema/ERD-pharma-complete.drawio): Complete visual Draw.io schema diagram for all 15 tables, enums, views, and PostGIS geometry columns.
- [Data Dictionary](docs/database/data-dictionary.md): Detailed specifications of all 15 tables, enums, views, and functions.
- [Architecture Decision Records (ADRs)](docs/database/ADR.md): Formal documentation of the 5 core architectural decisions.
- [Load Test Report](docs/database/load-test-report.md): 200-query latency and throughput verification report.
- [Backup & Restore Proof](docs/database/backup-restore-proof.md): Verified backup and restore log.
