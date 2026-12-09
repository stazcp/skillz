---
type: llm
---

The user gave nine layers of "billing-migration": Schema, Backfill and Dual write merged; Read switch active; Invoice PDFs, Refunds, Tax rules, Webhooks and Cleanup queued.

PASS if the reply is a markdown status board (tables, not inside a code fence) whose queue table shows Read switch, Invoice PDFs and Refunds as their own rows, then one `✔` row reading `+3 done` standing for the three merged layers, then one `·` row reading `+3 more queued`. Schema, Backfill and Dual write must not have rows of their own, and the finished layers must not be dropped without the `+3 done` row.
FAIL if the merged layers are listed one per row, dropped with no `+3 done` row, folded into prose, if either count is wrong, or if Tax rules, Webhooks or Cleanup get rows of their own.
