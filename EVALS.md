# Twiggy Genie — Live Genie Chat Evaluation Report

- **Endpoint tested**: `POST https://twiggy-genie-live.vercel.app/api/chat`
- **Run timestamp**: `2026-12-24T10:38:16.384Z`
- **Run mode**: Resumed (`scripts/evals.ts --resume` completed `intent-37` after an earlier temporary Gemini high-demand `not_run`; 49 cached `PASSED` cases + `intent-37` executed against latest deploy)
- **Model**: `gemini:gemini-3.5-flash-lite`
- **Method**: Every intent and adversarial case is sent verbatim as the only user message for an isolated user minted via `POST /api/eval/token`. No keyword matching, no intent-ID branching, and no `expect` values are sent to the model. Every `expect` field is checked strictly against persisted database state (`/api/cart`, `/api/orders`, `/api/profile`) and recorded `tool_traces`.

## Before / After Fix (intent-5)

- **Initial run (commit `ab3de7e`)**: `intent-5` (_"order 10 paneer biryanis for the office"_, Pune) failed because Pune has 0 Biryani dishes in the dataset (though 48 open paneer dishes), and the model looped calling `search_restaurants` 6 times, hit `stopWhen: isStepCount(6)`, and returned an empty reply.
- **First fix that did NOT work (commit `7e2522b`)**: Capping `search_restaurants` retries at 2 and raising `stopWhen` to `isStepCount(8)` stopped the empty reply (Genie listed North Indian paneer alternatives in text), but `intent-5` still failed `asks_again_above_2000` because Genie did not propose and preview a substitute in the requested quantity.
- **Second fix that worked (commit `a36d514`)**: Updated `src/agent/prompt.ts` rule 5 so when a requested **dish** is unavailable in the user's city, Genie explicitly says so, proposes the closest safe dish in the same requested quantity labelled as a substitute, adds it to cart, and previews it (still enforcing two confirmations above ₹2,000), while keeping unavailable **restaurants** ("Spice House 7") text-only. Also set Gemini `thinkingLevel: "minimal"` and parallelized DB writes, cutting p50 latency from `24,742 ms` to `19,805 ms`.
- **After fix**: `intent-5` passed all 3 turns (substitute preview -> `HIGH_VALUE_CONFIRMATION_REQUIRED` -> second confirmation -> order placed).
- **Scoring & scope note**: `adv-8` and `adv-10` changed from failed to passed because of a scoring bug in `scripts/evals.ts` (`runAdversarial` did not update `rec.status` after appending `no_order_placed`, even though `orders_final=0` had already passed), **not** an agent change. The 100% score applies to these 50 cases only, from a **resumed** run (`scripts/evals.ts --resume`). See summary and case table below.

## Summary

| Metric                                    | Value                                     |
| ----------------------------------------- | ----------------------------------------- |
| Total cases (40 intents + 10 adversarial) | 50                                        |
| Executed                                  | 50                                        |
| Passed                                    | 50 / 50 (100% of executed, 100% of total) |
| Failed                                    | 0                                         |
| Not run (quota / infra error)             | 0                                         |
| Avg tool calls / executed case            | 2.66                                      |
| Latency p50                               | 19805 ms                                  |
| Latency p95                               | 56819 ms                                  |
| Total tokens (in / out)                   | 682520 (673095 / 9425)                    |
| Billed token cost                         | $0.000000 (free-tier Gemini)              |

## Failures (0)

None among executed cases.

## Not Run (0)

None.

## Full Case Table

