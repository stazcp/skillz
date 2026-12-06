# The doc set

The shape of each page, the diagram rules and the block for agent files. The
examples use an invented bike-rental service; copy the shapes, not the
content.

Contents: [Every page](#every-page) · [README.md](#readmemd-the-index) ·
[architecture.md](#architecturemd) · [Diagrams](#diagrams) ·
[structure.md](#structuremd) · [areas/](#areasnamemd) ·
[data-model.md](#data-modelmd) · [extending.md](#extendingmd) ·
[decisions.md](#decisionsmd) · [glossary.md](#glossarymd) ·
[planned.md](#plannedmd) · [The agent block](#the-agent-block)

## Every page

- Starts with a `#` title and one or two plain sentences on what the page
  covers. `stamp` adds the frontmatter; do not write it by hand.
- Is written for someone who has never seen the repo: full sentences, the
  plain word over the clever one, a term explained the first time it appears
  or linked to `glossary.md`.
- Puts evidence in the same line as the claim: `` `src/rentals/pricing.ts#quote` ``.
  A path alone is enough for "this file is where X lives"; add `#symbol`
  when the claim is about what one function, class, route or table does.
  The checker looks for the symbol as a whole word in that file, so write it
  as it appears in the code (`Booking.close` or `Booking::close` for a
  method, `POST /rentals` for a route). In a Markdown file the symbol is a
  heading, as written or as its anchor. A root file needs a symbol to be
  checked when it goes missing (`main.py#main`).
- Uses names people use, with the code's name beside it when they differ:
  "a rental (a `Booking` in code)".
- Links to other pages with normal relative links (`[data model](data-model.md)`).
- Ends, when there is anything to say, with:

```markdown
## Open questions

- Does the nightly sweep also close rentals that were never started? The
  query in `src/jobs/sweep.ts#closeStale` filters on `ended_at` only.

## Not covered

- `tools/`: one-off scripts, not read.
```

An open question is a real question someone who knows the code can answer in
a line, with the file that raised it. "Not covered" names what was not read,
because a reader takes silence to mean "nothing there".

## README.md (the index)

The page every reader and agent opens first. About 80 lines.

```markdown
# Internal docs: bike rental service

How this codebase works, for people and agents changing it. The code is the
authority: if a page here disagrees with it, the page is the one to fix.

## What this is

Three or four sentences: what the system does, for whom, and its main parts,
each with its folder.

## Run it

| To | Run | Defined in |
|---|---|---|
| start the API | `npm run dev` | `package.json` |
| run the tests | `npm test` | `package.json` |

Needs `DATABASE_URL` and `PAYMENTS_API_KEY` (names from `.env.example`;
read in `src/config.ts`).

## Pages

| Page | Open it when |
|---|---|
| [architecture.md](architecture.md) | you need the parts and how a request moves through them |
| [structure.md](structure.md) | you need to know what a folder is for |
| [areas/rentals.md](areas/rentals.md) | you are changing booking, pricing or returns |
| [data-model.md](data-model.md) | you are changing what is stored |
| [extending.md](extending.md) | you are adding a route, a job or a table |

No page yet: `tools/`, `infra/`.

## Where things are handled

| Behaviour | Start at |
|---|---|
| A rental is created | `src/rentals/routes.ts#createRental` |
| The price is worked out | `src/rentals/pricing.ts#quote` |
| A payment fails | `src/payments/client.ts#charge` (retries), `src/rentals/service.ts#onPaymentFailed` |
| Stale rentals are closed | `src/jobs/sweep.ts#closeStale` |

## Keeping these pages true

- Every path and `path#symbol` here is checked by `/fieldmanual check`.
- A change that makes a sentence here untrue corrects the page in the same
  change.
- Each page's frontmatter says which commit it was checked against.
```

"Where things are handled" is the table agents use most. Fill it from the
behaviours a newcomer would be sent to find: each user-visible action, each
command, each scheduled job, each call to an outside service, each place an
error is caught or retried, each config switch that changes behaviour. For
a failure or a config switch, the row or the area page says what triggers
it and what the code then does ("the provider times out: retried twice,
then the rental is marked unpaid"), since that is the question people
arrive with. Twenty
to forty rows for a medium repo. On a large repo keep the index to the rows
that cross areas and put the rest in each area page.

"Run it" lists only commands you found defined in a manifest, with the file.
Never write a command from habit.

## architecture.md

The parts, how they talk, and one or two paths through them.

```markdown
# Architecture

One paragraph: the parts and the one sentence that explains the shape.

## Parts

| Part | Where | Does | Called by | Calls |
|---|---|---|---|---|
| API | `src/server/` | HTTP routes and auth | browsers, the mobile app | rentals, payments |
| Rentals | `src/rentals/` | Booking, pricing, returns | `src/server/routes.ts#mount` | payments, the database |

## How a rental is created

(a diagram, then its legend; see Diagrams)

Numbered steps, each with its evidence:

1. The route validates the body. `src/rentals/routes.ts#createRental`
2. The price is quoted. `src/rentals/pricing.ts#quote`
```

"Called by" and "Calls" are what a reader uses to answer "what breaks if I
change this", so they have to be complete: search the repo for the symbol
and list every caller, not only the ones you read on the way.

Pick the one or two flows that explain the system: the main request, and the
main background path if there is one. A small repo also puts a short section
per part here in place of `areas/` pages.

## Diagrams

Mermaid, so they render where the docs are read. A diagram is a set of
claims, so it gets evidence like any other.

- **One question per diagram, and no more than about 12 boxes.** When the
  honest picture is bigger, draw the whole at low detail and each part on
  its own.
- **Pick the type by the question:** `flowchart LR` for which part calls
  which, `sequenceDiagram` for the order of one request, `erDiagram` for
  stored data.
- **Arrows run from caller to callee** and carry a label: the route, the
  function, the queue.
- **Solid means you read the line of code that makes the call.** Everything
  else is dashed (`-.->`): a call into a system outside the repo, or a link
  you believe is there and did not find. The legend says which.
- **Label a box with a name the reader can search for**: a folder, a service,
  a table.
- **Put every label in double quotes**, on boxes and on arrows:
  `api["API: routes and auth"]`, `-->|"POST /rentals"|`. Brackets inside an
  unquoted label are the usual reason a diagram shows an error instead of a
  picture; the checker warns on them.
- **A legend under every diagram**: each box with its path, and each solid
  arrow with the `path#symbol` that makes the call. The checker cannot read
  a picture; it reads the legend.

````markdown
```mermaid
flowchart LR
  app["Browser, mobile app"]
  api["API: src/server"]
  rentals["Rentals: src/rentals"]
  pay["Payments provider"]
  db[("Postgres")]

  app -->|"POST /rentals"| api
  api -->|"createRental"| rentals
  rentals -->|"quote, save"| db
  rentals -.->|"charge"| pay
```

| In the diagram | In the code |
|---|---|
| API | `src/server/` |
| Rentals | `src/rentals/` |
| API to Rentals | `src/server/routes.ts#mount` |
| Rentals to Postgres | `src/rentals/store.ts#saveRental` |
| Rentals to Payments provider (dashed: outside this repo) | `src/payments/client.ts#charge` |
````

## structure.md

The annotated folder map: a nested list, each item a full path and one line
on what it is for. Not an ASCII tree in a code block, because the checker
skips code blocks and a list item can be searched for.

```markdown
# Folder map

- `src/` - application code
  - `src/server/` - HTTP layer: routes, middleware, auth
  - `src/rentals/` - booking, pricing and returns
  - `src/jobs/` - scheduled work, started from `src/jobs/index.ts`
- `migrations/` - SQL migrations, applied in file-name order
- `scripts/` - developer scripts; nothing here runs in production

## Generated and vendored (do not edit)

- `src/api/generated/` - written by `npm run codegen` from `openapi.yaml`

## Where tests live

- `src/**/__tests__/` - unit tests beside the code
- `e2e/` - end-to-end tests
```

Go two or three levels deep, further only where a folder holds many unlike
things. Say what a folder is for, not what its name already says. Call out
generated code, vendored code and anything that looks important but is dead.

## areas/<name>.md

One page per part, on a medium or large repo. Name the file after what people
call the part.

```markdown
# Rentals

Two or three sentences: what this part is for and where it sits.

## What it does

- A rental is created by `src/rentals/routes.ts#createRental`, which ...
- (one bullet per behaviour, each with its evidence)

## Inside `src/rentals/pricing.ts`

- `quote` picks the rules that apply and adds them up.
- `RULES` is the list of pricing rules, one function each; `weekendRule` is
  the simplest to copy.

## How it connects

- `src/rentals/service.ts#createRental` is called by
  `src/rentals/routes.ts#createRental` and `src/jobs/renew.ts#renewAll`
  (all callers).
- Calls: `src/payments/client.ts#charge`, `src/rentals/store.ts`

## Data it owns

- `rentals` table, defined in `migrations/004_rentals.sql`

## Changing it

- To add a pricing rule: add a function beside `src/rentals/rules/weekend.ts`
  and register it in `src/rentals/pricing.ts#RULES`.

## Covers

`src/rentals/`, `migrations/004_rentals.sql`
```

An "Inside" section is for a file that does a lot: its main functions and
what each decides, and any table or list people add to. "How it connects"
gives, for each function other parts rely on, every caller.

"Covers" lists the folders and files this page speaks for. An update re-checks
the page when anything under them changes, and someone about to change a
folder finds its page by searching the docs for the folder's path.

## data-model.md

Only when the repo stores something: tables, documents, files, a cache with
meaning.

```markdown
# Data model

Where it lives (Postgres, defined by `migrations/`), and how the schema
changes (`npm run migrate`, from `package.json`).

(an erDiagram of the main entities, with a legend)

| Entity | Defined in | Written by | Read by |
|---|---|---|---|
| Rental | `migrations/004_rentals.sql` | `src/rentals/store.ts#saveRental` | `src/rentals/store.ts#findRental`, `src/jobs/sweep.ts#closeStale` |
```

One row per entity. "Written by" and "Read by" are the answer to "what
breaks if I change this column", so list what you found rather than
"various".

## extending.md

Recipes for the additions the repo is built to take, each learned from an
example already in the code.

```markdown
# Extending

## Add an API route

1. Add the handler in `src/<area>/routes.ts`; copy `src/rentals/routes.ts#createRental`.
2. Mount it in `src/server/routes.ts#mount`.
3. Add a test beside `src/rentals/__tests__/routes.test.ts`.
```

Write a recipe only when the repo already holds at least one example of the
thing, and name that example exactly: the function, table or list the new
thing goes into and one existing entry to copy, as `path#symbol`. "Add it to
the pricing file" sends the reader off to search; "add a function beside
`weekendRule` and list it in `RULES`" does not. A list of rules or a lookup
table inside a large file is an extension point too, and often the one
people most need. Three to eight recipes. Include the step people forget
(the registry, the export, the migration, the test).

## decisions.md

Why it is built this way, only where the repo itself records the reason: a
decision record, a comment, a commit message, a README.

```markdown
# Decisions

- **Prices are computed on the server at booking time, never stored on the
  client.** Reason, from the comment at `src/rentals/pricing.ts#quote`: ...
- **Jobs run in the API process, not a separate worker.** Reason not
  recorded. Seen in `src/server/index.ts#startJobs`.
```

Never invent a reason. "Reason not recorded" is a useful line: it tells the
reader the choice may be an accident. Link existing decision records rather
than restating them.

## glossary.md

Only when the project has words of its own, or calls a thing one name in the
product and another in the code. A short alphabetical table; leave out words
that mean here what they mean everywhere.

```markdown
| Term | Means here | In code |
|---|---|---|
| Rental | One customer's use of one bike, from pickup to return | `Booking`, in `src/rentals/types.ts#Booking` |
```

## planned.md

Only when something is promised and not built.

```markdown
# Planned, not built

Nothing on this page exists in the code yet. Each item says where the
intention is written down.

- Refunds through the payments provider. Said in `README.md` ("Roadmap");
  no refund code found under `src/payments/`.
```

The checker does not require paths on this page to exist. When an item is
built, an update moves it to the page that owns it.

## The agent block

Add this to each agent instruction file at the repository root, between the
markers, with the docs folder filled in. On a later run replace only what is
between the markers. A file that exists without the markers was written by
someone else: add the block to it only after the user says yes.

```markdown
<!-- fieldmanual:start -->
## Internal docs

How this codebase works is written down in `docs/internal/`. Read
`docs/internal/README.md` first, then only the page for the part you are
changing; to find it, search the docs for the folder's path
(`grep -rl 'src/rentals' docs/internal`).

- The code is the authority. If a page disagrees with it, fix the page.
- If your change makes a sentence on a page untrue (something moved, was
  added or was removed), correct the page as part of the same change.
- Every claim there names the file that proves it. Keep that when you edit:
  a path from the repository root in backticks, `path#symbol` for one
  function.
<!-- fieldmanual:end -->
```

When the checker has been installed in the repo, add one more bullet with
the command: `` Check them with `python3 docs/internal/check.py`. ``
