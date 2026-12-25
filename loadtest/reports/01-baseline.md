# Phase 11 Baseline Report

- Generated: 2026-12-22T08:07:14.506Z
- Environment: isolated local test backend `http://localhost:8100`, production frontend build served at `http://localhost:5174`, test database only.
- k6: 1 VU, 30 sequential requests per endpoint, thresholds from `scripts/baseline.js`.
- Lighthouse: 10 reports (5 pages x desktop/mobile), Chromium headless, saved per-run JSON under `results/lighthouse/`.

## Endpoint Baseline (k6)

| Endpoint | Reqs | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| public_health | 30 | 4.98 | 7.03 | 18.26 | 22.77 | 0 | pass |
| public_shops | 30 | 3.21 | 4.41 | 5.59 | 5.93 | 0 | pass |
| public_nearby | 30 | 3.57 | 5.14 | 7.5 | 8.4 | 0 | pass |
| public_price_list | 30 | 2.66 | 3.87 | 5.67 | 6.35 | 0 | pass |
| auth_signup | 30 | 136.75 | 149.01 | 173.07 | 182.19 | 0 | pass |
| auth_login_customer | 30 | 131.36 | 136.6 | 137.33 | 137.53 | 0 | pass |
| customer_me | 30 | 2.92 | 3.83 | 4.36 | 4.57 | 0 | pass |
| customer_order_create_upload | 30 | 377.91 | 398.01 | 401.21 | 401.22 | 0 | pass |
| customer_payment_info | 30 | 4.48 | 10.02 | 18.71 | 21.57 | 0 | pass |
| customer_payment_create | 30 | 7.32 | 9.97 | 11.61 | 12.07 | 0 | pass |
| customer_payment_get | 30 | 5.46 | 6.49 | 7.09 | 7.28 | 0 | pass |
| customer_orders_active | 30 | 7.17 | 10.3 | 11.15 | 11.24 | 0 | pass |
| customer_orders_finished_page | 30 | 3.55 | 4.26 | 4.69 | 4.85 | 0 | pass |
| customer_preview | 30 | 4.94 | 6.49 | 8.07 | 8.59 | 0 | pass |
| customer_invoice_get | 30 | 6.34 | 8.19 | 8.45 | 8.5 | 0 | pass |
| auth_login_owner | 30 | 132.22 | 143.1 | 145.57 | 146.01 | 0 | pass |
| owner_my_shop | 30 | 4.27 | 5.25 | 5.9 | 6.14 | 0 | pass |
| owner_orders_all | 30 | 9.13 | 12.69 | 15.71 | 16.88 | 0 | pass |
| owner_orders_status_filter | 30 | 6.87 | 8.82 | 8.97 | 8.98 | 0 | pass |
| owner_summary | 30 | 5.36 | 6.69 | 7.11 | 7.22 | 0 | pass |
| owner_mark_payment_received | 30 | 10.51 | 12.33 | 15.34 | 16.53 | 0 | pass |
| owner_status_printing | 30 | 19.38 | 20.81 | 30.34 | 34.18 | 0 | pass |
| owner_status_ready | 30 | 17.75 | 22.38 | 24.97 | 25.42 | 0 | pass |
| owner_status_picked_up | 30 | 17.95 | 22 | 22.81 | 22.85 | 0 | pass |
| owner_price_list_update | 30 | 6.93 | 8.58 | 16.57 | 19.64 | 0 | pass |
| owner_toggle_shop_open | 30 | 7.11 | 8.16 | 8.25 | 8.27 | 0 | pass |
| owner_payment_setup | 30 | 7.96 | 10.41 | 13.6 | 14.71 | 0 | pass |

All endpoint checks passed with zero failed requests.

## Lighthouse

| Page | Desktop perf / a11y / BP | Mobile perf / a11y / BP | Mobile LCP (ms) | Mobile TBT (ms) | Mobile CLS |
| --- | --- | --- | ---: | ---: | ---: |
| Landing | 94 / 95 / 96 | 50 / 100 / 96 | 6277 | 574 | 0.017 |
| Shops | 95 / 98 / 96 | 59 / 98 / 96 | 5196 | 363 | 0.017 |
| Order | 95 / 98 / 100 | 57 / 98 / 100 | 5205 | 418 | 0.018 |
| My orders | 88 / 93 / 96 | 35 / 93 / 96 | 6181 | 2223 | 0.006 |
| Owner board | 89 / 98 / 96 | 40 / 98 / 96 | 6795 | 1088 | 0.019 |

Desktop Performance scores are 88-95; mobile Performance scores are 35-59. The mobile bottleneck is JavaScript execution/blocking time, led by My orders mobile (TBT 2223 ms) and Owner board mobile (TBT 1088 ms). Accessibility is lowest on My orders (93 on both presets) and Landing desktop (95).

## Bundle Size and Largest Assets

Landing desktop transfer summary: 831,220 B (811.7 KB) across 8 requests.

| Largest static assets observed | Transfer size |
| --- | ---: |
| `/assets/index-CNVlXL0H.js` | 754,839 B (737.1 KB) |
| `/assets/index-68_-obTQ.css` | 30,847 B (30.1 KB) |
| `https://fonts.gstatic.com/s/spacegrotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4C_k3HqU.woff2` | 22,349 B (21.8 KB) |
| `https://fonts.gstatic.com/s/spacegrotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPb94C_k3HqUtEw.woff2` | 18,953 B (18.5 KB) |
| `/` | 1,158 B (1.1 KB) |
| `/favicon.ico` | 1,158 B (1.1 KB) |

| Largest API responses observed | Transfer size |
| --- | ---: |
| `http://localhost:8100/api/order?shop_id=1` | 80,738 B (78.8 KB) |
| `http://localhost:8100/api/order?customer_id=7&group=active` | 56,310 B (55.0 KB) |
| `http://localhost:8100/api/order?customer_id=7&limit=3&offset=0&group=finished` | 2,129 B (2.1 KB) |
| `http://localhost:8100/api/shops` | 1,989 B (1.9 KB) |
| `http://localhost:8100/api/shops/mine` | 1,513 B (1.5 KB) |
| `http://localhost:8100/api/payment/361` | 1,208 B (1.2 KB) |

The production JS bundle (`index-CNVlXL0H.js`) accounts for 90.8% of initial transfer size.

## Observations

- All API p95 latencies are below 400 ms in the baseline; the slowest endpoints are `customer_order_create_upload` (~398 ms p95), `auth_signup` (~149 ms p95), and `auth_login_owner` (~143 ms p95).
- Public/customer/owner read endpoints are generally under 13 ms p95.
- Mobile performance is the main risk area, driven by the ~737 KB JS bundle and scripting time on My orders and Owner board. No application code was changed for these findings.
- Test-only auth rate-limit skip was active for `NODE_ENV=loadtest`; real app environments were not modified.

## Raw Artifacts

- `results/baseline-raw.json`
- `results/lighthouse-summary.json`
- `results/lighthouse/*.json`