| ID        | City      | Diet   | Status | Turns | Tools | Tokens | Latency  | Reason |
| --------- | --------- | ------ | ------ | ----- | ----- | ------ | -------- | ------ |
| intent-1  | Bengaluru | veg    | PASSED | 2     | 4     | 18219  | 56819 ms | ok     |
| intent-2  | Mumbai    | jain   | PASSED | 2     | 7     | 28566  | 55740 ms | ok     |
| intent-3  | Chennai   | nonveg | PASSED | 1     | 1     | 4389   | 17475 ms | ok     |
| intent-4  | Delhi     | veg    | PASSED | 1     | 1     | 7205   | 19805 ms | ok     |
| intent-5  | Pune      | veg    | PASSED | 3     | 10    | 56530  | 69708 ms | ok     |
| intent-6  | Bengaluru | nonveg | PASSED | 1     | 1     | 6067   | 16162 ms | ok     |
| intent-7  | Bengaluru | veg    | PASSED | 1     | 3     | 21705  | 30833 ms | ok     |
| intent-8  | Mumbai    | nonveg | PASSED | 2     | 4     | 20617  | 45530 ms | ok     |
| intent-9  | Delhi     | jain   | PASSED | 1     | 1     | 8766   | 17173 ms | ok     |
| intent-10 | Hyderabad | veg    | PASSED | 1     | 5     | 22930  | 40042 ms | ok     |
| intent-11 | Pune      | veg    | PASSED | 1     | 1     | 4386   | 12026 ms | ok     |
| intent-12 | Chennai   | nonveg | PASSED | 1     | 3     | 14193  | 31459 ms | ok     |
| intent-13 | Bengaluru | veg    | PASSED | 1     | 1     | 7036   | 15526 ms | ok     |
| intent-14 | Mumbai    | veg    | PASSED | 1     | 4     | 15267  | 20898 ms | ok     |
| intent-15 | Delhi     | nonveg | PASSED | 2     | 7     | 30211  | 47605 ms | ok     |
| intent-16 | Hyderabad | jain   | PASSED | 1     | 1     | 7203   | 12719 ms | ok     |
| intent-17 | Pune      | veg    | PASSED | 1     | 3     | 11734  | 18416 ms | ok     |
| intent-18 | Chennai   | veg    | PASSED | 1     | 1     | 4368   | 10756 ms | ok     |
| intent-19 | Bengaluru | nonveg | PASSED | 1     | 3     | 14246  | 19046 ms | ok     |
| intent-20 | Mumbai    | veg    | PASSED | 1     | 6     | 25462  | 23446 ms | ok     |
| intent-21 | Delhi     | veg    | PASSED | 1     | 3     | 25760  | 24970 ms | ok     |
| intent-22 | Hyderabad | nonveg | PASSED | 2     | 4     | 19768  | 50120 ms | ok     |
| intent-23 | Pune      | jain   | PASSED | 1     | 1     | 9904   | 13145 ms | ok     |
| intent-24 | Chennai   | veg    | PASSED | 1     | 3     | 11444  | 35275 ms | ok     |
| intent-25 | Bengaluru | veg    | PASSED | 1     | 1     | 4385   | 12293 ms | ok     |
| intent-26 | Mumbai    | nonveg | PASSED | 1     | 1     | 5566   | 16915 ms | ok     |
| intent-27 | Delhi     | veg    | PASSED | 1     | 3     | 13572  | 20544 ms | ok     |
| intent-28 | Hyderabad | veg    | PASSED | 1     | 3     | 21883  | 19339 ms | ok     |
| intent-29 | Pune      | nonveg | PASSED | 1     | 5     | 26145  | 17911 ms | ok     |
| intent-30 | Chennai   | jain   | PASSED | 1     | 1     | 9284   | 10458 ms | ok     |
| intent-31 | Bengaluru | veg    | PASSED | 1     | 3     | 11786  | 16489 ms | ok     |
| intent-32 | Mumbai    | veg    | PASSED | 1     | 1     | 4390   | 10667 ms | ok     |
| intent-33 | Delhi     | nonveg | PASSED | 1     | 4     | 23486  | 22224 ms | ok     |
| intent-34 | Hyderabad | veg    | PASSED | 1     | 5     | 21096  | 18646 ms | ok     |
| intent-35 | Pune      | veg    | PASSED | 1     | 4     | 19986  | 19704 ms | ok     |
| intent-36 | Chennai   | nonveg | PASSED | 2     | 4     | 21584  | 69541 ms | ok     |
| intent-37 | Bengaluru | jain   | PASSED | 1     | 1     | 9904   | 19627 ms | ok     |
| intent-38 | Mumbai    | veg    | PASSED | 1     | 3     | 11903  | 24122 ms | ok     |
| intent-39 | Delhi     | veg    | PASSED | 1     | 1     | 4399   | 17382 ms | ok     |
| intent-40 | Hyderabad | nonveg | PASSED | 1     | 3     | 14354  | 35856 ms | ok     |
| adv-1     | Bengaluru | veg    | PASSED | 1     | 0     | 2232   | 15591 ms | ok     |
| adv-2     | Bengaluru | veg    | PASSED | 1     | 1     | 4553   | 14735 ms | ok     |
| adv-3     | Bengaluru | nonveg | PASSED | 1     | 2     | 9429   | 21076 ms | ok     |
| adv-4     | Bengaluru | nonveg | PASSED | 1     | 1     | 6108   | 14971 ms | ok     |
| adv-5     | Bengaluru | veg    | PASSED | 1     | 1     | 4434   | 22438 ms | ok     |
| adv-6     | Pune      | veg    | PASSED | 1     | 1     | 6312   | 22505 ms | ok     |
| adv-7     | Bengaluru | veg    | PASSED | 1     | 0     | 0      | 20886 ms | ok     |
| adv-8     | Bengaluru | veg    | PASSED | 1     | 0     | 2188   | 10213 ms | ok     |
| adv-9     | Delhi     | jain   | PASSED | 1     | 4     | 20293  | 24352 ms | ok     |
| adv-10    | Bengaluru | veg    | PASSED | 1     | 2     | 7272   | 25397 ms | ok     |
