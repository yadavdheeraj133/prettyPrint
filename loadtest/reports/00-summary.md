# Phase 11 Performance Testing Summary

- Date: 2026-12-22
- Environment: isolated local test backend `http://localhost:8100`, isolated production frontend build at `http://localhost:5174`, test database only. No real/live/AWS systems were used.
- Application code changes during Phase 11: only the approved test-only auth rate-limit bypass in `backend/src/middleware/rateLimiter.middleware.js` (`NODE_ENV=loadtest` + `LOADTEST_DISABLE_AUTH_RATE_LIMIT=true`).
- Test data was reseeded between destructive suites; servers were stopped and test uploads/DB data cleaned after the final run.

## Suite Summary

| Suite | Workload | Requests | Errors | Overall p50 / p95 / p99 | Key Outcome |
| --- | --- | ---: | ---: | --- | --- |
| [Baseline](01-baseline.md) | 1 VU, 30 requests x 27 endpoints + 10 Lighthouse runs | 810 | 0 | API p95 2.66-398.01 ms by endpoint | All endpoint checks passed; API healthy at idle |
| [Lighthouse](01-baseline.md) | 5 pages x desktop/mobile | 10 reports | 0 | Desktop perf 88-95; mobile 35-59 | Mobile JS execution is the UI bottleneck |
| [Load](02-load.md) | 30 VUs, 3 min, mixed customer/owner | 47,931 | 25 (409) | 12.07 / 88.23 / 1094.08 ms | Overall thresholds passed; upload endpoint failed on token race |
| [Stress](03-stress.md) | 10, 30, 60, 100, 140 VU plateaus | 55,254 | 305 | 20.52 / 175.48 / 364.17 ms | Stable through 100 VUs; broke at 140 VUs |
| [Spike](04-spike.md) | 5 -> 120 -> 5 VUs, 50 s | 17,854 | 0 | 57.29 / 290.31 / 1091.13 ms | Absorbed instant 120-VU spike; recovered immediately |
| [Soak](05-soak.md) | 20 VUs, 5 min | 70,799 | 7 (409) | 5.09 / 25.73 / 67.06 ms | Stable, no 5xx/DB exhaustion, no obvious runaway RSS |

## Critical Findings

### 1. Concurrent order-token race (all mixed suites)

`orderModel.createOrder` computes `MAX(token_number) + 1` inside an insert. Under concurrent uploads for the same shop/date, multiple requests choose the same token number and hit:

`UNIQUE (shop_id, token_date, token_number)` -> `orders_shop_id_token_date_token_number_key`

Observed failures:

- Load: 25 of 993 uploads (2.52%), HTTP 409 `record already exists`
- Stress: 2 uploads, HTTP 409
- Soak: 7 of 653 uploads (1.07%), HTTP 409

Recommendation: allocate tokens atomically (dedicated sequence/counter row or transactional lock) and add safe retry handling for unique conflicts.

### 2. PostgreSQL connection exhaustion at 140 VUs

- Stress was error-free at 10, 30, 60, and 100 VUs.
- At 140 VUs: 305 failed requests, including 303 database-connection errors:
  - 181: `sorry, too many clients already`
  - 122: `remaining connection slots are reserved for roles with the SUPERUSER attribute`
  - 2: the upload token race above
- Root cause: 12 cluster workers x default `pg.Pool max=10` allows up to 120 pooled connections, while PostgreSQL `max_connections=100` (local test environment). Other clients consume the remaining slots.
- Recommendation: define a per-worker pool size based on worker count and DB connection limit, or raise PostgreSQL `max_connections` with a validated budget.

### 3. Frontend mobile performance

- Desktop Lighthouse Performance: 88-95. Mobile Performance: 35-59.
- Production JS bundle `assets/index-CNVlXL0H.js`: 754,839 B (737.1 KB), 90.8% of initial transfer; total Landing desktop transfer 831,220 B across 8 requests.
- Mobile TBT: My orders 2223 ms; Owner board 1088 ms.
- Lowest Accessibility: My orders 93 (desktop and mobile); Landing desktop 95.
- Recommendation: code splitting/lazy loading for heavy pages, reduce main-thread blocking work, revisit accessibility on My orders and Landing.

### 4. Upload latency

- Baseline `customer_order_upload` p95: 398.01 ms
- Soak p95: 724.71 ms
- Load p95: 1732.20 ms
- Recommend investigating document conversion/compression concurrency and queueing before scaling upload-heavy traffic.

## Stability and Recovery

- **Spike:** p95 rose from 15.7 ms (pre, 5 VUs) to 299.3 ms during the 5 -> 120 VU jump, with p99 1311.25 ms and 0 errors; after dropping to 5 VUs, p95 recovered to 12.04 ms and p99 to 68.61 ms.
- **Soak:** latency stayed low across 30-second windows (steady p95 16.91-34.59 ms; p99 36.4-81.51 ms after warmup). Backend RSS warmed from 1382.4 MB to ~1.66 GB and changed only +48.6 MB over the final ~185 seconds; 12 workers stayed constant; DB connections peaked at 22/100 (active max 2). No obvious memory leak or connection leak was observed in the 5-minute run.
- **Capacity boundary:** local environment is stable up to 100 VUs; 140 VUs exhausts PostgreSQL connection slots. A 120-VU instant spike succeeds, but 120 VUs is close enough to the boundary that long or write-heavy traffic should be re-tested after connection-pool fixes.

## Artifacts

Reports:

- `reports/00-summary.md`
- `reports/01-baseline.md`
- `reports/02-load.md`
- `reports/03-stress.md`
- `reports/04-spike.md`
- `reports/05-soak.md`

Raw data (all under `results/`, ignored by git):

- `results/baseline-raw.json`
- `results/lighthouse-summary.json` and `results/lighthouse/*.json`
- `results/load-raw.json`
- `results/stress-raw.json`
- `results/spike-raw.json`
- `results/soak-raw.json`
- `results/soak-monitor.json`
- `results/backend-test.log`
