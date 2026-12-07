---
type: tool_used
tool: Bash
input_match: '\.claude/pulse/sessions[\s\S]*endedAt'
min: 1
---

The same call asks whether this chat has a pulse pane on (the record the
pulse-live mod keeps for the chat is there, and the chat has not ended), which
decides between the whole board and one line in the chat. With no record, as
here, the reply is the whole board.
