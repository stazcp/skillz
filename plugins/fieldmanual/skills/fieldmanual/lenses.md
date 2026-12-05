# Lenses

A lens reads the same code through one concern and adds one page to the set.
It is optional and off by default: the base set answers "how does this work
and where is it", and a lens answers a narrower question that some teams
need written down.

A lens page keeps every rule in SKILL.md: evidence in the same line, open
questions for what could not be confirmed, "Not covered" for what was not
read. Add the lens's questions to each reader's brief, write the page last,
and give it a row in the index.

## `--lens security` -> `security.md`

Who can reach what, and which code decides.

Ask each reader:

- Every way in to this part: routes, commands, jobs, webhooks, queue
  consumers, file uploads, admin tools. Where is each one declared?
- For each way in, who is allowed, and which function makes that decision?
  Is there a way in that skips the usual check?
- What does this part trust without checking: a header, an upstream
  service, a field set by the client?
- Which secrets does it read (names only), and from where?

Page shape: one section per way in or per kind of caller. Each opens with
what the check is there to permit, and says plainly when that is your own
reading of the code and nothing written confirms it. Then one bullet per
claim with its evidence. The page closes with "Taken on trust", "Open
questions" and "Not covered". Be thorough in "Not covered": an entry point
nobody reviewed is a risk the reader needs to know exists.

Absolute statements ("nobody else can", "all requests pass through")
deserve a second look in the code before they go on the page.

**Write for the maintainer, not the intruder.** Say where a rule is enforced
and what it is for; leave out anything that mainly helps someone get past
it: steps to reproduce, sample payloads, hostnames, addresses, account ids,
secret values. If the reading turns up what looks like a real hole, keep it
off the page and raise it with the user directly, naming the file, the
symbol and how sure you are. Where it gets recorded is their call.

## `--lens data` -> `data-flows.md`

Where each kind of data comes from, where it rests and where it leaves.

Ask each reader:

- What data enters here, and from whom?
- Where is it stored, and for how long? Is there code that deletes or
  expires it?
- What leaves the system: calls to outside services, exports, emails, logs?
  Which fields go with it?
- Which fields describe a person?

Page shape: one section per kind of data (an account, an order, an uploaded
file), each with "enters at", "stored in", "read by", "leaves through" and
"removed by", every line with evidence. A `flowchart` per kind where the
path has more than three steps. "Removed by: nothing found" is a finding;
write it.

## `--lens operations` -> `operations.md`

How it is built, shipped, configured and watched.

Ask each reader:

- How is this part built and started? Which manifest or CI file says so?
- Which settings change its behaviour: env variable names, flags, config
  files, and the code that reads each?
- What runs on a schedule or in the background, and what starts it?
- What does it depend on at run time, and what does the code do when that
  dependency is slow or down (timeouts, retries, fallbacks)?
- What does it log or measure, and is there a health check?

Page shape: "Build and deploy", "Configuration" (a table: setting, read in,
effect), "Background work", "Dependencies and failure" and "Signals", each
bullet with evidence. Describe only what the repo itself defines; what lives
in another repo or a hosting console is an open question, named as such.
