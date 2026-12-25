# Phase 11 Spike Test Report

- Generated: 2026-12-22T08:36:30.483Z
- Environment: isolated local test backend `http://localhost:8100`, test database only, test auth rate-limit skip active. No application code was changed.
- Profile: 5 VUs for 10s, an immediate jump to 120 VUs for 25s, then an immediate drop to 5 VUs for 15s; 50-second timeline.
- Mixed workload matches the load/stress profile (public reads, customer reads, heavier customer writes every 25 iterations, owner reads with periodic writes; owner shop remains open).
- k6 overall: 2009 iterations (39.55/s), 17854 HTTP requests, 0 failed checks, `http_req_failed` rate 0.
- Overall HTTP duration: p50 57.29 ms, p95 290.31 ms, p99 1091.13 ms.
- Backend log errors: 0.

## Stage Results

| Stage | VUs | Requests | Approx req/s | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| pre_5_vus | 5 | 601 | 60.1 | 6.7 | 15.7 | 280.66 | 2331.73 | 0 |
| spike_120_vus | 120 | 16328 | 653.1 | 64.31 | 299.3 | 1311.25 | 3338.32 | 0 |
| post_5_vus | 5 | 925 | 61.7 | 4.61 | 12.04 | 68.61 | 462.15 | 0 |

The 5 -> 120 VU jump raised p95 from 15.7 ms to 299.3 ms and p99 from 280.66 ms to 1311.25 ms, with 0 failed requests. After dropping back to 5 VUs, p95 returned to 12.04 ms and p99 to 68.61 ms.

## Endpoint Results

| Endpoint | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| public_shops | 2009 | 41.39 | 207.87 | 436.23 | 1572.44 | 0 | pass |
| public_nearby | 2009 | 43.21 | 203.07 | 334.86 | 685.78 | 0 | pass |
| public_price_list | 2009 | 48.2 | 245.76 | 364.2 | 690.07 | 0 | pass |
| auth_login_customer | 105 | 1945.83 | 2998.35 | 3125 | 3147.15 | 0 | pass |
| auth_login_owner | 20 | 1863.73 | 2890.52 | 3063.5 | 3106.75 | 0 | pass |
| customer_me | 1627 | 43.45 | 199.94 | 284.48 | 2331.73 | 0 | pass |
| customer_orders_active | 1627 | 60.48 | 229.94 | 339.52 | 1313.58 | 0 | pass |
| customer_orders_finished | 1627 | 48.32 | 221.88 | 380.45 | 1860.49 | 0 | pass |
| customer_order_upload | 70 | 1737.69 | 2305.19 | 2638.69 | 3338.32 | 0 | pass |
| customer_preview | 70 | 139.05 | 532.07 | 621.26 | 643.2 | 0 | pass |
| customer_payment_info | 1697 | 80.78 | 337.39 | 473.97 | 1674.73 | 0 | pass |
| customer_payment_create | 70 | 63.51 | 307.43 | 378.61 | 381.72 | 0 | pass |
| customer_payment_get | 1697 | 74.92 | 327.72 | 429.6 | 575.35 | 0 | pass |
| customer_invoice | 1627 | 85.39 | 375.74 | 521.16 | 867.91 | 0 | pass |
| owner_my_shop | 382 | 49.97 | 244.61 | 312.22 | 425.69 | 0 | pass |
| owner_orders_all | 382 | 74.11 | 306.91 | 375.14 | 602.93 | 0 | pass |
| owner_orders_status_filter | 382 | 65.32 | 281.07 | 377.36 | 916.92 | 0 | pass |
| owner_summary | 382 | 53.95 | 253.07 | 358.02 | 487.28 | 0 | pass |
| owner_price_list_update | 28 | 101.1 | 390.57 | 430.64 | 441.52 | 0 | pass |
| owner_toggle_shop_open | 20 | 101.74 | 375.57 | 462.2 | 483.85 | 0 | pass |
| owner_payment_setup | 14 | 56.54 | 251.84 | 253.87 | 254.38 | 0 | pass |

## Key Findings

- **Sudden 120-VU spike absorbed without errors:** 16328 requests over 25 seconds (~653.1 req/s, about 10.9x pre-spike throughput), 0 HTTP errors, 0 backend log errors.
- **Latency increased during the spike but did not collapse:** p95 299.3 ms and p99 1311.25 ms versus pre-spike p95 15.7 ms; peak request max was 3338.32 ms. The highest endpoint p95s during the run were auth login (~2.9-3.0 s, 125 total initial VU logins), upload (~2.31 s, 70 requests), and preview (~0.53 s).
- **Recovery was immediate:** the post-spike 5-VU stage had 0 errors, p95 12.04 ms, p99 68.61 ms, back to the pre-spike level.
- **Known issues not triggered in this short run:** 0 upload 409 token-race errors in 70 uploads; the previously reported concurrent token race and 140-VU PostgreSQL connection exhaustion remain unfixed application risks.
- **Capacity context:** 120 VUs stayed below the connection-exhaustion breaking point observed at 140 VUs in the stress test; the spike did not exceed that capacity boundary.

## Raw Artifacts

- `results/spike-raw.json`
- `results/backend-test.log`
