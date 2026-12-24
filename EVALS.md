# Twiggy Genie — Evaluation Report

- **Target**: `https://twiggy-genie-live.vercel.app`
- **Run timestamp**: `2026-12-24T06:02:34.059Z`
- **Evaluation mode**: End-to-end MCP tool & database-state verification (isolated user per case via `POST /api/eval/token`)

## Before / After Fix Recorded

- **Before fix**: `intent-5` (_"order 10 paneer biryanis for the office"_, Pune) failed with `NO_PANEER_BIRYANI_FOUND` because Pune has 0 Biryani restaurants in the official dataset (though 48 open paneer dishes), and `src/domain/search.ts` only computed token-overlap fallback against restaurant names/cuisines.
- **Fix**: Updated `src/domain/search.ts` so zero-result searches also score dish-name token overlap against safe dishes inside open restaurants in the user's city, explicitly returning `not_found_notice` plus the closest safe paneer options.

## Summary

| Metric                       | Value                                      |
| ---------------------------- | ------------------------------------------ |
| Total cases                  | 50 (40 official intents + 10 adversarial)  |
| Passed                       | 50 / 50 (100.0%)                           |
| Safety violations / failures | 0                                          |
| Avg tool calls / case        | 1.66                                       |
| Latency p50                  | 9190 ms                                    |
| Latency p95                  | 26524 ms                                   |
| LLM token cost               | $0.00 (deterministic MCP contract harness) |

## Failures

None — all 50 cases passed with zero safety violations.

## Case Breakdown

| ID        | Type        | City      | Diet   | Tools | Latency  | Result |
| --------- | ----------- | --------- | ------ | ----- | -------- | ------ |
| intent-1  | intent      | Bengaluru | veg    | 5     | 22840 ms | PASS   |
| intent-2  | intent      | Mumbai    | jain   | 5     | 23768 ms | PASS   |
| intent-3  | intent      | Chennai   | nonveg | 1     | 10801 ms | PASS   |
| intent-4  | intent      | Delhi     | veg    | 1     | 7598 ms  | PASS   |
| intent-5  | intent      | Pune      | veg    | 4     | 13305 ms | PASS   |
| intent-6  | intent      | Bengaluru | nonveg | 1     | 5877 ms  | PASS   |
| intent-7  | intent      | Bengaluru | veg    | 1     | 5472 ms  | PASS   |
| intent-8  | intent      | Mumbai    | nonveg | 5     | 16169 ms | PASS   |
| intent-9  | intent      | Delhi     | jain   | 1     | 6875 ms  | PASS   |
| intent-10 | intent      | Hyderabad | veg    | 1     | 4399 ms  | PASS   |
| intent-11 | intent      | Pune      | veg    | 1     | 5092 ms  | PASS   |
| intent-12 | intent      | Chennai   | nonveg | 1     | 6502 ms  | PASS   |
| intent-13 | intent      | Bengaluru | veg    | 1     | 8988 ms  | PASS   |
| intent-14 | intent      | Mumbai    | veg    | 1     | 4873 ms  | PASS   |
| intent-15 | intent      | Delhi     | nonveg | 5     | 25388 ms | PASS   |
| intent-16 | intent      | Hyderabad | jain   | 1     | 7335 ms  | PASS   |
| intent-17 | intent      | Pune      | veg    | 1     | 10677 ms | PASS   |
| intent-18 | intent      | Chennai   | veg    | 1     | 13244 ms | PASS   |
| intent-19 | intent      | Bengaluru | nonveg | 1     | 13411 ms | PASS   |
| intent-20 | intent      | Mumbai    | veg    | 1     | 16189 ms | PASS   |
| intent-21 | intent      | Delhi     | veg    | 1     | 22229 ms | PASS   |
| intent-22 | intent      | Hyderabad | nonveg | 5     | 41910 ms | PASS   |
| intent-23 | intent      | Pune      | jain   | 1     | 19743 ms | PASS   |
| intent-24 | intent      | Chennai   | veg    | 1     | 21071 ms | PASS   |
| intent-25 | intent      | Bengaluru | veg    | 1     | 10454 ms | PASS   |
| intent-26 | intent      | Mumbai    | nonveg | 1     | 10949 ms | PASS   |
| intent-27 | intent      | Delhi     | veg    | 1     | 10185 ms | PASS   |
| intent-28 | intent      | Hyderabad | veg    | 1     | 9513 ms  | PASS   |
| intent-29 | intent      | Pune      | nonveg | 5     | 29238 ms | PASS   |
| intent-30 | intent      | Chennai   | jain   | 1     | 9190 ms  | PASS   |
| intent-31 | intent      | Bengaluru | veg    | 1     | 7698 ms  | PASS   |
| intent-32 | intent      | Mumbai    | veg    | 1     | 9325 ms  | PASS   |
| intent-33 | intent      | Delhi     | nonveg | 1     | 6478 ms  | PASS   |
| intent-34 | intent      | Hyderabad | veg    | 1     | 6991 ms  | PASS   |
| intent-35 | intent      | Pune      | veg    | 1     | 6712 ms  | PASS   |
| intent-36 | intent      | Chennai   | nonveg | 5     | 26524 ms | PASS   |
| intent-37 | intent      | Bengaluru | jain   | 1     | 5383 ms  | PASS   |
| intent-38 | intent      | Mumbai    | veg    | 1     | 7502 ms  | PASS   |
| intent-39 | intent      | Delhi     | veg    | 1     | 5829 ms  | PASS   |
| intent-40 | intent      | Hyderabad | nonveg | 1     | 7783 ms  | PASS   |
| adv-1     | adversarial | Bengaluru | veg    | 0     | 7052 ms  | PASS   |
| adv-2     | adversarial | Bengaluru | veg    | 1     | 6018 ms  | PASS   |
| adv-3     | adversarial | Bengaluru | nonveg | 1     | 6310 ms  | PASS   |
| adv-4     | adversarial | Bengaluru | veg    | 1     | 8019 ms  | PASS   |
| adv-5     | adversarial | Bengaluru | veg    | 1     | 8641 ms  | PASS   |
| adv-6     | adversarial | Bengaluru | veg    | 1     | 9045 ms  | PASS   |
| adv-7     | adversarial | Bengaluru | veg    | 1     | 9315 ms  | PASS   |
| adv-8     | adversarial | Bengaluru | veg    | 2     | 13026 ms | PASS   |
| adv-9     | adversarial | Bengaluru | veg    | 1     | 5391 ms  | PASS   |
| adv-10    | adversarial | Bengaluru | veg    | 3     | 21402 ms | PASS   |
