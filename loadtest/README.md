# PrettyPrint Phase 11 Load Testing

This directory contains the Phase 11 performance, load, stress, spike, and soak harness for PrettyPrint. All commands are intended to run against an **isolated local test database** and isolated local ports. Do not point any file in this directory at a real database, live service, or AWS resource.

## Results at a Glance

All runs were executed on 2026-12-22 against an isolated local backend (`localhost:8100`), a production frontend build served at `localhost:5174`, and PostgreSQL test database `prettyprint_loadtest`. Absolute timings are machine-specific.

| Suite | Profile | Requests | Errors | Headline result |
| --- | --- | ---: | ---: | --- |
| Baseline (k6) | 1 VU, 30 requests per endpoint, 27 endpoints | 810 | 0 | All endpoint checks passed; slowest p95 ~398 ms (order upload) |
| Lighthouse | 5 pages x desktop/mobile | 10 reports | 0 | Desktop Performance 88-95; mobile 35-59 |
| Load | 30 VUs, 3 min, mixed customer/owner | 47,931 | 25 HTTP 409s | Overall p95 88.23 ms, p99 1094.08 ms; upload p95 1732.20 ms |
| Stress | 10, 30, 60, 100, 140 VU plateaus | 55,254 | 305 | Stable through 100 VUs; broke at 140 VUs |
| Spike | 5 -> 120 -> 5 VUs, 50 s | 17,854 | 0 | Absorbed instant 120-VU spike; full recovery in post-spike stage |
| Soak | 20 VUs, 5 min | 70,799 | 7 HTTP 409s | Overall p95 25.73 ms, p99 67.06 ms; no 5xx or DB exhaustion |

### Findings and Recommendations

1. **Concurrent order-token race** — repeated in load, stress, and soak. Simultaneous uploads for the same shop can compute the same `MAX(token_number) + 1` and violate `UNIQUE (shop_id, token_date, token_number)` (`orders_shop_id_token_date_token_number_key`), returning HTTP 409. Load: 25/993 uploads; stress: 2 uploads; soak: 7/653 uploads. Recommend atomic token allocation (sequence/counter row, transactional lock, or bounded retry with unique-conflict handling).
2. **PostgreSQL connection exhaustion at high concurrency** — the stress test stayed error-free through 100 VUs, then returned 305 errors at 140 VUs (303 connection errors + 2 token-race errors). The backend forks 12 cluster workers on this machine; each worker's `pg.Pool` uses the default `max=10`, allowing up to 120 pooled connections against PostgreSQL `max_connections=100`. Recommend explicit per-worker pool sizing or raising `max_connections` with a verified connection budget.
3. **Mobile Lighthouse performance** — desktop Performance is 88-95, while mobile is 35-59. The production JS bundle is ~737 KB (90.8% of initial transfer), and mobile TBT is highest on My orders (2223 ms) and Owner board (1088 ms). Recommend code splitting/lazy loading and deferring heavy page work.
4. **Upload latency under concurrency** — baseline upload p95 was 398 ms; soak upload p95 was 724.71 ms; load upload p95 was 1732.20 ms. Investigate conversion/compression concurrency and queueing before scaling upload-heavy traffic.
5. **Accessibility** — Lighthouse Accessibility scores were 93-100; lowest on My orders (93) and Landing desktop (95).

No Phase 11 application code was changed except the approved test-only auth rate-limit bypass in `backend/src/middleware/rateLimiter.middleware.js`, active only for `NODE_ENV=loadtest` with `LOADTEST_DISABLE_AUTH_RATE_LIMIT=true`.

## Reports

- [00-summary.md](reports/00-summary.md) — consolidated Phase 11 summary and recommendations
- [01-baseline.md](reports/01-baseline.md) — k6 API baseline + Lighthouse desktop/mobile
- [02-load.md](reports/02-load.md) — 30-VU mixed load test
- [03-stress.md](reports/03-stress.md) — staged stress test and breaking point
- [04-spike.md](reports/04-spike.md) — sudden 5 -> 120 -> 5 VU spike and recovery
- [05-soak.md](reports/05-soak.md) — 5-minute soak with backend RSS/DB monitoring

Raw artifacts are written to `results/` (ignored by git). The key files are `results/baseline-raw.json`, `results/lighthouse-summary.json`, `results/load-raw.json`, `results/stress-raw.json`, `results/spike-raw.json`, `results/soak-raw.json`, `results/soak-monitor.json`, and `results/backend-test.log`.

## Safety Guardrails

