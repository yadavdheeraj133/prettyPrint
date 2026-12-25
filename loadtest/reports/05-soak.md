# Phase 11 Soak Test Report

- Generated: 2026-12-22T08:44:59.787Z
- Environment: isolated local test backend `http://localhost:8100`, test database only, test auth rate-limit skip active. No application code was changed.
- Profile: 20 constant VUs for 5m; customer upload/payment every 10 iterations (staggered); owner VUs are 1 in 6; owner shop remains open.
- k6 overall: 7765 iterations (25.79/s), 70799 HTTP requests, 7 failed checks (0.0099%).
- Overall HTTP duration: p50 5.09 ms, p95 25.73 ms, p99 67.06 ms; overall thresholds passed.
- Log errors: 7 total, all `orders_shop_id_token_date_token_number_key` duplicate-token errors.

## 30-Second Stability Windows

| Bucket | Window (s) | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 0-30 | 7036 | 6.17 | 19.13 | 505.13 | 873.03 | 0 |
| 1 | 30-60 | 7093 | 5.45 | 16.91 | 36.4 | 779.22 | 1 |
| 2 | 60-90 | 7203 | 5.08 | 18.82 | 43.26 | 824.58 | 1 |
| 3 | 90-120 | 7166 | 5.18 | 21.98 | 46.74 | 766.8 | 1 |
| 4 | 120-150 | 7184 | 5.09 | 23.94 | 55.94 | 747.46 | 1 |
| 5 | 150-180 | 7022 | 4.86 | 24.84 | 55.45 | 801.35 | 0 |
| 6 | 180-210 | 7131 | 4.78 | 28.4 | 61.65 | 818.71 | 0 |
| 7 | 210-240 | 7001 | 4.57 | 29.19 | 63.4 | 805.31 | 0 |
| 8 | 240-270 | 6997 | 5 | 33.97 | 81.51 | 850.93 | 2 |
| 9 | 270-300 | 6956 | 4.85 | 34.59 | 77.85 | 849.45 | 1 |
| 10 | 300-330 | 10 | 7.51 | 515.52 | 524.58 | 526.85 | 0 |

Excluding the initial warmup bucket (0-30s) and low-volume final tail (bucket 10), p50 stayed 4.57-5.45 ms, p95 ranged 16.91-34.59 ms, and p99 ranged 36.4-81.51 ms. Zero 500s/connection errors occurred.

## Endpoint Results

| Endpoint | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| public_shops | 7765 | 3.51 | 6.22 | 21.88 | 62.95 | 0 | pass |
| public_nearby | 7765 | 3.76 | 6.17 | 12.4 | 46.15 | 0 | pass |
| public_price_list | 7765 | 2.88 | 5.45 | 9.74 | 44.84 | 0 | pass |
| auth_login_customer | 17 | 503.23 | 637.39 | 661.64 | 667.7 | 0 | pass |
| auth_login_owner | 3 | 479.22 | 553.95 | 560.6 | 562.26 | 0 | pass |
| customer_me | 6526 | 3.82 | 6.25 | 11.81 | 64.61 | 0 | pass |
| customer_orders_active | 6526 | 18.92 | 36.05 | 43.56 | 97.98 | 0 | pass |
| customer_orders_finished | 6526 | 4.75 | 8.71 | 14.45 | 74.89 | 0 | pass |
| customer_order_upload | 653 | 578.28 | 724.71 | 806.09 | 873.03 | 7 | fail |
| customer_preview | 646 | 33.73 | 62.64 | 85.97 | 119.73 | 0 | pass |
| customer_payment_info | 7172 | 5.88 | 10.02 | 18.93 | 83.76 | 0 | pass |
| customer_payment_create | 646 | 9.53 | 15.61 | 26.22 | 55.98 | 0 | pass |
| customer_payment_get | 7172 | 6.14 | 10.77 | 21.6 | 68.24 | 0 | pass |
| customer_invoice | 6526 | 7.06 | 13.3 | 31.26 | 73.01 | 0 | pass |
| owner_my_shop | 1239 | 5.2 | 7.96 | 12.09 | 35.22 | 0 | pass |
| owner_orders_all | 1239 | 22.39 | 39.11 | 48.51 | 97.15 | 0 | pass |
| owner_orders_status_filter | 1239 | 18.76 | 34.5 | 42.72 | 82.24 | 0 | pass |
| owner_summary | 1239 | 8.38 | 13.13 | 18.51 | 48.19 | 0 | pass |
| owner_price_list_update | 63 | 12.25 | 17.56 | 22.45 | 24.19 | 0 | pass |
| owner_toggle_shop_open | 42 | 10.92 | 15.47 | 20.04 | 22.87 | 0 | pass |
| owner_payment_setup | 30 | 11.24 | 20.56 | 25.04 | 26.86 | 0 | pass |

Overall thresholds passed; `customer_order_upload` is marked fail because 7 of 653 uploads returned HTTP 409 (1.07%).

## Resource Monitor

- Samples: 62 every 5s over 305.6s.
- Backend cluster RSS: 1474 MB at start, min 1382.4 MB, max 1663 MB, final 1659.6 MB (+185.6 MB first-to-last).
- Warmup plateau: RSS was 1611 MB at 120.2s and 1659.6 MB at 305.6s (48.6 MB change over the last ~185s).
- Workers: constant at 12 across all samples; per-worker RSS 83.3-126.8 MB at start, 121.9-140.3 MB at end.
- PostgreSQL test-DB connections: max 22/100, active max 2, final total 18. Monitor's own connection is included. No connection exhaustion.
- Host free memory: 8859.2-9625.8 MB across the run.

## Findings

- **Stable 5-minute soak at 20 VUs:** 70799 requests with no 5xx errors, no DB connection errors, and low read latency; p95 and p99 remained well below thresholds throughout all full windows.
- **Gradual p95 drift, not collapse:** after warmup, p95 moved from ~16.91 ms to ~34.59 ms, while p99 stayed within 36.4-81.51 ms. RSS warmed up from 1382.4 MB to ~1.6 GB by ~2 minutes, then rose only 48.6 MB over the remaining soak period; no obvious runaway memory leak was observed in this run.
- **Known token race reproduced:** 7 upload 409s (1.07% of uploads) from `orders_shop_id_token_date_token_number_key`. This is the same concurrency bug found in load and stress; it remains unfixed. Upload p95 was 724.71 ms.
- **DB headroom:** peak 22/100 connections leaves limited-but-real headroom at 20 VUs; the 140-VU stress failure remains a capacity risk tied to 12 workers x default pool size.

## Raw Artifacts

- `results/soak-raw.json`
- `results/soak-monitor.json`
- `results/backend-test.log`
