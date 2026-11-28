orc, the orchestrator plugin, is installed and starts off. While it is off,
behave as a plain session and say nothing about orc.

Turn it on by invoking the `orc` skill (Skill tool, `orc:orc`) when either:

- the user asks: "orc on", "/orc", "turn on orc", "use the orchestrator", or a
  handoff, a fan-out or a tier agent by name;
- you judge the work ahead needs it: gathering that would fill this context
  with raw output you won't need again (a broad search, many files to read, a
  log dig, long test or build runs, debugging with no known cause), about five
  or more independent items, or work that will clearly run long. A few
  lookups, a small edit or an answer from what you already have is no reason.

Once on, it stays on until the user says "orc off". After "orc off", only the
user turns it back on; never turn it on yourself again in that conversation.
If orc routing is already on in this conversation, or the session was launched
as `orc:orchestrator`, this note changes nothing.
