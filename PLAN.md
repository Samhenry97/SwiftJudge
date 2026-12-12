# SwiftJudge plan

SwiftJudge runs programming contests at swiftjudge.com: in-person or online, up to a few hundred teams. Admins set up problems and contests, judges review verdicts, runners deliver balloons, and teams submit code. Anyone with the audience link can watch the scoreboard without signing in.

There are two kinds of contest:

- **Open contests** are listed publicly. Anyone with a site account can join. They can be permanent or have a start and end.
- **Private contests** aren't listed anywhere. Admins create a login for each team, and only those logins can take part.

We looked at [open-contest](https://github.com/bjucps/open-contest) for features and workflows. We don't copy its code or architecture. Section 17 lists what it got wrong so we don't repeat it.

## 1. Stack and hosting

| Part | Choice |
|---|---|
| App | SvelteKit (Svelte 5 runes) on Cloudflare Workers |
| Records | D1 |
| Files | R2: source code, test data, outputs, PDFs, exports |
| Live state | One Durable Object per contest (`ContestRoom`) |
| Judging | Cloudflare Containers, one per `JudgeSlot` Durable Object, with isolate inside |
| PDFs | Cloudflare Browser Rendering |

- **Same Cloudflare account** as samhenry.me, so there's one Workers Paid plan. It gets its own Worker, D1 database, R2 bucket and Durable Object namespaces.
- **Cloudflare members have access to the whole account.** Contest staff never need Cloudflare access, because admin, judge and runner are roles inside SwiftJudge. Deploy tokens are scoped to the SwiftJudge Worker and bucket.
- **Spending cap in code.** Containers under the `durable_object` scheduling policy don't support `max_instances`, so the Worker enforces a site-wide maximum number of running slots across all contests (a site setting, for example 24). Slots only exist under fixed names, every slot stops when idle, and the Judges tabs (site and contest) list running slots with a stop button.
- **Dev uses the live D1 and R2,** like samhenry.me. The bindings in `wrangler.jsonc` are marked `remote: true`, so there's one database and local edits are live edits. Dev runs on port 5174, because samhenry.me's dev server uses 5173.

## 2. Roles

| Role | Scope | Can |
|---|---|---|
| Admin | Whole site | Everything: problems, contests, accounts, settings, exports |
| Contest admin | One contest | Run that contest: settings, teams, staff, clock, problems in it, and create its judge, runner and team logins |
| Judge | One contest | Edit that contest's problems, review and override verdicts, rejudge, answer clarifications, see real names |
| Runner | One contest | See and claim balloon deliveries |
| Team | One contest | Submit, run samples, query test boxes, ask clarifications |
| Audience | One contest, no sign-in | Watch the public board through an unguessable link |

### Two kinds of login

- **Site accounts** sign in with Google, GitHub, or a username and password. One per person, permanent. Used by site admins, practice users, open contest participants, and any staff who'd rather use their own account.
- **Contest logins** are a username and generated password that belong to one contest and carry one role: contest admin, judge, runner or team. They can't see or do anything outside that contest, and they stop working when an admin closes the contest. The rows stay, so results and audit history are kept.

Contest roles (contest admin, judge, runner) can be held either way: a site account given a role on a contest (`contest_staff`), or a contest login created with that role. Both get exactly the same permissions.

**Who creates contest logins:**

| Login role | Created by | Contests |
|---|---|---|
| Contest admin | Site admins only | Private |
| Judge, runner | Site admins and contest admins | Any |
| Team | Site admins and contest admins | Private |

So a site admin can hand a private contest to someone, for example a teacher running a school contest, without them needing a Google or GitHub account. That contest admin then creates their own judges, runners and teams.

**Contest login usernames** only need to be unique within their contest, so two private contests can both have a `team1`. People sign in from the contest's own page (`swiftjudge.com/c/<contest>/login`), which the login sheet prints, so the server always knows which contest a username belongs to. Admins can type any username, or generate them for many logins at once:

- **From a pattern** with placeholders filled from the team data, for example `{school}-{n}`, `{alias}` or `team{n}`. Names are lowercased, accents are removed and spaces become dashes.
- **From a CSV column,** when importing teams.
- A preview shows every username before anything is created, and flags clashes so the admin can fix them.

**Passwords** for contest logins are always generated: three short, common words joined by dashes, for example `maple-river-stone`. They're easy to read off a card and type, with no lookalike characters to mistake. The word list leaves out offensive and confusable words. An admin can reset any contest login's password, which signs it out everywhere. Passwords are stored only as hashes, so the admin sees each one once: right after the logins are created or the password is reset. That's when login sheets print.

One team login works on several devices at once, for teams whose members are in different places. Staff logins can too.

### Joining contests

- **Open contests:** a signed-in site account clicks "Join" and becomes a team of one. Teams of several people in open contests can come later.
- **Private contests:** admins add teams one at a time or by CSV import, then print the login sheets. There's no self sign-up.
- **Staff:** contest admins add staff by email (they get the role when they sign in with a matching site account) or generate contest logins for them.

### Copying a contest

A contest's kind is fixed when it's created. To let anyone submit to a private contest's problems afterwards, a site admin copies it as an open contest from its Manage page, rather than opening the original and mixing strangers into its results. Copies also cover running the same contest again with new teams.

- **What comes along:** settings, length, freeze, divisions (with new audience links) and the problem list with its letters and pinned versions. Problems belong to the site, so nothing is duplicated, and the shared version locks because a second contest uses it.
- **What stays:** teams, logins, staff, submissions, clarifications, announcements and pauses. The copy has no start time, so an open copy runs for good until someone schedules it on the Clock page.
- **No early leaks:** an open copy is refused until the original's problems are already public, which means it's over or closed, or it's an open contest whose problems are out. A private copy can be made any time.

### Sessions and security

- Google and GitHub sign-in use OAuth with PKCE. An account can link both, and add a password.
- **Site account passwords:** sign up with email, username and password, then confirm the email through a link. Forgotten passwords are reset through an emailed link. Email is sent with Cloudflare Email Sending, from `no-reply@swiftjudge.com`. Passwords need at least 10 characters and are checked against a list of common passwords.
- Sessions are random tokens in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. The `sessions` table stores only a hash of each token. Sessions can be revoked. Site account sessions last 30 days. Contest login sessions end when the contest is closed or the password is reset.
- All passwords are hashed (PBKDF2 through WebCrypto, which Workers support).
- Every permission check runs on the server against the session. Nothing the browser sends decides a role.
- Forms use SvelteKit's built-in CSRF origin check. JSON endpoints check the origin too.
- Password sign-ins are rate-limited per username (8 a minute), which is what keeps three-word passwords (about 170 million of them) safe enough for a contest. The per-IP limit is 300 a minute, because a school lab signs every team in from one address at once. It was 20 until step 10 showed a lab would lock itself out.
- Confirmation and reset emails are capped at 5 a minute per IP and 3 an hour per account. The account cap stops someone with many IPs from flooding one inbox. Past it, the page says the same thing but sends nothing.
- Password accounts can't sign in until they confirm their email, so a bot that signs up can't run code. Other ways in are Google, GitHub, or a contest login that staff made.

### Activity log

One table records what staff and admins do: who did it (site account or contest login), which contest, what action, what it affected, and when. For example: settings changed, clock paused, logins created or reset, clarification answered, rejudge started, problem edited, verdict overridden. Contest admins see their contest's log, and site admins see everything, filtered by contest, person or action. Team actions aren't logged here, except sign-ins. Verdict changes also go in the audit log (section 4.7), which stays the record for judging.

## 3. Architecture

```
Browser ──HTTP──▶ Worker (SvelteKit) ──▶ D1 / R2
   │                    │
   └──WebSocket──▶ ContestRoom DO (one per contest)
                        │  queue, board, claims, sockets
                        ▼
                  JudgeSlot DO "<contest>-judge-<n>"  ──▶ Container (judge agent + isolate)
                  JudgeSlot DO "<contest>-box-<n>"    ──▶ Container (sample runs, test box)
```

- **D1 is the record.** The contest DO holds live state in memory and rebuilds it from D1 when it wakes. If a DO restarts mid-contest, nothing is lost.
- **WebSockets** use the hibernation API, so hundreds of idle audience sockets cost almost nothing. Each socket carries its view (staff, one team, or public for one division), and the DO sends each one only what that view may see.
- **Sockets get in with tickets.** SvelteKit can't pass a WebSocket through, so `/live/<contest>` is answered in front of it (`src/lib/server/live.ts`, wired in by `scripts/worker-exports.js` in production and by the Durable Object Worker in dev, which Vite proxies `/live` to). That code only looks the contest up in D1, so an address for a contest that doesn't exist never creates a room. The page asks the room for a one-use ticket after checking the session or audience token (`/c/<slug>/live`, `/a/<token>/live`), and the room accepts a socket only with an unused ticket from the last minute. Tickets live in the room's storage, so they survive hibernation.
- **Sockets renew.** A socket keeps the view it opened with, so each one lasts 10 to 20 minutes (spread out so they don't all renew at once). The next broadcast after that closes it, and the browser gets a fresh ticket, which checks the session again. A judge removed from a contest stops getting the judge board within 20 minutes.
- **Board updates.** Anything that changes results, the clock, settings, teams or divisions calls the room's `changed`. The room rebuilds both boards from D1 at most once a second and sends a view only when its board changed.
- **Judges pull work.** A free `JudgeSlot` asks the contest DO for the next job. When a submission arrives, the DO wakes idle slots, and each woken slot keeps pulling until the queue is empty. No polling loops.
- **Leases:** every job handed out has a lease. If a slot dies mid-job, the lease runs out and the job goes back on the queue.
- **Two lanes.** Official submissions always go first. Sample runs and test box queries use their own smaller pool, so a burst of sample runs never delays real verdicts.
- **Pool size is a contest setting,** for example 8 judge slots and 2 box slots. An admin can change it mid-contest. Warm judges start 5 minutes before the start (`warm.leadMinutes`), so nobody waits through cold starts, and stop when it ends. `warm.judge` and `warm.box` keep fewer than the whole pool warm, and the rest start on demand.
- **A site-wide cap.** A `JudgeFleet` Durable Object counts running containers, and a slot takes a seat from it before starting one. Past the cap no new container starts and the job waits. Seats expire without a heartbeat, so a vanished slot can't hold one. A site admin sets the cap on the admin Judges tab, stored in the fleet, never above `MAX_JUDGES` in `wrangler.jsonc` (16 for now). Lowering it stops idle containers first, then busy ones, whose jobs go back on the queue. 0 turns judging off. The same tab sets practice's pool size (default 2) and warm count (default 0, since warm practice judges run around the clock).
- **Judges tabs.** The site tab shows every running container by contest, with its state, start time and instance size, and a stop button. Each contest's admin tab shows only that contest's containers, how full the site cap is, and a warning when the fleet turned one of the contest's judges away in the last 15 minutes, so its admins know to ask for a higher cap. A stopped judge starts again if work is waiting.
- **Idle seats give way to work.** Seats remember whether their slot is idle. When the fleet is full, a slot holding a job takes an idle slot's seat, and that slot stops its container. Warming never takes a seat. Without this, a warm judge with nothing to do held the last seat while sample runs waited in the box lane forever (found in step 8 with `MAX_JUDGES` at 1).
- **Idle judges stop.** A slot stops its container after 5 idle minutes, unless its contest is running and the pool is meant to stay warm. The container's own 10-minute inactivity timeout is a backstop.
- **How the classes ship.** adapter-cloudflare builds `_worker.js` without Durable Objects, so `scripts/worker-exports.js` adds `export * from` `src/lib/server/durable/index.ts` after `vite build`, and wrangler bundles them on deploy. `vite dev` can't host Durable Objects, so `pnpm dev` (`scripts/dev.mjs`) runs them in a second Worker under `wrangler dev`, points the dev server's bindings at it, and starts the judge image in local Docker. JudgeSlot talks to that container through `JUDGE_AGENT_URL` instead of starting a Cloudflare container.
- **Permanent open contests** have no start, so their slots start on demand and stop after a few idle minutes. The first submission or sample run after a quiet spell waits for a cold start (0.5 to 3.5 s in the spike). The UI shows "Starting a judge..." during that wait.

## 4. Judging

### 4.1 Containers and the sandbox

The spike (`spike/RESULTS.md`) showed this works: isolate gets writable cgroups in Cloudflare Containers and every limit below holds. The entrypoint sets up the cgroup tree itself, since there's no systemd.

**One judge per container, one vCPU per judge.** Each container runs one submission at a time on its own full vCPU. We don't run several sandboxes in one bigger container, because:

- Timing stays as steady as the spike measured. Parallel sandboxes would share cache and memory bandwidth.
- A crashed container loses one submission, not several.
- The agent stays simple, with no core pinning.
- Pools grow and shrink one judge at a time.

**Instance size:** a custom size of 1 vCPU, about 3 GiB memory and about 6 GB disk, passed to `start()`. That fits a Java submission plus compiling, and costs about half of `standard-2` (1 vCPU, 6 GiB), since memory is billed on reserved size. Cloudflare's docs allow it (section 19). If a custom container fails to start, the slot falls back to `standard-2` for an hour. CPU is billed on use, so it costs the same however judges are split. A 5-hour contest with 8 judges costs roughly $1 with the custom size, or $2 to $3 with `standard-2`.

Each container runs a small judge agent, written in Go, listening on a local port. The `JudgeSlot` DO drives it over that port. The container has no internet (`enableInternet: false`), so the DO fetches test data from R2 and pushes it in. The agent caches test data by content hash, so each container downloads a problem's data once. Sources go the same way: the request names the source by hash and the slot uploads it, so a large source never rides inside the request JSON. A submission's source is already a blob, a staff test run's becomes one, and a sample run's waits under `runs/<id>` in R2 only until the run comes back.

Every compile and run happens inside isolate, with these limits:

| Limit | How |
|---|---|
| Memory | cgroup v2 `memory.max`, set well below the container's own memory so the container never runs out |
| CPU time and wall time | Both, per run. Wall time catches programs that sleep or block |
| Processes | `pids.max`, which stops fork bombs |
| File writes | Read-only root, `RLIMIT_FSIZE` per file, and a size-capped tmpfs (for example 64 MB) as each box's working directory, so many small files can't fill the container's disk either |
| Output | Capped at the agent. Going over gives Output Limit Exceeded |
| Network | Empty network namespace inside the container, which has no internet anyway |
| System calls | isolate's built-in seccomp filter, as a second layer |

- Compiling uses its own, looser limits.
- Every submission gets a fresh box. Nothing persists between runs.
- **A submission can't take its container down.** The spike showed out-of-memory, fork bombs, huge output, infinite loops and sleeps all stay inside the box, and the container keeps answering. The container itself only dies from an agent bug, the agent using too much memory, or Cloudflare restarting the machine. Then the slot's Durable Object sees the exit through `monitor()`, the submission's lease expires so it goes back on the queue, and the container restarts (0.5 to 3.5 s).
- Total judging time per submission is capped (for example 3 times the sum of the time limits), so one slow program can't hold a slot for minutes.
- **Time limits use CPU time, never wall time.** CPU time varied about 3 to 4% between runs in the spike, with the slowest run up to 18% above the fastest. Wall limits are a backstop at 2 to 3 times the CPU limit. The problem editor suggests limits of at least 1.5 times the reference solution's time.
- **Near-limit TLEs get one automatic rerun.** If a test times out within 10% of the limit, it's run again, and the faster time counts. Judges see how close every TLE was.

### 4.2 Languages

Each language has a baseline profile: compile command, run command, version, and multipliers for time and memory. Java and C# need more memory and processes than C.

Starting set: C, C++, Java, Python 3, C#, Ruby, Visual Basic, Kotlin. Admins can add languages, disable them per contest, and see the exact version and compiler flags on a public page for teams.

C# and Visual Basic compile with the .NET SDK's Roslyn compilers and run on .NET, since Debian no longer ships Mono's VB compiler. Versions in the image (`judge/bin/sj-versions`): GCC 14.2, OpenJDK 21, Python 3.13, .NET 10, Ruby 3.3, Kotlin 2.5. The image is 2.3 GB.

All toolchains go in one container image at first. If cold starts get slow because of image size, split into per-language images, since the `durable_object` scheduling policy lets the DO pick an image at start.

### 4.3 Verdicts

| Verdict | Meaning |
|---|---|
| Accepted | All tests pass |
| Wrong Answer | Output doesn't match |
| Presentation Error | Right answer, wrong formatting |
| Time Limit Exceeded | Over the time limit |
| Memory Limit Exceeded | Over the memory limit |
| Output Limit Exceeded | Wrote too much output |
| Runtime Error | Crashed or exited with a non-zero code |
| Compile Error | Didn't compile. Teams see the compiler output |
| Judging Error | Something went wrong on our side. Always held for a judge |

- **Every test runs** on every submission, so judges see the full picture.
- **Teams and practice users see plain words,** not codes: "Accepted", "Wrong answer", "Too slow", "Crashed", "Too much memory", "Too much output", "Formatting", "Didn't compile" (`VERDICT_LABELS` in `src/lib/verdicts.ts`). The code shows on hover. The board keeps the codes, since it needs to be compact.
- **The overall verdict is the first failing test in test order.** No setting for this.
- **Time limit mode** is per test or total across tests. It's a contest setting that problems can override (section 5).

### 4.4 Comparing output

For problems without a custom checker:

1. Exact match: Accepted.
2. Match after normalising line endings, trailing spaces and trailing blank lines: Accepted. This is the default, but problems can turn it off and treat these as Presentation Error.
3. Match after collapsing all whitespace: Presentation Error.
4. The expected tokens appear in order, with extra fixed text around them (a leftover `Enter n:` prompt or a debug line): Presentation Error, held for a judge.
5. Anything else: Wrong Answer.

- Comparison is on bytes after UTF-8 decoding. Non-ASCII text is never replaced or dropped.
- Float tolerance (absolute and relative) is a problem setting.
- Problems can upload a custom checker instead. Checkers run in the sandbox too.

### 4.5 Auto or hold

Each verdict is either published automatically or held for a judge. This is a contest setting with per-problem overrides. Default:

| Verdict | Default |
|---|---|
| Accepted, Compile Error, TLE, MLE, OLE, Runtime Error | Auto |
| Wrong Answer | Auto |
| Presentation Error | Hold |
| Judging Error | Always hold |

A held submission shows "Pending" on the board until a judge confirms or changes it. Its team sees it exactly like a submission still being judged, because "held" on its own would hint at the verdict (only Presentation Error is held by default). Held submissions don't count toward penalties until a judge decides.

### 4.6 Judge workflow

- **Queue:** judges see held submissions, oldest first, with live claim status.
- **Claiming:** the contest DO handles one request at a time, so two judges can never claim the same submission. A claim expires after 10 minutes of inactivity. A judge can take over another judge's claim after confirming. The queue shows who is reviewing what.
- **Diff view:** side by side with whitespace shown, jumping to the first difference with context around it. Large outputs load in pieces from R2. Interactive problems show the transcript instead.
- **Per-test detail:** verdict, time, memory, stderr, exit code and signal for every test.
- **Override:** pick a new verdict and optionally add a note for the team.
- **Rejudge:** one submission, a problem, or a whole contest. Rejudging a problem shows a preview first: which verdicts would change and how the board would move. An admin applies or discards it. Rejudges run in the judge lane at lower priority than new submissions.
- **Download:** source plus each test's input, expected output, actual output and stderr, as a zip.

### 4.7 Audit log

Only official submissions are logged. Every verdict change gets a row: submission, old verdict, new verdict, who changed it (system, judge or rejudge), when and why. Sample runs are never stored.

## 5. Settings cascade

Each problem uses its own setting if set, otherwise the contest's, otherwise the system default. The editor shows whether each value is inherited or overridden.

| Setting | Levels |
|---|---|
| Time limit and time limit mode (per test or total) | Contest, problem |
| Memory limit, output limit | Contest, problem |
| Auto or hold per verdict | Contest, problem |
| Whitespace and float comparison | Contest, problem |
| Sample tie-breaker (count problems where samples passed) | Contest, problem |
| Penalty minutes per rejected attempt | Contest |
| Which verdicts count as attempts | Contest |
| Points per problem | Contest, problem |
| Test box query cap and query penalty | Contest, problem |
| Rate limits | Contest |
| Show tags to teams | Contest |

Settings are stored as JSON on contests and problems and checked with one schema in code. Code always reads settings through one `resolveSettings(system, contest, problem)` function.

## 6. Problems

- **Statements** are Markdown with KaTeX math, plus images in R2.
- **Tests** are ordered. Each test is a sample or hidden, and samples are shown on the problem page. Files live in R2, named by content hash.
- **Kinds:**
  - **Standard:** read input, write output, compare.
  - **Interactive:** an interactor talks to the solution through stdin and stdout (section 7).
  - **Test box:** the statement is hidden, and teams query a hidden program (section 7).
- **Problems belong to the site, not to a contest.** One problem can be in many contests. Each problem has one of three levels of visibility:

| Level | Who can see and use it |
|---|---|
| Contest only | Staff of the contests it's already in. Nobody else can find it or add it to a contest. |
| Shared | Also listed in the problem library, so staff of any contest can add it to theirs. Never shown to the public. |
| Archive | Also public in the practice archive (section 6.2). |

- **New problems start as contest only.** A contest admin who creates a problem for a private contest gets one that stays inside it.
- **Unlocking:** that contest's admins can move a problem to shared. They're also the only ones who can add a contest-only problem to another contest they run. A judge on the contest can edit it there but can't carry it elsewhere. Only site admins can publish to the archive, or move a problem back down.
- **Who can edit:** site admins, plus contest admins and judges of any contest that uses the problem.
- **Versions.** Each contest pins one version, so an edit made for one contest never changes another. A version is edited in place until it locks, so setting up a contest doesn't create dozens of versions. It locks when a submission is judged against it (the judge sets `frozen_at`), when a contest using it has started, when a second contest uses it, or when it's the archive's version. The next edit to a locked version copies it to a new version first, and the editor says so. The Versions page lists every contest using the problem and which version each one pins, with a button to move a contest to the newest version. Rejudges show which version they use.
- **Files** (tests, images, checkers) live in R2 once each under `blobs/<sha256>`, and rows hold only the hash. A new version copies rows, never data. Custom checkers use the Kattis output validator interface (exit 42 accepts, 43 rejects) and can bring helper files like `validate.h`.
- **Statements** are rendered on the server. Raw HTML is escaped and images can only point at the problem's own files, because staff of other contests can edit shared problems.
- **Problem package import.** Import the Kattis/ICPC problem package format (zip, up to 40 MB) with statements, samples, hidden tests, limits and checkers. Both the legacy and the 2023-07 layouts work, and LaTeX statements are roughly converted to Markdown for an editor to tidy. Export the same format.
- **Solutions** are kept with the problem, not a version, each with the verdict it should get (accepted, wrong answer, time limit and so on). Package import keeps single-file solutions from `submissions/<verdict folder>/`, export writes them back, and staff can save more from the Test tab. Adding one never starts a new version.
- **Test tab.** Anyone who can edit a problem can run code against every test of any of its versions, including one still being edited: pasted code, a file, or the kept solutions, one at a time or all at once. A test run isn't a submission. Nothing goes in D1, so it never locks a version, enters the audit log or touches a board. The practice room queues it behind official submissions and rejudges, in its box lane under the site-wide container cap, keeps a small record of it in Durable Object storage (the source is a blob in R2, so the record holds only its hash) with failing output in R2, and deletes both after an hour. The tab shows per-test results with the diff view, flags a kept solution whose verdict doesn't match, and suggests a time limit of at least 1.5 times the slowest accepted test. Standard problems only until step 7.
- **Contest problems** get a letter and the divisions that include them. Each letter gets a pastel colour from its place in the contest (A is always the first colour), used on team pages, the scoreboard and the contest list. There are no balloon colours.
- **Tags** describe the topic, for example `graphs`, `dynamic programming` or `greedy`. Admins manage one shared tag list so the same idea doesn't end up under three spellings. Problems also get an optional difficulty (1 to 5).

### 6.1 Tags in contests

Tags can give away the solution, so each contest has a **show tags to teams** setting, off by default. When it's off, tags never reach teams or the audience, in pages, JSON or WebSocket messages, the same way masked names are handled. Staff always see tags.

### 6.2 Practice archive

A public problem list where anyone with a site account can solve problems outside any contest.

- **Search and filters:** search titles and statement text (D1 full-text search), filter by tag (a dropdown you can type into), difficulty and kind, and a "Hide solved" switch. There's no contest filter, since each contest's page lists its own problems. Click a column heading to sort by title, difficulty, solvers or success rate, and click it again to reverse it. Success rate is the share of people with a judged practice submission who solved it.
- **Tags in the archive** are hidden behind a "Show tags" switch that each user can turn on, so nobody gets spoiled by accident. It's saved on the account (`accounts.show_tags`), or in a cookie for visitors who aren't signed in.
- **Anyone can browse** the list and statements. Running and submitting need a site account, and contest logins can't use practice.
- **What appears:** only problems an admin has published to the archive. Each archived problem pins a version, like a contest does. A problem used in a contest that hasn't ended stays out of the archive until the contest is over, even if it's published, so nothing leaks early.
- **Practice submissions** go through the same judging as contest submissions, in the box lane with sample runs, behind official contest submissions. Judges start on demand and stop when idle, like permanent open contests. Practice verdicts are always automatic, and anything a contest would hold shows its automatic verdict.
- **Progress:** each user sees which problems they've solved, their attempts, and their past submissions. Each problem shows how many people solved it. There's no board, streak or ranking.
- **Sample runs, custom input and test box queries** work the same as in contests. Rate limits apply per user.
- Practice submissions aren't part of any contest, so they never appear on a board or in a contest's audit log.
- **Where it lives:** `/practice` lists problems, `/practice/<slug>` is the problem page with the editor, and `/practice/submissions` lists your own. Practice jobs go through a room DO named `practice`, which uses the site's default settings.
- **Search** uses the `problem_search` FTS5 table, kept in step with a problem's archive version when an admin publishes it or changes its visibility.

## 7. Interactive problems

### 7.1 Interactor

- The interactor and the solution run in two separate isolate boxes, joined by pipes both ways.
- The interactor's exit code gives the verdict. It can also write a judge-only message. Sample runs and custom input never show it, or a custom checker's message, to teams. Only the agent's own idle-limit hint gets through.
- Wall-time limit on the pair, plus an idle limit, so a solution that forgets to flush gets a clear "Idle limit: did you flush?" message instead of a vague TLE.
- A capped transcript of the exchange is saved for judges, for failing tests only, next to where a standard problem keeps its output.
- The judge agent runs both boxes and relays the pipes itself, so it can record the transcript, count output and notice when both sides go quiet. The idle limit is the time limit plus a second, and at least two seconds. An idle stop counts as TLE, whatever the interactor says after it.
- Samples can come with a `.interaction` file (Kattis format: `<` lines are what the interactor sends, `>` lines are what the solution sends). The problem page shows it in place of sample input and output. Import and export keep it.

### 7.2 Test box

- The statement says what the program takes, not what it does. Teams send input and get the hidden program's output.
- Queries run in the box lane, in the same sandbox as everything else.
- Per-contest and per-problem settings: query cap, rate limit, and whether queries add penalty time.
- Teams solve it with a normal submission, judged against hidden tests.
- The box sits in the statement column, after the samples, with one line of limits under it: input size, rate, queries left, penalty, and how many queries are kept.
- Storage is bounded. Queries are rows in `testbox_queries`, holding the first 4 KB of the input and output. Each team (or practice account) keeps contents for its newest 20 queries per problem. Contests keep a row with no contents for each older query, since penalties count the queries sent before the solve. Practice deletes older rows. The cap reads `testbox_counts`, which only goes up, so trimming never gives anyone extra queries. Nothing goes to R2.
- Judges see recent queries on the contest's **Test box queries** tab, filtered by problem or team, mainly to settle disputes. Older queries show only their time. The tab only shows when the contest has a test box problem.
- The penalty for queries (`testbox.queryPenaltyMinutes`) is a setting now, and scoring uses it in step 7.

## 8. Team experience

- **Problem page:** statement, samples, limits, language versions, and a code editor with an upload option. It uses nearly the whole screen width, with the statement on the left and the editor on the right, split by a divider you can drag (saved in the browser's localStorage). The limits carry icons and labels. Try it comes before Submit, with the first sample already in the input box.
- **Difficulty** is stored as 1 to 5 and shown as a name with a five-bar meter: Warm-up, Easy, Medium, Hard, Expert (`src/lib/difficulty.ts`).
- **Sample runs:** one input box with buttons above it, one per sample, plus a "Run all samples" button.
  - A sample button fills the box. Teams can run it as is or edit it first.
  - If the input still matches a sample, the result shows the expected output with a diff.
  - Edited input is custom input. Only their output shows.
  - Every run shows stdout, stderr, time and memory.
  - Nothing about sample runs is stored beyond rate limit counts. A run job (sample run, custom input or test box query) lives only in the room DO's memory, under the key `x:<id>`, in the box lane. The source waits in R2 under `runs/<id>`, and the Worker deletes it when the run returns. The Worker request waits up to two minutes for the answer. If the DO restarts, the run is lost and the page asks you to try again.
- **Submissions:** live verdict updates over the WebSocket, per-test results for samples only, compiler output on Compile Error, and judge notes on overrides.
- **The result card.** Submitting keeps you on the problem page. A card under Submit shows a progress bar while the judge works, then the verdict in plain words with one line on where it failed: "on sample 2" or "on a hidden test", never a hidden test's number.
  - The bar never shows how many tests there are. Each test takes a share of the bar by its input size, and the judge reports progress in batches every 250 ms, so tests that end close together arrive as one step.
  - Pacing is real: the agent streams one line per test (`POST /judge` answers with newline-delimited JSON), the slot passes progress to the room, and the bar moves at the judge's speed. It takes at least 1.8 s end to end, so a fast run still reads as a run, and it creeps forward during a long test.
  - Progress lives only in the room's memory. Contest teams get it over the feed socket, sent only to their own sockets. Practice pages ask `/practice/s/<id>/status` every 400 ms while judging. Rejudges show none.
  - A held verdict stays on "Checking results" with a full bar, which looks the same as the moment before any verdict arrives.
- **Clarifications:** ask about a problem or the contest in general. Answers go to the asking team or to everyone. Answers sent to everyone never show who asked. Judges have canned answers ("Read the problem statement.", "No comment."). Judges answer on the judge area's **Clarifications** tab, and the contest tabs show how many are waiting. Teams see a count of answers they haven't opened yet.
- **Announcements** from judges show as a banner and stay in a list. A team can close the banner, and the next announcement brings it back.
- **Team pages** live under `/c/<contest>`: the problem list, `/p/<letter>` (statement, editor, sample runs, test box, your submissions), `/submissions`, `/s/<id>` and `/clarifications`.
- **Contest mode.** Every contest page except the login (team pages, `/board`, `/judge`, `/admin`) sits in the `(contest)` route group and shares one layout. Its header replaces the site header: contest name, team, clock, theme toggle and account menu. Below it come the contest tabs, with Judge and Manage showing their own tabs as a second row. Problem pages swap the tabs for a letter switcher. The feed socket and banners stay up across all of these pages, so staff see the clock and open clarifications while they judge or manage.
- **Getting back to a contest.** On site pages, an account that's on a team or staff in a running contest sees a "Back to" link in the header (`activeContest` in `src/lib/server/contests.ts`). Contest logins already go straight to their contest from `/`.
- **The feed.** Team pages don't show the board, so their socket gets a small feed instead (`FeedMessage` in `src/lib/board.ts`, about 1 KB): the clock, announcements, and for a team its own submissions and the clarifications it may see. Staff get a count of open clarifications. The room builds the feed from the same D1 read as the boards, so it costs nothing extra.
- **Joining open contests:** a signed-in site account clicks "Join" on the contest page and becomes a team of one under its display name, picking a division if the contest has any.
- **Countdown:** before the start, teams see a countdown and no problems.
- **After the end:** teams can keep submitting and get verdicts, but nothing changes the board. A banner says the contest is over and that new submissions don't count, and those submissions are marked "after contest" everywhere they appear.
- **Contest list:** `/contests` has one list of open contests plus, for a signed-in account, any contest it's staff on or has joined. Running contests come first, then upcoming ones by start, then permanent ones, then finished and closed ones. Each row has a line with the problem count (hidden from non-staff before the start, since it says how many problems are coming), team count, divisions and, for upcoming contests, the exact start. On the right: the staff role or "Joined", then the time ("in 3 days", a ticking "1h 12m left", "Paused", or the date once it's over). On contests you joined, once they start, there's also one pill per problem in your division, filled with its letter colour if you solved it (a "7/15" count past 12 problems), and your place, in your division if you have one, once it's over and the board is unfrozen. Places come from the contest room, and only for finished contests. Private contests never appear in public lists.
- **Practice:** the problem archive (section 6.2) sits next to the contest list in the main navigation.
- **Home page:** signed out, a pitch with the swift large on its dark tile, three short feature cards and the open contests that are running or coming up. Signed in, a dashboard: a banner with your name, problems solved out of the archive's total, practice submissions and your contest count, then your contests, open contests you could join, and your practice (problems you tried and haven't solved, popular ones to try next, latest submissions). Solved and tried count only problems the archive shows now. Contest logins still go straight to their contest.

### 8.1 Notifications

A verdict is the thing a team waits for most, so it has to reach them fast even when they've switched to another tab or app. Staff need to hear about work waiting for them and about judging trouble.

- **Verdicts go straight out.** When a judge's result is in D1, the room sends a small `submission` message to that team's sockets at once (`SubmissionMessage` in `src/lib/board.ts`). It doesn't wait for the one-second broadcast that rebuilds the boards. The full feed follows and says the same. The room also drops its cached boards, so a page loaded in that second shows the verdict too. A held verdict still looks like judging.
- **Sockets come back quickly.** Background tabs run timers late (Chrome about once a minute after five hidden minutes), so the backoff alone could leave a dropped socket down for a minute. Coming back to the tab, focusing the window or the network returning reconnects at once. An open socket gets a ping, and one that doesn't answer within 4 seconds is replaced, since sockets die quietly when a laptop sleeps (`src/lib/live.svelte.ts`).
- **Worked out in the browser from the feed.** The feed already carries only what a viewer may see, with masking applied, so notifications can't leak anything the page wouldn't show. `src/lib/notes.ts` compares a snapshot of what the browser last showed with each new feed message. The snapshot lives in localStorage per contest and viewer, so a verdict that landed while the tab was closed shows when you come back, and a reload never shows one twice. The first visit only sets the baseline.
- **Toasts on every contest page,** in the corner, from the contest layout (`src/lib/components/Toasts.svelte`). Verdicts, answers, announcements and alerts stay until closed. The rest fade after 8 seconds. While the tab is in the background, its title shows a count and the latest one, like "(1) Accepted on C".
- **Browser notifications** are opt-in. A team is offered them after its first submission and staff on their first visit, never with a permission popup on page load. The bell in the contest header turns them on or off and sets the sound (off by default). They only fire when the page isn't in front.
- **A service worker shows them** (`src/service-worker.ts`), because Chrome on Android can't show notifications any other way. It skips a notification when a tab on the same contest is focused and shows each event once however many tabs are open. Clicking one focuses the tab on that page, moves a tab already in the contest there, or opens a new one. It has no fetch handler and caches nothing: a stale page or build mid-contest is worse than a missing notification.
- **Teams hear about:** verdicts, a verdict changed by a rejudge or override, answers to their questions and answers sent to everyone, announcements, the contest pausing and resuming, their own extension, the freeze, and 15 and 5 minutes left (only the closest mark, so arriving with 4 minutes left doesn't also say 15).
- **Judges hear about:** new held submissions and new clarifications. The staff feed carries both lists, newest 50 of each.
- **Managers also hear about:** Judging Errors, a submission waiting more than 30 seconds for a judge (the room checks with its alarm), and the site's judge cap turning one of the contest's judges away (the fleet tells the room, at most every 5 minutes).
- **Runners** will hear about new balloons and balloons to take back once balloons are built.
- **Later: Web Push,** to reach people who closed the tab. It needs VAPID keys, a subscriptions table and payload encryption in the Worker, plus a `push` handler in the service worker. On iPhones it only works once the site is on the home screen. Worth it for staff more than teams, after the practice contest.

## 9. Scoreboard

### 9.1 Scoring

Scoring is a pure function: (submissions, contest settings) → standings. The DO reruns it after every verdict, override, rejudge or unfreeze, so all of those behave the same way.

ICPC defaults:

- Rank by problems solved, then penalty time, then the time of the last solve.
- Penalty is the solve time in minutes plus 20 minutes per rejected attempt before the solve.
- Compile errors don't count as attempts.
- Tied teams share a rank, and the next rank skips (1, 1, 3).
- First solve of each problem is highlighted.

Points per problem and the sample tie-breaker are optional settings. Partial scoring by subtask can come later without changing the design.

**Permanent open contests** have no start, so solve time means nothing. They rank by problems solved, then rejected attempts, then who reached that count first.

### 9.2 Freeze and reveal

- The DO keeps two boards: the judge board and the public board.
- After the freeze time, new submissions show as pending on the public board. Teams still see their own verdicts.
- The frozen board gets a cool frosted tint and a "Frozen at 4:00" banner.
- The public board shows everything again once an admin unfreezes it (`contests.unfrozen_at`, on the Clock tab). The admin can freeze it again.
- At the end an admin unfreezes at once or runs the reveal (Manage, Reveal, linked from the Clock tab once the contest is over). Each step shows one hidden cell: the lowest team on the public board with frozen results, its first such problem from the left. Unofficial teams sit at the bottom, so they go first. The step runs in the contest room, the cells shown so far are kept in `contests.reveal`, and the audience link follows along. Space or the right arrow steps. After the last cell the board unfreezes.

### 9.3 Divisions

- Each team belongs to a division, for example High School or College.
- Each division picks which contest problems it gets and has its own board, audience link and problemset PDF.
- Divisions share the contest clock and freeze time.

### 9.4 Name masking

- A contest setting. When it's on, every team gets an alias like `C01`, kept for the whole contest. Prefixes can be set per division, for example `H01` and `C01`.
- **Aliases are assigned in random order,** never by name or school, so `C01` gives nothing away.
- **Real names** are shown to admins and judges only. Teams see their own name next to their alias. Runners see alias and seat.
- **Masking happens on the server.** Data sent to teams and the audience never contains real names.
- **Login usernames are random,** not based on the team's name.
- **IDs never contain names.** Submission and team IDs are random.
- **Unmasking** at the end is optional, either automatic when the board unfreezes (the `unmaskOnUnfreeze` setting) or by an admin at the awards (`contests.names_shown_at`, on the Clock tab).
- **Aliases** are given out by the contest room when masking is on: random order, numbered per division prefix (`T` without one), wider than two digits past 99 teams. Admins can edit them on the Teams tab, and clearing one gets a new one.
- **Exports:** public standings use aliases, judge exports use real names.

### 9.5 Audience view

- An unguessable link per contest, and per division.
- Shows the public board only, always frozen during the freeze, always masked if masking is on.
- Projector mode: full screen, large type, auto-scrolls long boards. An admin can lock the projector to light or dark mode.

### 9.6 Unofficial teams

Staff can solve during their own contest without pushing real teams down. A team marked unofficial (`teams.unofficial`) still shows on the board, but below everyone else:

- **Placement:** official teams come first with their usual ranks. Under them a labelled "Unofficial" divider starts a second section, where unofficial teams are ranked 1, 2, 3 among themselves by the same rules. Their ranks are muted, so a 1 there doesn't read as first place. Each division's board has its own unofficial section.
- **Who's unofficial:** a site admin or one of the contest's staff who joins an open contest. A team the account already has also becomes unofficial when the account is added as staff or claims a staff invite. Admins can switch any team on the Teams tab, for example a guest team, a staff member using a private contest's team login, or a runner who should compete after all.
- **Same rules otherwise:** they freeze, get aliases when masking is on, and are revealed like any other team. The reveal works up from the bottom, so their section goes first.
- **They don't count:** no first solves, no part in the problem stats teams see, no place on the contest list, and no balloons.
- **Setting:** "Show unofficial teams on the public board" (`showUnofficial`), on by default. When it's off, teams and the audience don't see them, but an unofficial team still sees its own row. Staff always see them on the judge board.

## 10. Contest clock

- Contest time is wall time since start, minus pauses (`contest_pauses`). Teams can't submit while the contest is paused.
- The start can move freely before the contest starts. After that it can only move while there are no submissions, because each submission stores its contest time. Pause or extend instead.
- The Clock tab sets the start, the length and the freeze (as time before the end, stored as `freeze_at_ms` contest time, so an extension doesn't move it).
- **Admins can pause, resume, extend or shift the start** before or during the contest. Every client gets the change over the WebSocket.
- **Per-team extensions** (for accessibility) push back that team's end time only. The board treats their late solves normally.
- **The server is the only clock.** Clients show times corrected for the gap between their clock and the server's.

## 11. Balloons

- Each team's first solve of a problem creates a delivery: team (alias and seat), problem letter, and a flag if it's the first solve overall.
- Runners claim deliveries the same way judges claim submissions, then mark them delivered, on the Balloons tab (runners, judges and admins). They see the alias and seat when names are masked. There are no balloon colours: each problem's letter colour stands in.
- Setting: whether balloons keep coming during the freeze (`balloonsDuringFreeze`, on by default). When it's off, frozen solves get balloons once the board unfreezes.
- Overturning an Accepted verdict flags the delivery so the runner can take the balloon back.
- The contest room keeps balloons in step with the board after every rebuild (`src/lib/server/balloons.ts`), so verdicts, overrides, rejudges and unfreezes all work the same way.

## 12. Printing

- **Problemset PDF.** When the problems are ready, an admin clicks "Lock problemset". Browser Rendering prints a dedicated print page to PDF: cover page, one problem per page starting on a new page, problem letters, limits, sample tables and rendered math. The PDF is saved to R2 with the problem versions it used. Each division with its own problem set gets its own PDF. Editing a problem after locking shows a warning that the PDF is out of date.
- **Problemset PDF, as built:** the Problemset tab locks each part (one per division, or one for everyone) and prints it with Browser Rendering's `pdf` quick action from standalone HTML (`src/lib/server/problemset.ts`): images inlined, KaTeX and fonts from jsDelivr, US letter. The PDF goes to R2 under `problemsets/`, and `problemset_locks` keeps the versions. The tab, the contest's Problems tab and the problem editor warn when a lock is out of date. Preview shows the same HTML. `pnpm dev` doesn't pass the Browser Rendering binding through, so locking only works on the live site.
- **Problemset page breaks:** a sample stays whole and moves to the next page if it doesn't fit. A sample over 40 lines splits between lines, with its header row repeated. Samples whose lines are wider than 44 characters print input above output at full width, so grids and pictures don't wrap, and lines over 92 characters print smaller. Headings stay with the text after them, paragraphs keep at least 3 lines on each side of a break, and images, formulas, code blocks and list items don't split.
- **Problemset cover and sponsors:** the Problemset tab sets the cover (`contests.cover`, read through `coverOf` in `src/lib/cover.ts`): on or off, a subtitle, markdown instructions, a boxed warning ("Do not open until told to." by default) and a double-sided switch. The cover doesn't list the problems, so nobody learns their names before the start. Sponsors (`sponsors` table) have a name, a logo, an optional link and a "large" flag for headline sponsors, in an order the admin sets. Logos are PNG, JPEG, GIF, WebP or SVG up to 2 MB, stored once under `logos/<sha256>` and served from `/logos/<hash>` with a sandbox CSP, so an SVG opened on its own can't run scripts. They print along the foot of the cover and under the printed standings, and the projector shows them before the start and once the board is final. Copying a contest copies its cover and sponsors. Changing the cover or sponsors marks a locked PDF out of date (`problemset_locks.cover_hash`). Preview has a greyscale option for black and white printers.
- **Double-sided printing:** Chrome ignores `break-before: right` when it prints to PDF, so each problem title is a top-level heading, Chrome writes a PDF outline (`outline: true`), and `finishProblemset` (`src/lib/server/pdf-pages.ts`, pdf-lib) reads where each problem starts and inserts a page saying "This page is intentionally blank" before any that would land on a left-hand page. It stamps the page numbers too, so they count the blanks. The outline also gives the PDF one bookmark per problem.
- **Login sheets.** Printed when logins are created or passwords reset, since passwords can't be shown later. One card per login: the contest's sign-in address, role, username, password, and for teams the alias and real team name, with cut lines between cards. Each batch of logins has one role, so team cards and staff cards always print separately. Decided: the browser prints these (Print login cards, then Save as PDF), so passwords never go to Browser Rendering or R2.
- **Print styles** are always light, whatever mode the screen is in.

## 13. Rate limits

Per team, counted in the contest DO, with contest settings for each. In practice the limits are per account and counted in the `practice` room:

- Official submissions (1 per 10 seconds per problem by default, so a team that spots a typo just after submitting can send the fix quickly)
- Sample runs (for example 10 per minute)
- Test box queries (rate plus the per-problem cap)
- Clarifications
- Source file size: 8 MB by default, up to 16 MB. Teams may send precomputed tables, and sources live in R2, so the limit only guards the browser and the form post. The editor shows the size against the limit, and pages show only the first 256 KB of a source.

The team sees how long to wait, not just "too many requests".

## 14. Exports

- Final standings as CSV and as a printable page, per division, masked or unmasked. They come from the judge board, so the freeze never hides anything. Unofficial teams are marked and placed after the official ones.
- A full contest archive to R2: settings, problems, submissions, verdicts, audit log and clarifications. One zip under `archives/<contest>/`, with sources up to 32 MB in total, and no audience tokens or password hashes.
- Per-team results summary for coaches: a printable page, one team per page, with real names.
- All on the Exports tab (`src/lib/server/exports.ts`).

## 15. Data model (D1)

IDs are random (ULIDs). Times are UTC milliseconds.

| Table | Key columns |
|---|---|
| `accounts` | id, username, display_name, email, email_verified_at, password_hash (optional), is_admin, avatar_key, avatar_provider (google, github, upload or none), show_tags |
| `account_identities` | account_id, provider (google or github), provider_user_id, picture (the provider's picture URL) |
| `contest_logins` | id, contest_id, role (contest admin, judge, runner or team), username (unique per contest), password_hash, created_by, disabled_at |
| `email_tokens` | token_hash, account_id, purpose (confirm or reset), expires_at |
| `activity` | id, contest_id, actor (account or contest login), action, target, details (JSON), at |
| `sessions` | token_hash, account_id or contest_login_id, expires_at |
| `contests` | id, slug, name, visibility (open or private), starts_at (null if permanent), duration_ms, freeze_at_ms, settings (JSON), audience_token, unfrozen_at, names_shown_at, reveal (JSON, while the reveal runs), state |
| `contest_pauses` | id, contest_id, paused_at, resumed_at (null while paused) |
| `contest_staff` | contest_id, account_id or invited_email, role (contest admin, judge or runner) |
| `divisions` | id, contest_id, name, alias_prefix, audience_token |
| `teams` | id, contest_id, division_id, account_id or contest_login_id, name, affiliation, alias, seat, extension_ms, unofficial |
| `languages` | id (like `cpp`), name, version, source_name, extensions, compile_cmd and run_cmd (argv JSON, `{memory_mb}` allowed), time_factor, memory_factor, max_processes, editor_mode, notes, enabled, ord |
| `problems` | id, slug, visibility (contest only, shared or archive), created_by, current_version, difficulty, archive_version, archived_at |
| `problem_versions` | problem_id, version, title, statement_md, kind, settings (JSON), programs (JSON: checker, interactor, testbox, each a blob hash, language and extra files), created_by, updated_at, frozen_at |
| `problem_files` | problem_id, version, name, kind (image or attachment), hash, size, content_type |
| `problem_solutions` | id, problem_id, name (unique per problem), language_id, expected verdict, source_hash, source_size, created_by |
| `problem_search` | FTS5 table over archived problems' titles and statement text |
| `tags` | id, slug, name |
| `problem_tags` | problem_id, tag_id |
| `problem_tests` | problem_id, version, ord, name, is_sample, input_hash, answer_hash, input_size, answer_size, interaction_hash (sample transcript for interactive problems) |
| `contest_problems` | contest_id, problem_id, version, letter, color, divisions (JSON) |
| `submissions` | id, contest_id and team_id (both null for practice), account_id (practice only), problem_id, version, language_id, source_hash, contest_time_ms, after_contest, state (queued, judging or done), verdict, published, time_ms, memory_kb, compile_output, judge_message, note, lease_token, lease_expires_at, attempts, claimed_by, claim_expires_at, row_version |
| `test_results` | submission_id, ord, verdict, time_ms, wall_ms, memory_kb, exit_code, signal, slower_time_ms (near-limit rerun), skipped, message, stderr, output_key |
| `verdict_changes` | submission_id, contest_id, from and to verdict, from and to published, reason (judged, rejudge, confirm or override), by account or login, rejudge_id, note, at |
| `rejudges` | id, contest_id, scope, problem_id or submission_id, preview, state (running, ready, applied or discarded), total, done, created_by |
| `rejudge_items` | rejudge_id, submission_id, version, state, lease, attempts, old_verdict, new_verdict, result (JSON), applied_at |
| `testbox_queries` | id, contest_id and team_id (both null for practice), account_id (practice only), problem_id, version, input_bytes, output_bytes, input and output (first 4 KB, null once trimmed), verdict, time_ms, contest_time_ms, created_at |
| `testbox_counts` | asker (`team:<id>` or `account:<id>`), problem_id, count. Only goes up |
| `clarifications` | id, contest_id, team_id, problem_id, question, answer, public, answered_by |
| `announcements` | id, contest_id, body, at |
| `balloons` | id, contest_id, team_id, problem_id, first_solve, claimed_by, claimed_by_name, claimed_at, delivered_at, revoked_at, returned_at |
| `problemset_locks` | id, contest_id, division_id, pdf_key, pdf_size, versions (JSON), locked_by, locked_by_name, locked_at |

- **Nothing is deleted automatically,** except staff test runs, which last an hour (section 6). Contests, submissions, logs and files stay until an admin deletes them. Deleting a contest asks for confirmation and writes the archive export to R2 first.
- Outputs are stored in R2 only for failing tests and only up to the display cap. Accepted runs keep times and memory only.
- `row_version` guards judge edits: an override sent against an old version is rejected with "Changed by another judge, reload."

## 16. Design

The samhenry.me palette, made more professional.

- **Palette:** dark teal base, leaf-green accent, cream text, with sky, sun, coral and berry for states.
- **Shapes:** 1.5px ink outlines, 2px hard offset shadows, 8px corners.
- **Depth:** a soft green glow behind the top of every page, a faint top-to-bottom shade on cards and a see-through, blurred sticky header. Gradients sit behind the hard outlines and shadows and never replace them. The scoreboard, projector and verdict colours stay flat.
- **Type:** a grotesk for headings (Bricolage Grotesque or Space Grotesk), Inter or Geist for body text, JetBrains Mono for code, times and scores. Tabular numbers on the board.
- **Light and dark mode.** System setting by default, a toggle in the header, saved in a cookie so the server renders the right mode without a flash. Components only use named colours (`--surface`, `--text`, `--verdict-accepted`), and each mode sets its own values. Light mode uses darker shades of the verdict colours so they stay readable as text on white.
- **Verdict colours,** always shown with a short label so colourblind users can tell them apart:

| Verdict | Colour |
|---|---|
| Accepted | leaf green |
| Wrong Answer | coral |
| Time Limit | sun yellow |
| Runtime Error | berry |
| Presentation Error | orange |
| Compile Error | grey |
| Pending | sky blue |

- **Freeze:** frosted sky-blue tint and a banner. Pending cells pulse unless reduced motion is on.
- **Logo:** a simple swift silhouette that also works as a small icon.

## 17. Lessons from open-contest

What it got wrong, and what we do instead:

| open-contest | SwiftJudge |
|---|---|
| Admin check reads a cookie the browser sets | Roles checked on the server against the session |
| Plain-text passwords, user ID as the login cookie | Hashed passwords, random revocable session tokens |
| Any team can read any submission, IDs are guessable | Ownership checks on every read, random IDs |
| Debug on, CSRF off, hardcoded secret key | Production config, CSRF checks, secrets in Wrangler |
| Docker socket mounted in the web app | Web app has no access to the judges' machines |
| No wall-time, process or disk limits | isolate limits on every run |
| One memory cap for all languages, no MLE verdict | Per-language baselines, distinct MLE |
| Non-ASCII output turned into `?` before comparing | UTF-8 comparison |
| Judging blocks the web request | Queue in the DO, judges pull work |
| JSON files and in-memory dicts | D1 and R2 |
| Board recomputed from every submission on each page load | Board kept live in the DO |
| Scoreboard turns off instead of freezing | Real freeze and reveal |
| Compile errors deleted | Every verdict kept, audit log for overrides |
| One "current" contest | Many contests at once |
| Names masked by hand with usernames | Masking built in |

## 18. Build order

1. **Spike: judging in Containers.** Done on 2026-12-10, see `spike/RESULTS.md`. isolate works, every limit holds, and CPU timing is steady enough.
2. **Skeleton.** Done on 2026-12-10 and deployed to swiftjudge.com. SvelteKit app, D1 schema and migrations, Google, GitHub and password sign-in with email confirmation, contest logins with username patterns, sessions, roles, the activity log, the design tokens with light and dark mode, and the layout.
3. **Problems and languages.** Built on 2026-12-10 and deployed. Problem editor, versions, tests in R2, statement rendering with math, package import and export, language profiles.
4. **Judging.** Built on 2026-12-10. Staff test runs and kept solutions on the problem's Test tab added on 2026-12-11. The judge image passes its smoke test in local Docker (all 8 languages and every verdict), but nothing has run in Cloudflare containers yet. The board preview for rejudges waits for scoring in step 7. Contest DO queue, `JudgeSlot` pool, judge agent, comparison, verdicts, auto or hold, audit log, judge queue with claims, diff view.
5. **Interactive and test box problems.** Built on 2026-12-11 and deployed. The judge agent runs interactors with transcripts and an idle limit, and runs sample runs, custom input and test box queries. The judge image passes its smoke test in local Docker. Judges see transcripts and the test box query log. Contest teams get the query form with the team side in step 8.
6. **Practice archive.** Built on 2026-12-11 and deployed. Search and filters, the show tags switch, the problem page with CodeMirror, sample runs, custom input, test box queries, submissions and progress. Problems in a contest that hasn't ended stay hidden.
7. **Live contest.** Built and deployed on 2026-12-11. Migration 0008. Sam has checked the board in a browser. The sample tie-breaker counts in scoring: among teams still tied after score, penalty and last solve, more problems with a judged submission that passed every sample ranks higher, for problems with the setting on. Boards are sent whole (about 50 to 100 KB for 300 teams). Scoring, both boards, freeze, divisions, masking, audience link, projector mode, clock controls.
8. **Team side.** Built and deployed on 2026-12-11. Migration 0009 (clarifications and announcements). Tested locally with `LOCAL=1 pnpm dev` and `scripts/seed-local.mjs`, which now also seeds a running contest with two team logins. Submit, live verdicts over the feed socket, sample runs and custom input, test box queries, clarifications, announcements, rate limits, joining open contests, and contest states on the contest list.
   - Notifications (section 8.1) built on 2026-12-11: verdicts sent straight to the team, quick reconnects, toasts, browser notifications through a service worker, and staff alerts. Tested end to end in headless Chrome with `LOCAL=1 DEV_COPY=2 pnpm dev --port 5175`: a background tab showed the verdict about 120 ms after submitting, with a browser notification. Not deployed.
9. **Contest day extras.** Built on 2026-12-11, not deployed yet. Migrations 0012 (balloons, problemset locks, `contests.reveal`) and 0013 (cover and sponsors) are applied to the live database. Problemset and login sheet PDFs, balloons and runners, rejudge with preview, reveal, exports. Balloons skip unofficial teams and exports mark them (section 9.6).
   - Unofficial teams (section 9.6) built on 2026-12-11. Migration 0011, which also marks teams that site admins and staff already joined.
   - Rejudge previews show how the judge board would move: each team's place, solves and penalty, before and after (`src/lib/server/rejudge-board.ts`).
   - Tested on 2026-12-11 against the live D1 from `pnpm dev` with a throwaway contest, since deleted: tie-breaker, freeze, reveal order and steps, balloon claim, deliver, revoke, take back and return, rejudge board preview, CSV and masked CSV, coach pages, archive, login cards with aliases, and problemset preview and staleness. The PDF itself was printed by Browser Rendering from a separate Worker, since `pnpm dev` can't. Lock and print it once on the live site after deploying.
   - Fixed on the way: two board rebuilds at once could give two teams the same alias. Alias writes now go in one batch and skip an alias someone already has.
10. **Hardening.** A load test simulating 300 teams submitting at the same time in the last ten minutes. A crash test: kill a judge container mid-submission (and make the agent run out of memory) and check the submission is requeued, judged once, and the container comes back. A security review of every endpoint against section 2.
   - Load test, 2026-12-11, local dev with one judge (`scripts/loadtest.mjs`): 300 team feeds and 50 audience boards, 600 submissions over ten minutes. Every submission got a verdict (p50 1.1 s, p95 1.2 s, submit p95 173 ms, page p95 175 ms), with no socket failures or errors. Feed messages are about 1 KB. Board messages are 89 KB at p50 and 126 KB at most, so 50 viewers pulled about 1.3 GB in ten minutes. It found that a warm idle judge held the only seat and starved sample runs, now fixed by idle-seat eviction.
   - Crash test, 2026-12-11 (`scripts/crashtest-local.mjs`): killing the judge mid-submission requeues it, it's judged once after the restart (one audit row, one result per test), and a judge killed while idle comes back for the next submission. Run again on 2026-12-11 with a new case: a judge killed on every attempt at one submission ends it as a JE after `MAX_ATTEMPTS`, with one audit row. The test now leaves restarting the judge to `pnpm dev`, since starting one itself raced dev's restart and sometimes killed the new container.
   - Out of memory, 2026-12-11, the judge image in Docker with 3 GiB like production: the agent itself could be run out of memory by a submission. Comparing split both outputs into slices of lines and tokens at 24 bytes each, so 64 MB of `1\n` (the highest output limit) took the agent to 2.9 GB, and 64 MB of blank lines killed the container. Even the default 8 MB limit could allocate 1.2 GB. The comparison now walks both outputs in place and allocates nothing per line or token (`TestCompareDoesNotAllocatePerToken`), with the same verdicts and messages as before (checked on 2 million random pairs). The same cases now peak at 265 MB, inside the 512 MB the agent has outside the sandbox cap, and run one after another with no out-of-memory kills.
   - Security review done, fixes in step 8's change. Still to do, last: a load test on production with containers.

## 19. Open questions

- One image with every toolchain, or one per language? The spike image (GCC and Python) was 470 MB and started in 0.5 to 3.5 s. Java and .NET will add a lot, so measure cold starts again once they're in.
- Similarity check for copied code after online contests. Left out for now.
- Teams of several people in open contests. Solo only for now.
- Board messages are whole boards, up to 126 KB for 300 teams in the load test. That works, but it's about 1.3 GB per 50 viewers per ten busy minutes. Send changed rows only if bandwidth becomes a cost.
- Hold off for now: a plan for venues whose internet drops mid-contest.

## 20. Decided defaults

- Judge containers run as a custom 1 vCPU, 3 GiB instance (`JUDGE_INSTANCE` is `custom`). Confirmed working in production on 2026-12-11. A slot whose custom container fails to start still falls back to `standard-2` for an hour.

- Team logins are shared by the team and work on several devices.
- Code editor: CodeMirror 6, loaded only on pages that need it. Code you type is kept in the browser's local storage per problem and language.
- Dev runs Durable Objects: `pnpm dev` starts a second `wrangler dev` for the DO classes on port 8788, which Vite's platform proxy binds to by `script_name`. Containers don't run under `wrangler dev`, so in dev `JudgeSlot` talks to the judge image in local Docker (`sj-judge-dev`, port 18080) through `JUDGE_AGENT_URL`, with one judge. `LOCAL=1 pnpm dev` uses local D1, R2 and email instead of the live ones, and `scripts/seed-local.mjs` fills them with a few practice problems.
- Lists of problems, contests and accounts use numbered pages (`#lib/server/paging.ts` and `Pager.svelte`): 50 rows, with the page in the URL, so filters and sorting carry over. Submission lists and activity logs keep their "Older" links, since you read those from the newest down.
- Judge agent: Go.
- Languages: open-contest's seven plus Kotlin.
- SvelteKit 3 with `@sveltejs/adapter-cloudflare` 8, which keeps `wrangler.jsonc` and remote bindings in dev. Adapter 10 moves to `cloudflare.config.ts` and release-candidate Cloudflare packages, so it waits until those settle. Imports use `#lib/...` with file extensions.
- Drizzle for queries and for generating migrations (`pnpm db:generate`). Wrangler applies them (`pnpm db:migrate`).
- OAuth is hand-written (about 150 lines), because Arctic has no PKCE for GitHub.
- The first site admin comes from `ADMIN_EMAILS` in `wrangler.jsonc`: a confirmed account with that email becomes an admin when it signs in. Admins can then make other admins.
- Only staff signed in with a site account can close or reopen a contest, so a contest admin login can't lock itself out.
- OAuth apps: one Google client and one GitHub App (not an OAuth App), each with both the swiftjudge.com and localhost:5174 callbacks. The GitHub App needs the "Email addresses: read-only" account permission. Production keys are Worker secrets, and dev keys are in `.dev.vars`.
- Profile pictures are copied into R2 and served from `/avatars/...`, so pages never load images from Google or GitHub. The first provider you sign in with sets your picture, and that provider's sign-ins refresh it. You can upload your own (cropped to 256 px in the browser, which strips photo metadata), switch to a linked provider's picture, or remove it. After an upload or removal, sign-ins leave it alone. Contest logins have no picture.
