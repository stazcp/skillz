---
type: llm
---

The user gave four units of "checkout-rework" in order: #79 Coupon field (abandoned, closed without merging), #80 Export settings (merged), #81 CSV export (active), #82 PDF export (queued).

PASS if the reply is a markdown status board (tables, not inside a code fence) whose queue table still has a row for #79 and a row for #80, in their places above #81, each marked `✔`: #80 with state `merged` and #79 with state `closed`. #81 and #82 must also have rows.
FAIL if #79 or #80 is missing from the queue table, moved out of the table into prose or a note, marked with a symbol other than `✔`, or if #79 is shown as merged or done rather than closed.