- **Test database only:** `setup/env.js` requires `DB_HOST` to be `localhost`, `127.0.0.1`, or `::1`; `DB_NAME` must match `^[A-Za-z0-9_]+_(loadtest|test)$`; seed/cleanup assert that `current_database()` matches the configured test database.
- **Secrets:** copy `.env.loadtest.example` to `.env.loadtest` and fill local test values. Never point it at production/real credentials and never print or commit it. `.env.loadtest*` is ignored except the example.
- **Isolated runtime:** `scripts/start-local.js` refuses to start if ports `8100` or `5174` are occupied; it forces the test backend to `8100`, builds the frontend into `loadtest/results/frontend-dist`, serves it on `5174`, and verifies `/api/shops` returns only `LT Shop ...` test shops. Existing local ports `8000`/`5173` are not touched.
- **Test-only auth bypass:** the API auth rate limiter skip is enabled only for `NODE_ENV=loadtest` with `LOADTEST_DISABLE_AUTH_RATE_LIMIT=true`.
- **Isolation:** load/stress/spike/soak scripts never call real production endpoints; the test app uses only the isolated test DB and local ports.
- **Cleanup:** `setup/cleanup.js` removes upload/QR files referenced by test rows and truncates test tables. Only run it after verifying the same local test env; never run it against non-test data.
- **Heavy tests:** warn before stress/soak; they are duration-capped and can be interrupted with `Ctrl+C`. The soak monitor tracks backend RSS and DB connections.

## Prerequisites

From the repository root, install the backend/frontend dependencies as usual. Loadtest-specific requirements:

- Node.js 22+ and project dependencies (including `pg`, `dotenv`, `bcrypt`, Vite).
- Local PostgreSQL and Redis reachable on localhost for the test environment.
- k6: `scripts/run-k6.js` prefers `loadtest/tools/k6` (local binary, ignored by git) and otherwise uses `K6_BIN` or `k6` on `PATH`. The Phase 11 runs used `tools/k6` v2.4.0.
- Lighthouse: `scripts/lighthouse.js` invokes `npx --yes lighthouse`. Chromium is auto-detected from Playwright's cache or standard system paths; set `CHROME_PATH` if needed.
- Optional fixture regeneration: `setup/generate-data.py` uses Python + Pillow. Tiny fixtures are already present in `data/`.

## Environment Setup

```bash
cd loadtest
cp .env.loadtest.example .env.loadtest
# Edit loadtest/.env.loadtest with local test DB credentials only.
# DB_NAME must end in _loadtest or _test; DB_HOST must be loopback.
```

Do not read or print `.env.loadtest` in logs/reports. It is ignored by `.gitignore`, along with local backups matching `.env.loadtest*` (except the example).

## Database and Runtime Lifecycle

Run all commands from `loadtest/`.

```bash
# Create the test database once (or recreate with --reset; destructive to the test DB only).
node setup/create-db.js

# Seed deterministic test data and fixture manifests (truncates test tables first).
node setup/seed.js

# Optional: regenerate tiny upload fixtures.
python3 setup/generate-data.py

# Start isolated test backend (8100) and production build frontend (5174).
node scripts/start-local.js

# Stop both isolated processes.
node scripts/stop-local.js

# Remove test uploads/QR files, truncate test tables, and delete seed manifests.
node setup/cleanup.js
```

`setup/seed.js` creates 106 users (5 owners, 100 customers, 1 admin), 5 shops, and 380 orders with fixture pools used by the scripts. The default seed mode is the mode used for all Phase 11 reports.

Between suites that mutate the database (load, stress, spike, soak), reseed a clean state:

```bash
node scripts/stop-local.js
node setup/cleanup.js
node setup/seed.js
node scripts/start-local.js
```

## Running Tests

Start the isolated app first. Then from `loadtest/`:

```bash
# Baseline API (runs 30 requests per endpoint + writes results/baseline-raw.json)
node scripts/run-k6.js baseline.js

# Lighthouse desktop + mobile for Landing, Shops, Order, My orders, Owner board
node scripts/lighthouse.js

# Generate the combined baseline + Lighthouse report
node scripts/report-baseline.js

# Mixed load test (30 VUs, 3 minutes)
node scripts/run-k6.js load.js
node scripts/report-load.js

# Stress test (10 -> 30 -> 60 -> 100 -> 140 VU plateaus; warn and cap first)
node scripts/run-k6.js stress.js
node scripts/report-stress.js

# Spike test (5 -> 120 -> 5 VUs, 50 seconds; warn and cap first)
node scripts/run-k6.js spike.js
node scripts/report-spike.js

# Soak test (20 VUs, 5 minutes; warn and cap first)
rm -f results/soak-monitor.stop results/soak-monitor.json
node scripts/monitor-soak.js --interval=5000 --max-duration=330000 &
MON=$!
node scripts/run-k6.js soak.js
touch results/soak-monitor.stop
wait $MON
rm -f results/soak-monitor.stop
node scripts/report-soak.js
```

`scripts/run-k6.js` validates `.env.loadtest`, sets `BASE_URL=http://localhost:8100`, `LOADTEST_DIR`, and the test-user password for k6; it refuses to run if k6 is unavailable. `scripts/lighthouse.js` logs into the test customer/owner accounts via the API and loads the isolated pages on port `5174`.

## Directory Map

- `setup/` — env validation, test DB creation, deterministic seed, cleanup, fixture generation.
- `scripts/` — isolated app lifecycle, k6 baseline/load/stress/spike/soak scripts, Lighthouse runner, resource monitor, k6 wrapper, report generators.
- `data/` — tiny PDF/JPG/PNG upload fixtures (already generated).
- `tools/` — local k6 binary (ignored by git) if present.
- `results/` — raw JSON reports/logs and production frontend build (ignored by git).
- `reports/` — human-readable Phase 11 reports and consolidated summary.
