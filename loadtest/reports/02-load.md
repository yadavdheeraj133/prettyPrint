# Phase 11 Load Test Report

- Generated: 2026-12-22T08:25:04.463Z
- Profile: 30 constant VUs for 3m; 1 owner-oriented VU per 6 VUs and the remaining customer VUs.
- Environment: isolated local test backend `http://localhost:8100`, test database only, test-only auth rate-limit skip active.
- Workload: public reads on every iteration; customer reads on every customer iteration; upload + preview + payment every 4th customer iteration; owner reads every owner iteration with periodic price-list, shop-open, and payment-setup writes.
- k6 overall: 4987 iterations (27.50/s), 47931 HTTP requests, failed rate below 1% threshold (`http_req_failed` rate 0.000522).
- Overall HTTP duration: p50 12.07 ms, p95 88.23 ms, p99 1094.08 ms, max 3226.81 ms.
- Checks: 47906 passed, 25 failed (0.052% failure).

## Endpoint Results

| Endpoint | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| public_shops | 4987 | 7.57 | 50.55 | 106.91 | 221.71 | 0 | pass |
| public_nearby | 4987 | 8.56 | 36.42 | 83.77 | 342.78 | 0 | pass |
| public_price_list | 4987 | 7.16 | 32.43 | 78.73 | 370.13 | 0 | pass |
| auth_login_customer | 25 | 629.12 | 890.52 | 897.04 | 897.51 | 0 | pass |
| auth_login_owner | 5 | 774.58 | 831.74 | 841.93 | 844.48 | 0 | pass |
| customer_me | 3927 | 7.98 | 33.32 | 73.38 | 210.66 | 0 | pass |
| customer_orders_active | 3927 | 46.22 | 110.92 | 163.47 | 318.68 | 0 | pass |
| customer_orders_finished | 3927 | 9.06 | 35 | 73.84 | 225.64 | 0 | pass |
| customer_order_upload | 993 | 1087.53 | 1732.2 | 2537.44 | 3226.81 | 25 | fail |
| customer_preview | 968 | 38.41 | 137.14 | 206.43 | 461.46 | 0 | pass |
| customer_payment_info | 4895 | 11.94 | 51.01 | 106.2 | 275.92 | 0 | pass |
| customer_payment_create | 968 | 18.06 | 74.4 | 132.79 | 261.16 | 0 | pass |
| customer_payment_get | 4895 | 12.06 | 49.37 | 99.11 | 174.57 | 0 | pass |
| customer_invoice | 3927 | 13.52 | 64.25 | 106.55 | 272.26 | 0 | pass |
| owner_my_shop | 1060 | 10.47 | 36.59 | 74.66 | 128.26 | 0 | pass |
| owner_orders_all | 1060 | 53.59 | 128.28 | 177.72 | 276.79 | 0 | pass |
| owner_orders_status_filter | 1060 | 44.07 | 108.4 | 160.06 | 276.5 | 0 | pass |
| owner_summary | 1060 | 14.86 | 51.71 | 101.91 | 160.99 | 0 | pass |
| owner_price_list_update | 109 | 20.57 | 98.22 | 181.97 | 189.51 | 0 | pass |
| owner_toggle_shop_open | 90 | 20.76 | 85.06 | 98.91 | 113.48 | 0 | pass |
| owner_payment_setup | 74 | 22.17 | 63.1 | 143.15 | 156.35 | 0 | pass |

Overall thresholds passed, but `customer_order_upload` is marked fail at the endpoint level because 25 of its requests returned HTTP 409.

## Key Findings

- **Concurrent order creation race (real app issue):** 25 upload request(s) returned 409 `record already exists` during concurrent uploads. The test backend log shows the exact constraint: `orders_shop_id_token_date_token_number_key` (`UNIQUE (shop_id, token_date, token_number)`). `orderModel.createOrder` computes `MAX(token_number) + 1` inside the INSERT without serialization, so simultaneous orders for the same shop can choose the same token number. No application code was changed.
- **Upload latency is the main bottleneck:** `customer_order_upload` p50 1087.53 ms, p95 1732.2 ms, p99 2537.44 ms (baseline p95 was 398.01 ms). Preview and payment calls after upload were fast (p95 ~74-137 ms), so the timeout/CPU cost is in order upload/processing.
- All non-upload endpoint p95 latencies were below 140 ms; the highest are `owner_orders_all` (~128 ms), `customer_orders_active` (~111 ms), and `owner_orders_status_filter` (~108 ms).
- Once-per-VU login calls (30 total) took p95 ~830-891 ms; this is low-volume startup cost, not a sustained steady-state result.
- Overall request failure rate stayed below the 1% threshold because uploads are every 4th customer iteration, but the upload endpoint itself had a 2.518% error rate.

## Raw Artifacts

- `results/load-raw.json`
- `results/backend-test.log`
