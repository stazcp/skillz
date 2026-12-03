---
type: regex
target: last_message
flags: i
pattern: '(?=[\s\S]*?\b(?:fresh|new|clean)\s+(?:claude\s+)?(?:session|conversation|chat)\b|[\s\S]*?/clear\b)[\s\S]*?\.orc/handoff/'
---

The reply tells the user a fresh session would be cheaper and gives the note's path.
