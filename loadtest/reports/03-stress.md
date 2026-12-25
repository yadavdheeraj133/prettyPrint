# Phase 11 Stress Test Report

- Generated: 2026-12-22T08:32:33.464Z
- Environment: isolated local test backend `http://localhost:8100`, test database only, test auth rate-limit skip active. No application code was changed.
- Profile: sequential 20-second plateaus at 10, 30, 60, 100, and 140 VUs, with 5-second gaps; 120s timeline (100s active). Customer VUs upload/pay every 25 iterations (staggered); owner VUs are 1 in 6. Owner shop toggle only sets `is_open=true`.
- k6 overall: 6252 iterations (51.35/s), 55254 HTTP requests, 305 failed checks (0.552%).
- Overall HTTP duration: p50 20.52 ms, p95 175.48 ms, p99 364.17 ms, max 2793.95 ms.
- Overall thresholds were intentionally loose for stress and passed; the breaking behavior is in the stage-level errors below.

## Stage Results

| Stage | VUs | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10_vus | 10 | 2424 | 5.95 | 15.65 | 44.13 | 654.6 | 0 |
| 30_vus | 30 | 7211 | 5.68 | 16.39 | 57.15 | 688.7 | 0 |
| 60_vus | 60 | 12847 | 8.3 | 39.11 | 179.23 | 1344.84 | 0 |
| 100_vus | 100 | 15963 | 31.49 | 137.4 | 323.26 | 2132.1 | 0 |
| 140_vus | 140 | 16809 | 69.39 | 248.79 | 414.21 | 2793.95 | 305 |

The system stayed error-free through 100 VUs. At 140 VUs, 305 requests failed (1.81% of stage requests), with p95 rising to 248.79 ms and p99 to 414.21 ms.

## Endpoint Results

| Endpoint | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| public_shops | 6252 | 14.33 | 131.18 | 235.29 | 822.56 | 33 | fail |
| public_nearby | 6252 | 15.13 | 123.34 | 214.88 | 755.85 | 24 | fail |
| public_price_list | 6252 | 14.77 | 144.61 | 254.2 | 503.36 | 0 | pass |
| auth_login_customer | 117 | 859.62 | 1271.78 | 1321.61 | 1344.84 | 0 | pass |
| auth_login_owner | 23 | 905.05 | 1209.86 | 1269.39 | 1286.17 | 0 | pass |
| customer_me | 5096 | 15.05 | 132.46 | 238.85 | 759.44 | 42 | fail |
| customer_orders_active | 5096 | 32.84 | 174.25 | 295.25 | 783.62 | 35 | fail |
| customer_orders_finished | 5096 | 16.48 | 149.74 | 275.66 | 931.72 | 51 | fail |
| customer_order_upload | 199 | 1113.96 | 2146.18 | 2463.45 | 2793.95 | 5 | fail |
| customer_preview | 194 | 39.92 | 331.48 | 443.43 | 828.34 | 3 | fail |
| customer_payment_info | 5290 | 23.94 | 204.36 | 321.3 | 677.94 | 52 | fail |
| customer_payment_create | 194 | 22.67 | 150.67 | 233.21 | 287.3 | 0 | pass |
| customer_payment_get | 5290 | 22.01 | 182.59 | 306.23 | 637.9 | 18 | fail |
| customer_invoice | 5096 | 25.59 | 217.13 | 359.44 | 686.34 | 12 | fail |
| owner_my_shop | 1156 | 18.09 | 161.6 | 323.77 | 637.8 | 8 | fail |
| owner_orders_all | 1156 | 40.49 | 232.58 | 353.94 | 670.52 | 6 | fail |
| owner_orders_status_filter | 1156 | 33.13 | 207.87 | 318.08 | 526.79 | 8 | fail |
| owner_summary | 1156 | 21.88 | 156.35 | 233.44 | 502.08 | 7 | fail |
| owner_price_list_update | 76 | 39.64 | 220.2 | 269.39 | 276.4 | 1 | fail |
| owner_toggle_shop_open | 59 | 42.62 | 203.47 | 246.04 | 293.82 | 0 | pass |
| owner_payment_setup | 48 | 36.57 | 201.14 | 298.71 | 333.22 | 0 | pass |

## Key Findings

- **Breaking point between 100 and 140 VUs — PostgreSQL connection exhaustion:** at 140 VUs the backend returned HTTP 500s including on lightweight read endpoints. Backend error log breakdown: 181 `sorry, too many clients already` and 122 `remaining connection slots are reserved for roles with the SUPERUSER attribute` errors.
- **Likely source:** `backend/index.js` forks one worker per CPU (12 workers here), and each worker creates a `pg.Pool` with the library default `max=10`; that permits up to 120 pooled connections while PostgreSQL `max_connections` is 100 (plus other clients). Under the 140-VU ramp the pools expanded enough to exhaust the server connection slots. No code was changed.
- **Concurrent token race reproduced:** 2 upload request(s) also failed with the previously identified `orders_shop_id_token_date_token_number_key` 409 error.
- **Latency degrades before failure:** p95 was 15.65 ms at 10 VUs, 39.11 ms at 60 VUs, 137.4 ms at 100 VUs, and 248.79 ms at 140 VUs; all 305 errors occurred in the 140-VU stage.
- **Upload cost remains high:** `customer_order_upload` p95 2146.18 ms across stress; login calls p95 ~1.2 s for the 140 initial VU logins.

## Raw Artifacts

- `results/stress-raw.json`
- `results/backend-test.log`
