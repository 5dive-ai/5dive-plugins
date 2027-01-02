## Unreleased

### Changed — phone 0.7.0: every answer in a chat is the owner's, and a new server is named (DIVE-12320)

- `plugins/phone` synced from 5dive-ai/5dive-phone 0.7.0 (`bash tests/phone_mirror.sh sync`), with the 5dive Phone app 0.5.0. In a chat app on the owner's phone, a button under a message and a message that answers a task or a permission request ("approve all", "go with recs" and the like) are the owner's alone. Connecting a phone always asks whose server it is, and a phone that has one names both.

### Fixed — devteam 0.4.18: a push whose check takes long still signs in (DIVE-12320)

- `5dive push` signs in to GitHub again after the checkout's own pre-push check. A check longer than nine minutes used to end in "Bad credentials".

### Fixed — browser 1.121.3, voice 1.13.4, buzz 0.2.5, crew 0.1.1: run helpers in isolated mode (DIVE-12320)

- The python helpers start in python's isolated mode, so they behave the same from any folder. Nothing changes in what the commands do. `plugins/browser` and `plugins/voice` are synced from their own repos.

### Fixed — dashboard 0.5.63, teams 0.8.1: a long message reaches the agent whole (DIVE-12328)

- On a session where the message is typed in (channels are off), anything over 6,000 characters was cut and the sender was not told. It is now typed whole, up to 30,000 characters, in pieces. About 6,000 characters of Chinese were over what the terminal takes in one go, so that message did not arrive at all; now it does.
- Dashboard: the agent is told which folder the owner's Files opens on, and to keep files there when asked. Before, it could say "saved in your Files" about a folder of its own.

### Fixed — devteam 0.4.17, buzz 0.2.4: run helpers in isolated mode (DIVE-12297)

- The python helpers start in python's isolated mode, so they behave the same from any folder. Nothing changes in what the commands do.

### Fixed — browser 1.121.2: a signed-out SMMplanner or X no longer reads "authenticated" (DIVE-12265)

- `plugins/browser` synced from 5dive-ai/5dive-browser 1.121.2 (`bash tests/browser_mirror.sh sync`). Those two sites draw their sign-in form seconds after the page loads, and the check in an open browser looked once at 0.8 s. It now keeps looking for the form, and a page that never finishes drawing is UNKNOWN. Every other site keeps its quick look.
- A "logged out" verdict in an open browser now records the names of the login's cookies, never a value, and any 401/403 from the site, so a login the site ended can be told from a lost cookie.
- A live X login's check in an open browser now takes about 8 seconds.

### Added — telegram 0.5.178, telegram-codex 0.5.88: an owner who writes to a busy agent hears back within seconds (DIVE-12251)

- Off for everyone until the host names the agent in `/etc/5dive/busy-reply` (agent names, or `*`). Two of our own agents run it first.
- Claude: a message that arrives in the middle of a task gets its "answer now" reminder at the agent's next step, not after 60 seconds, and also when another agent started the task. Once per message, never for an "ok", and it grants no permission.
- Claude and Codex: if nothing has reached the owner 20 seconds after that message, one silent line says what the agent is doing and that the answer is next. It is removed when the answer comes. A quick answer shows nothing, several messages in a row show one line.
- Codex: a message waiting behind other work also offers «Answer me now». It pauses the work, answers, then goes on with the work where it was. When a pause is not safe, the line says so. Nothing is ever interrupted without the tap.
- `/stop` drops the paused work too, and on Claude `/stop` and `/clear` take the line off at once.

### Fixed — devteam 0.4.16: the checker sees what the owner added after the job was written (DIVE-12235)

- `task grade-context` now prints the owner's follow-ups under their own heading, newest first. It printed the acceptance criteria only, and a follow-up lands in the task's text, so a check covered the first version of the job.
- A task opened by a follow-up on a finished one also shows the words that opened it and what the first job asked for, which the CLI now carries over.
- The checker's instruction says to name each of them as met or missed, and that one missed is a reject. The section is bounded, and anything left out is counted.

### Fixed — browser 1.121.1: an empty second Telegram account no longer makes a live login read as logged out (DIVE-12205)

- `plugins/browser` synced from 5dive-ai/5dive-browser 1.121.1 (`bash tests/browser_mirror.sh sync`). Opening Telegram Web with `?account=2`, where no second account is signed in, shows a sign-in page. The login check took that page as its answer, refused every later step and asked the owner to sign in again. It now checks the login's own address first, and never moves the tab while a person is using it.
- A page read on an empty account slot now says so, and that nobody needs to sign in.

### Added — dashboard 0.5.62: several files in one app message reach an agent on the owner's own server (DIVE-12146)

- The 5dive app can send up to ten files with one message. On a server 5dive cannot reach, the agent's side fetches each file itself; it fetched one per message, and now fetches all of them. Hosted servers and encrypted chats need no update.

### Added — mod 0.6.10: the rule about printing a saved key can run on its own (DIVE-12045)

- `plugins/mod/key-guard`: a plain tool hook for Claude and Codex agents that refuses a command printing a saved key or a queued job's environment, and names the safe forms. None of the other rules come with it, and a failure in it never stops an agent.
- The refusal is in plain words. The rule itself is unchanged.

### Fixed — browser 1.121.0: photos and videos upload with their real type, big videos upload, and input mode reaches shared logins (DIVE-11998)

- `plugins/browser` synced from 5dive-ai/5dive-browser 1.121.0 (`bash tests/browser_mirror.sh sync`). A photo or video keeps its real type on a server without the `file` package, and a file up to 1 GB uploads (it was 16 MB). `config drive=input` now reaches agents that share a login, and `--site=<site>` switches one site alone. A server that already has `drive=input` set writes the setting once more, or restarts that site's browser.
- Also carries 1.120.1 (DIVE-11742): the re-run the owner approved is accepted when the page is still open; and 1.120.2 (DIVE-11976): five lessons from real browser jobs, words only.

### Fixed — telegram 0.5.177, telegram-codex 0.5.87: a bot the owner allowed is heard in the group (DIVE-11974)

- An owner can list the bots an agent may hear (`botToBot.allowFrom`). A listed bot was still dropped in a group that answers only its owner, or only a few people. It now gets through there.
- Bot usernames match in any case, as they do on Telegram.
- Unchanged: bots are not heard until the owner turns it on, a bot not on the list is dropped, and the repeat and per-minute limits still apply to every bot.

### Fixed — voice 1.13.3: no agent can change the Python that speaks (DIVE-11955)

- `plugins/voice` synced from 5dive-ai/5dive-voice 1.13.3. Setting up voice, and the repair that updates edge-tts, no longer leave files the other agents on the server can write, whatever the umask of the shell that ran them. A server that already has such files is closed by the nightly update.

### Fixed — telegram 0.5.176, dashboard 0.5.61: when Anthropic asks to verify an account, the owner gets the link (DIVE-11957)

- The chat used to get only "The agent stopped with an error: verification_required". It now says that Anthropic needs to verify the Claude account, with the link Claude Code gave, and does not say to sign in again: that does not help.
- The web chat in the 5dive app says the same; before, it said nothing.
- Only a link on Anthropic's own sites is passed on. A sign-in that expired still says to sign in again.

### Changed — telegram 0.5.175, telegram-codex 0.5.86: the answer to a council Stop tap in plain words (DIVE-11877)

- After the owner taps Stop the message says "Stopped. It won't happen." A tap that comes later says what really happened: undone, being undone, told to stop, or "Too late, it already went ahead."
- A tap that did not work used to leave the message as it was, without its button. It now says so. The button's data and the command it runs are unchanged.

### Fixed — telegram 0.5.174, telegram-codex 0.5.85: the owner sees a new person who writes to an agent's bot (DIVE-11822)

- Someone new who writes to an agent's own Telegram bot now shows in the app's Team tab, and the owner gets the Allow / Admin / No card. Before, that person got a pairing code and a terminal command, and the owner saw nothing.
- The new person is told, in their language (the app's 11), that the owner has been asked. Someone the owner said No to is told once an hour at most that the agent can't chat with them; the owner is not asked again.
- The pairing code stays for a bot nobody is paired with yet (its first person becomes the owner), for a host without the 5dive CLI, and for any request that could not be filed. Lite bots are unchanged.

### Fixed — phone 0.6.0: the 5dive app and an Approve on the phone are the owner's alone (DIVE-11757)

- `plugins/phone` synced from 5dive-ai/5dive-phone 0.6.0 (`bash tests/phone_mirror.sh sync`). An agent using the phone is refused, by the server and by the 5dive Phone app 0.4.0, when it tries to open or read the 5dive app or our signed-in pages, tap Approve, Decline or Allow in a chat app, or tap a 5dive notification. No policy and no `--approved` turns this off. Phones on an older app are offered the update. What stays open: 5dive-phone's CHANGES.md.

### Tests — devteam: gh and a delivery's repo, run as real root (DIVE-11682)

- `tests/devteam/gh_as_caller_unit.sh`: 56 arms against a local stand-in for GitHub. `tests/devteam/delivery_repo_owner_unit.sh`: 3 arms. No change to the plugin.

### Fixed — devteam 0.4.15: a delivery does not start what the mod guard refuses (DIVE-11748)

- `task deliver` asks the guard's own heavy rules (`plugins/mod/policy/guard.json`, read by the CLI) before it runs a stored or derived check. On a host those rules name, a full suite, a browser harness or an app build is not started. Other hosts are unchanged.
- The delivery still lands. A check read off the CHECKED line is dropped and the row takes its ordinary grader. A row's own check is graded by CI when CI is already green at the delivered commit; otherwise the grader gets the row with the CI state on it.
- A CI job's name on the CHECKED line ("npm test + tsc", "the npm test job") is no longer read as the command `npm test`.
- Needs the CLI that ships `_heavy_local_refusal`; with an older one deliveries behave as before.

### Added — hosted 0.8.0: `5dive calls` knows the free monthly minutes (DIVE-11960)

A customer who pays for 5dive has 30 free call minutes a month to the US and Canada. `5dive calls allowance` now says whether the minutes are a week's or a month's, which countries they ring, and how many more the AI top-up could pay for; `5dive calls place` says why a call was refused, and passes on the owner's yes to use the top-up.

### Fixed — hosted 0.7.3: a first job given to a busy agent still reaches the owner (DIVE-11666)

- A new hire who was already in the middle of something got the first job queued and answered it a minute later, but the server had stopped listening after 11 seconds and marked the job failed. It now waits for the answer to that same question, up to 20 minutes, and never asks a second time.
- A first job that does fail, for an agent with no Telegram bot, now says so in its chat in the 5dive app. Before, the chat stayed empty.

### Fixed — hosted 0.7.2: a new hire's first answer reaches an owner who has no Telegram (DIVE-11666)

- An agent with no Telegram bot was told its first answer goes to Telegram, and the answer ended only in Tasks. It is now the agent's first message in its chat in the 5dive app, and the prompt says so. The same for a team lead's first job. An encrypted chat gets it sealed by the agent's own chat plugin.
- The prompt also says the owner gets only that text, so the agent does not point to a report they cannot open.
- An agent with a Telegram bot is unchanged.

### Fixed — devteam 0.4.14: gh runs without root (DIVE-11682)

- `5dive gh` as the machine account runs `gh`, and any git it starts, as the calling account. The credential stays in a relay that lives for one call and runs as a locked account of its own (`5dive-gh`, made on first use). Files are read and written with the caller's rights, and a clone belongs to the caller.
- `sudo 5dive gh …` hands itself back to the account that typed it, as `5dive push` does.
- The reviewer's credential can add a review and nothing else; the relay checks each request.
- The clean repo root makes for a push is private whatever the server's git config says.
- When a delivery is graded by a root job, its repo is read as the account that owns it.
- `tests/devteam/push_as_caller_unit.sh`: 20 arms, run as real root. `tests/devteam_core_unit.sh`: T19 to T24.

### Added — mod 0.6.9: the guard refuses the no-undo commands (DIVE-11618)

- New: printing a secrets file or a queued job's environment; a force push to main; adding the label `schema-approved-destructive`; `git reset --hard`, `git checkout -- .` and `git restore .` in a shared checkout. Each has a near miss that still runs, such as `--force-with-lease` to your own branch.
- Fixed: `git commit --no-verify` ran when wrapped in `sh -c '…'`, typed on a second line, or given `git -C <dir>`.
- Fixed: every policy reads a command split over lines with a trailing backslash as one line.
- Changed: `git clean -f` runs in your own worktree. It was refused everywhere.
- A check can be scoped to a directory (`dirs`). Details: docs/mod-guard.md.

### Fixed — phone 0.5.0: a sleeping phone wakes, or says it did not (DIVE-11581)

- `plugins/phone` synced from 5dive-ai/5dive-phone 0.5.0 (`bash tests/phone_mirror.sh sync`). The 5dive Phone app 0.3.0 asks for notifications during set-up, which Samsung needs before an app may turn the screen on. A screen that stays off or a locked phone is now an error with the words for the owner, and Android's own permission questions are named instead of read as an empty screen.
- `phone app status --json` carries `pairedAt`, so a second phone of the same model is noticed (DIVE-11596).

### Added — phone 0.4.0: Phone control, turned on in the app and paired by a code (DIVE-11581)

- `plugins/phone` synced from 5dive-ai/5dive-phone 0.4.0 (`bash tests/phone_mirror.sh sync`). `phone app on|off|status|link` runs one relay for the whole server as its own locked-down service behind the server's HTTPS, with no port opened; the signed 5dive Phone app is served from the server's own page. Off until the owner turns it on. The way without the app is unchanged. Details: 5dive-phone's CHANGES.md. Merge 5dive-phone first.

### Fixed — browser 1.120.0 mirror: the owner's answer in the app reaches the agent, and the list shows only what waits (DIVE-11554)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser 1.120.0. Approve or Decline in the 5dive app now tells the asking agent at once, one message per answer.
- `approvals`, and so the app's "Waiting for you", lists only asks that still wait: not one already approved, and not one older than 30 minutes.
- An ask that stopped only because the agent had just read a page carries that reason, so the owner can be told why.

### Fixed — telegram 0.5.173, telegram-codex 0.5.84, telegram-grok 0.5.56, telegram-agy 0.5.56, telegram-opencode 0.5.28, telegram-pi 0.1.25: a plan message gets Yes and Change something, not its checklist (DIVE-11509)

- A new team's first message listed what the owner has to do as 1 to 4 and ended "yes, or what should I skip or change?". The four steps became the tap buttons and there was no Yes. It now gets two buttons, Yes and Change something, in the message's language (en, ru).
- A list that holds its own answers ("1. Yes, start", or one with a star) keeps them. Other choice lists are unchanged.

### Fixed — telegram 0.5.172, telegram-codex 0.5.83, telegram-grok 0.5.55, telegram-agy 0.5.55, telegram-opencode 0.5.27, telegram-pi 0.1.24: no Yes/No buttons on "Lost a phone? Remove it under …" (DIVE-11455)

- lodar 2026-12-24: a "Live: …" message that asked nothing got Yes / No. Since DIVE-11195 a sentence may follow the question, and "Lost a phone?" with an instruction after it is a condition, not a question.
- No buttons when words follow the question and it is a condition ("Lost …?", "New here?", "Problems?", more languages too), or when the next sentences tell the reader what to do and the question names no action of ours, nor me or us.
- No buttons when a message opens with "Live:" or "Ready" and the question has words before and after it in its paragraph.
- Unchanged: "Change the key now? I do it myself.", a question with a link under it, and any question that ends the message.

### Fixed — telegram 0.5.170, telegram-codex 0.5.81: a long foreground command no longer leaves the owner unheard (DIVE-11508)

- On an agent paired to its owner, a foreground Bash call asking for a timeout over 120 s is refused, whatever the command is. The text says to run it with `run_in_background: true` or ask for 120000 ms or less. The guard used to look only for sleep loops and CI watches in the command text, so a wait inside a script over ssh kept an owner's voice notes waiting up to 7 minutes.
- Unchanged: a recognised wait over 60 s is still refused; no timeout given, a background call and an unpaired agent pass.
- Codex has the same rule, but Codex 0.153.3 does not tell the hook the timeout, so there only the wait-loop check acts for now.

### Fixed — browser 1.119.1 mirror: the owner's stop reads the same element the click uses (DIVE-11480)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser 1.119.1. Before a click or key press that pays, posts, sends or deletes, the owner's check and the step use one and the same element; an element that cannot be read is not clicked.

### Added — hosted 0.7.1: `5dive calls status` gives the call's recording link (DIVE-11355)

- `data.recording_url` is the recording of an ended call, so the team can attach it for the owner. The link works for about 30 minutes and is new on every read. It is null when nobody answered, or while 5dive's API does not send one yet.
- `5dive calls place` answers `lines_busy` when every phone line is in a call: nothing was dialled, tell the owner it is waiting, and try again in a minute. It used to read as a refused call.
- The help says what a good opening line holds: who is calling, that it is an AI, and the first question.

### Fixed — browser 1.119.0 mirror: the owner is asked on pages in more languages too (DIVE-11411)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser 1.119.0. Pay, publish, send and delete buttons are known in more languages, not only English; a language that is not in the list is not covered. A step's `"kind"` now counts on every site and can only raise.
- CI also runs 5dive-browser's more-languages harness on this copy.

### Fixed — cloudbeds 0.1.1: right room counts and prices, found on Cloudbeds' own test hotel (DIVE-11190)

- `availability` counted every free room once per rate plan (20 free instead of 10). A room type is now listed once, with its rates under it.
- `availability` printed the price of the whole stay as the price per night (517 "a night" for three nights). It now says what the total covers, gives the average per night, and says taxes and fees may come on top. `--json`: `rate` is replaced by `rates` (`plan`, `stay_total`, `average_per_night`).
- `balances` looks a year ahead instead of 90 days, and totals are rounded to cents. A guest who overpaid reads "paid 120 too much", not "owes -120".
- `--property=` with an ID the key cannot read says so and lists the ones it reads, instead of telling the owner to make a new key.
- The steps for making the key match what Cloudbeds shows (API KEY column, pop-up window, key shown once).
- `test/cloudbeds-plugin.test.ts`: 36 arms, and the stub now answers in the real API's shape. Undoing any of four fixes turns arms red.

### Fixed — voice 1.13.2 mirror: speech-to-text installs on Ubuntu 22.04 (DIVE-11348)

- `plugins/voice` re-synced byte for byte from 5dive-ai/5dive-voice 1.13.2. The hash-locked file left out `async-timeout`, which only Python 3.10 (Ubuntu 22.04) needs, so pip refused the whole file and voice setup stopped there. A server that already failed installs it when setup runs again.

### Added — hosted 0.7.0: `5dive reports`, ready market reports a Research team may suggest (DIVE-11337)

- On a Market Publishers buyer's server, the team lead can search Market Publishers' ready reports by title (`5dive reports search <words>`) and take one with its link to show the owner (`5dive reports suggest <id>`). The search runs on 5dive's API; any other server gets `not_included`.
- The link comes from `suggest` only, so every suggestion is counted.

### Fixed — browser 1.118.6 mirror: Booking.com for hotel owners, and a sign-in nobody made (DIVE-11309)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser 1.118.6.

### Fixed — dashboard 0.5.60: a message delivered twice no longer puts the agent's own note in the owner's chat (DIVE-11309)

- The app chat can hand an agent the same message again after it was answered. The agent wrote "Already answered in chat, so nothing resent" in its session, and the end-of-turn hook sent that to the owner as a reply. A second delivery of an answered message now relays nothing, but only when every message in the chat so far got its own reply. If any is still open, the text is sent as before.

### Fixed — browser 1.118.5 mirror: owner-only settings have one place (DIVE-11276)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser 1.118.5 (this also brings 1.118.4's lessons).

### Fixed — telegram 0.5.169, telegram-codex 0.5.80, telegram-grok 0.5.53, telegram-agy 0.5.53, telegram-opencode 0.5.25, telegram-pi 0.1.22: Yes/No buttons also when a link or a sentence follows the question (DIVE-11195)

- lodar 2026-12-21: "Have a read. Shall all three go live?" with a link on the line below got no buttons. `yesNoChoice()` wanted the '?' to be the last character, and counted a '?' inside a link as a second question.
- Links (http, https, t.me) are cut out before any rule runs. The one yes/no question may be followed by a link, a file name, or up to two short sentences (240 characters).
- No buttons, as before: two questions, "A or B?", what/which/how (en, ru), a quoted or fenced question, the opt-out marker. A numbered choice still wins. New with words after the question: none when they ask for something typed ("Tell me which server."), answer it ("Yes, since ten.") or add the other half ("Or wait."), nor for a question to pass on ("Ask it: …"), a heading ("The cause? …"), one in brackets, a blockquote or a list. A wh-word after "and" now counts as an open question.
- `tna.ts` stays one byte copy in all six bridges, now pinned by a test. The tap path is unchanged.

### Fixed — voice 1.13.1 mirror: edge-tts is installed from a hash-locked file (DIVE-11187)

- `plugins/voice` re-synced byte for byte from 5dive-ai/5dive-voice `9faafea` (1.13.1). Setup and the self-repair install the one version in `lib/edge-tts.lock`, with hashes, and never a newer one on their own. When Microsoft refuses that version, a voice release raises the pin.

### Fixed — devteam 0.4.12: the commands that grade a delivery run with the delivering seat's own rights (DIVE-11187)

- `task deliver` runs the row's check, its control and its mutants through the CLI's own-rights helper. Takes effect with the CLI release that carries the helper.
- A check or mutant another standard seat stored is not run as the maker: read it and pass it back with `--verify="<the check>"` / `--mutant="<the mutant>"`. One from an admin seat or the owner runs as before.
- `tests/devteam/task_deliver_own_rights_unit.sh`: 14 arms.

### Added — cloudbeds 0.1.0: a hotel's agents read its Cloudbeds bookings with the hotel's own API key (DIVE-11158)

- lodar 2026-12-21: hotel staff agents (Desk, Tally, Theo) stay generic office help until they can read the hotel's booking system. New plugin `cloudbeds@5dive-plugins`, verb `5dive cloudbeds` plus a skill every agent reads. Read only: `status`, `arrivals [DATE]`, `departures [DATE]`, `availability FROM [TO] [--adults --children --rooms]`, `balances [--from --to]`, `reservation ID`, each with `--json` and `--property=ID`.
- Cloudbeds API v1.3 (`getHotels`, `getHotelDetails`, `getReservations` paged to the end, `getReservation`, `getAvailableRoomTypes`), key as `x-api-key`. "today" is the hotel's date from its Cloudbeds timezone. A 429 is retried once.
- The key is the owner's own, saved through the secret link (`task need --type=secret --secret-key=CLOUDBEDS_API_KEY --connector=tools`) into `tools.sh`; read from the environment, else that one line (never sourced). It reaches curl on stdin (`-K -`), never argv, and a Cloudbeds error that echoes it is masked.
- A Cloudbeds error sent as HTTP 200 with `success: false` is an error (exit 7), never an empty hotel. Big hotels work: lists move on stdin, not as one argument (Linux caps that at 128 KB, about 400 bookings). A list cut at 2000 bookings says INCOMPLETE, and `--json` carries `truncated` and `note` (DIVE-11189).
- README carries the owner's how-to (where to click in Cloudbeds, and what a plan without API access shows).
- `test/cloudbeds-plugin.test.ts`: 29 arms against a stub Cloudbeds API; three mutations (key on argv, no balance filter, server clock for "today") each turn arms red. Not yet run against a real Cloudbeds property: a sandbox comes by email request to Cloudbeds.

### Fixed — browser 1.118.3 mirror: a check or take-over ask's picture is readable by the partner download (DIVE-11100)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser main 31befe3 (1.118.3, #233). The ask's snapshot now goes to `~/.5dive-browser-asks` under the seat's home, so a 0700 `~/.cache/5dive-browser` no longer turns the partner's file read into a 502. Day-old pictures in the old folder are cleared.

### Added — dashboard 0.5.59: a message the owner's ChatGPT sends an agent is copied, with the answer, to his Telegram (DIVE-11151)

- lodar 2026-12-21: when the ChatGPT he connected (the 5dive connector) wrote to an agent, the agent answered in the app chat, and with Telegram as his home channel he had to keep switching to see it.
- The answer still goes to the app chat with the reply tool, and that is where ChatGPT reads it (`agents_read`, or its `agent.message` event). Its conversation carries on by itself. New `connectormirror.ts`: an inbound whose sender is `<name> (via connector)` (5dive-api `inboxSender`) opens a 30-minute window on that chat. Each answer the agent sends on it in a clear chat then also goes to the owner's Telegram DM, sent by the agent's own bot as one plain message: "via ChatGPT, in your app chat", ChatGPT's message (first copy only), then the agent's answer. The owner's DM comes from `last-human-chat.json` when it is on the allowlist, otherwise from the first `allowFrom` entry. A group or topic is never a target. With no Telegram there is no copy. A Telegram failure is logged and never fails the reply. `FIVEDIVE_NOTIFY_DRYRUN` logs instead of sending. The owner writing on that chat closes the window.
- The agent's instructions now say who `(via connector)` is, and that it should answer with the reply tool and not send the message on Telegram itself.
- `test/dive11151-connector-mirror.test.ts`: 17 arms, including negative controls (the owner's own message, another chat, a late answer, no Telegram) and the server.ts wiring.

### Fixed — telegram 0.5.168, telegram-codex 0.5.79, telegram-grok 0.5.52, telegram-agy 0.5.52, telegram-opencode 0.5.24, telegram-pi 0.1.21: a 409 no longer names another seat's bridge as the rival poller (DIVE-11119)

- teal-fox triage DIVE-11116: on a 409 Conflict, `pollguard.ts` listed every Telegram bridge on the box as "other local pollers" for this bot. Another seat's bridge runs under its own uid on its own bot, so it is not a rival. A seat read another seat's healthy bridge as the poller and asked an admin to kill it; the real second poller (off the box) went unnamed.
- `localPollerCandidates` (byte copy in all six bridges) reads each candidate's uid from `/proc/<pid>/status`. Only same-uid candidates are rivals; other-uid matches, and any whose uid cannot be read, are logged apart as "other Telegram bridges on this box (token not checked, another seat's own bot)". With no same-uid candidate the log says the token is in use somewhere else. `bot.conflict` keeps `local_rivals` (same uid only) and adds `other_bridges_token_not_checked`.
- `test/dive11119-409-rival-uid.test.ts`: 37 arms over a fake `/proc` for every copy, including the same-uid duplicate negative control; 37 red on the pre-fix tree. DIVE-7825 and DIVE-8896 pins moved to the new wording.

### Added — memory-cap 0.1.0: an opt-in memory cap for every agent, moved out of the 5dive CLI (DIVE-11087)

- The 5dive CLI no longer caps agent memory (DIVE-11084: a default cap stopped heavy jobs such as video editing on servers that never asked for one). A server that wants the cap now installs `memory-cap@5dive-plugins` and runs `sudo 5dive memory-cap on`.
- `on` writes `/etc/systemd/system/5dive-agent@.service.d/50-memory-cap.conf` (`MemoryMax=90%`, `MemorySwapMax=512M`) and runs `daemon-reload`, which applies it to running seats with no restart. `off` removes it, reloads, and remembers the choice. `status` shows the state and each running seat's `MemoryMax`.
- `fivedive.setup.command` is `sudo 5dive memory-cap setup`: the same as `on`, except it leaves the cap off after an `off`. The nightly update re-runs a plugin's setup when a new version changes its files, and that must not bring back a cap the owner turned off.
- No remove hook exists in the plugin contract, so `plugin remove` leaves the drop-in in place; the README, `--help` and the setup hint say to run `off` first.
- `plugins/memory-cap/test/memory-cap.test.sh`: 29 checks against a scratch drop-in dir and a stub `systemctl`. Four mutation runs (setup ignores the off marker, the cap set to 75%, `off` keeps the file, `on` keeps the marker) each turn at least one check red.

### Fixed — browser 1.118.2 mirror: a seat never reads another seat's live browser as dead (DIVE-11063)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser main 5922272 (1.118.2, #232). Lock and lease liveness ask `/proc` first, then `kill -0`, and count "not permitted" as alive, so a seat that cannot see other users' processes no longer clears a live Chrome's lock or reaps another seat's lease.

### Fixed — telegram 0.5.167, telegram-codex 0.5.78, telegram-grok 0.5.51, telegram-agy 0.5.51: the person a gate is sent to can answer it with its button (DIVE-11054)

- Report 4064: a gate routed to a named person (`task need --owner=<human>`) reached them through the filing seat's bot, where they are a guest (allowFrom, not owners). Their Approve tap got "Only the owner can do that.": DIVE-10812's router guard refused every non-owner on `tna:`/`gans:` before the handler read the row.
- `ownercmd.ts` (byte copy in all four): `ownerOnlyTapRefusal` now lets `tna:`/`gans:` through (`isGateAnswerTap`); each handler asks `gateAnswerRefusal` right after `task show`, before it resolves or answers. Allowed: an owner, or the sender whose Telegram id is the row's `human_owner` `telegram_id` in `human ls --json` (and who is in allowFrom). Fails closed when the row names nobody or the list cannot be read. Every other guest is still refused; every other owner-only tap is unchanged. The CLI's tier and `--channel-proof` checks stay the authority on the answer.
- Typed answers agree with the tap: in telegram, a bare "DIVE-N approved" and a reply to the alert ask the same `mayAnswerGate` (the bare line was open to any guest; the reply was owner-only). In telegram-codex, `tryGateReply` asks it on the row instead of an up-front owner check. "approve all" / "approve DIVE-N" (apply recommendations) stay owner-only.
- `test/dive11054-gate-person-tap.test.ts`: per plugin, the gate's guest is allowed, another guest refused, the owner allowed (tna: and gans:), fail-closed arms, and the wiring of every handler and typed path. Red on the pre-fix tree (and 8 arms red with the router pass-through mutated out). DIVE-10812/10819, gatereply and codex-lite pins updated to the new rule.

### Fixed — telegram-opencode 0.5.23: the /event stream no longer reconnects in a tight loop (DIVE-11048)

- A clean end of opencode's `/event` stream looped straight back to fetch with no wait, and the backoff reset on every connect. A server that closed the stream at once spun the relay: back-to-back `subscribed to /event` lines flooded the pane past the smoke's `polling as @<bot>` check (v0.168.0 nightly, opencode-telegram arm). Every end of the stream now waits 1s, 2s, 4s … up to 30s, logs `/event stream ended; reconnecting in <n>ms`, and the backoff starts over only after a stream stayed open 30s (`eventbackoff.ts`).
- `test/dive11048-opencode-event-backoff.test.ts`: pacing through the pure module, the wiring pinned from source, negative controls red on the pre-fix tree.

### Added — telegram 0.5.166, telegram-codex 0.5.77: the owner's "Apply the fix" tap for a fix Root offered (DIVE-11019)

- `5dive guard fix <step> <target> --why=…` (CLI, same DIVE) sends the owner one card: what Root found, the fix, and an Apply button `gfx:<rid>:<nonce32>`. The tap lands in `guardtap.ts` beside `gu:`/`gk:`/`gon:` and runs `5dive guard fix --request=<rid> --proof=<nonce> --by=telegram:<uid> --json`, owners only, no sudo. The card is edited to "✅ Fixed: <target> is blocked until you tap Undo."; a refusal shows the CLI's one line.
- telegram-codex: `gfx:` joins `OWNED_RE` (owner-taps.ts) and `SYSTEM_TAP_RE` (taps.ts), so the nonce never reaches the session. `guardtap.ts` stays byte-identical in both plugins.
- `test/dive11019-guard-fix-tap.test.ts`: shape, argv, outcome text, the owner and guest relay, and the codex routers.

### Fixed — hosted 0.6.3, dashboard 0.5.58, browser 1.118.1 mirror: the server calls 5dive's API with its own API key (DIVE-11001)

- A 5dive server now has a key just for calling 5dive's API, `/etc/5dive/box-api.env` (`BOX_API_TOKEN`), next to `connectord.env`. Every hosted verb (`partner`, `first-job`, `calls`, `handover`, `premium-team`), the native-push helper, the dashboard channel and the browser's app-chat asks read it first, and fall back to the `connectord.env` key only while the file is absent or holds no key. One this login cannot read is treated like an unreadable `connectord.env` (the root path), never a reason to fall back.
- The dashboard channel re-reads it on a rejection, as it does `connectord.env` (DIVE-3810).
- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser branch `dive-11001-box-api-env` (1.118.1); that PR merges first.
- Harnesses: `hosted_push_notify_unit.sh` P4k (two arms), `test/dashboard-token-rotation.test.ts` (a control plane that takes only the API key, and a rotation of it), browser `browser_connect_app_unit.sh` A2k. W1/W4 pins re-taken for the hosted bump and the changed bodies.

### Fixed — telegram 0.5.165, telegram-grok 0.5.50, telegram-agy 0.5.50, telegram-codex 0.5.76, telegram-pi 0.1.20, telegram-opencode 0.5.22: every skipped inbound is logged with its reason, and a stray "yes abcde" is chat (DIVE-11011)

- Box report 4040: an owner message to a teammate bot was consumed and reached neither the session, the msglog nor the plugin log. Every return before the relay point was silent (only an unknown group logged). `gate()` now names a reason on every drop (`{ action: 'drop', reason }`; in the bridges `{ allowed: false, reason }`), and the caller writes one line `telegram channel: dropped <chat> from <sender>: <reason>` plus a msglog row marked `dropped` so `recent_messages` shows it. Rate-limited per chat + sender + reason (10 min). The msglog row carries the reason only, never the message text. A group message that does not call the bot is normal and stays unlogged.
- The permission-reply intercept (`^(y|yes|n|no) [a-km-z]{5}$`) took any matching owner text as a permission answer, even with nothing pending. It now answers only a request Claude Code actually sent (`pendingPermissions`), and drops it from the map once answered; otherwise the text relays as chat. A consumed /login code and a real permission answer are noted the same way (no value logged).
- New pure `droplog.ts`, byte-identical in all six plugins (generator `COPY_FILES` for grok/agy; telegram-codex `files`). telegram-codex's `groupVerdict` takes an optional `onDrop` so its group drops carry reasons too. The old `logUnknownGroupDrop` is folded in.
- `test/dive11011-drop-log.test.ts`: one arm per drop reason (exactly one line, silent inside the window, again after it), the msglog round trip, the pending-only permission match, codex group reasons, and source pins on every bridge with negative controls on the pre-fix shapes.

### Fixed — devteam 0.4.11: a graded merge left to a seat is stamped the moment it goes green, and the merge tick's log lines reach the log (DIVE-10982)

- DIVE-10940's homepage pull request was graded, then waited 45 minutes after its last check went green: the merge tick cannot merge a page no seat looked at, and nothing told the merge seat. The tick now stamps `merge_ready_<id>` (task_prefs) the first time such a row reads green and CLEAN at the graded sha, and clears it when that stops being true or the row leaves graded->merge. 5dive's heartbeat (same DIVE) wakes the merge seat early for a stamp newer than its last wake and hands it that row first.
- Every `[merge-tick]` line was `_hb_log … 2>/dev/null`, and `_hb_log` writes to stderr, so none ever reached the heartbeat log. They do now.
- `tests/devteam/merge_tick_ready_stamp_unit.sh`: arms S1–L1, 8 of them fail on the old `delivery.sh`.

### Fixed — telegram 0.5.164: no false "I can't hear your messages" warning on Claude Code builds that log `notifications/claude/channel: <text>` (DIVE-10921)

- Report 3962 (Claude Code 2.1.326): the sign-in watch counted only `notifications/claude/channel (<n> chars)` debug lines (the 2.1.337 format) as delivered, so on a build that logs `notifications/claude/channel: <text>` every message read as dropped and the owner got the /restart warning while every message arrived. `channelDeliveries` now counts both forms (`isChannelDeliveryLine`); `notifications/claude/channel/permission…` lines still never count. The dashboard and teams copies of `channelroute.ts` have no such counter.
- `test/dive10106-signin-drop.test.ts`: new arm, both forms count 2, permission lines 0.

### Added — voice 1.13.0 mirror: a video review says what it covered and checks the owner's notes (DIVE-11016)

- `plugins/voice` re-synced byte for byte from 5dive-ai/5dive-voice `6b17a0b` (1.13.0). A documentary cut passed an agent's review with a table on screen at 0:18 of 0:25: the reviewer heard all the sound but saw a frame every 2 s.
- Every `5dive-video-digest` prints a Coverage line (sound heard in full or not, how the pictures were taken and what that can miss). `--review` takes a frame at least every second and at each scene change over the whole video and prints a verdict form; `--checklist=<file>` lists the owner's standing notes to check with a time. The `watch-video` skill: never review your own cut, say up front when you cannot see or hear it, turn recurring owner notes into the project's `review-checklist.md`. 5dive-voice `tests/video-digest.test.sh`, 69 arms.

### Added — voice 1.12.0 mirror: an agent watches a video, frames and speech on one timeline (DIVE-10919)

- `plugins/voice` re-synced byte for byte from 5dive-ai/5dive-voice `5f94251` (1.12.0; it also carries 1.11.12, DIVE-10905's voice-replies-off help and agent section v9). Box report 3957: an agent handed an MP4 pulled frames and sound separately and lined them up by hand.
- `5dive-video-digest <video>` (installed by setup's wrapper step) says which tracks the file has (video yes/no, audio yes/no), takes frames every 2 s or at scene changes (`--scenes`, at most 60) with the time in the name and drawn in the corner, keeps the sound track as it came, and hears the speech with `5dive-transcribe`, cut at its pauses so each line keeps its time. One `timeline.md` interleaves both. The new `watch-video` skill (the manifest now declares `skill`) tells agents to use it for any video. 5dive-voice `tests/video-digest.test.sh`, 39 arms.

### Added — browser 1.118.0 mirror: check and take-over asks carry a page snapshot and an in-app view link (DIVE-10907)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser main `39fa3f9` (#230, 1.118.0). A check or take-over ask now carries `snapshot`, a PNG of the served display written as the asking seat (`lib/ask-snapshot.cjs`), and `link.embed` only when the box's Caddyfile frame policy names my.5dive.ai, so the app chat can show a «Needs you» card and open the viewer inside the app. Login asks are unchanged; both fields are best effort.

### Fixed — dashboard 0.5.57, telegram-grok 0.5.49, telegram-agy 0.5.49: no false "sent no answer" notice or premature Done on Antigravity turns (DIVE-10855)

- **Web chat (`plugins/dashboard/agydispatch.ts`):** `AgyWatch.replied(chatId)` only removed one queued entry per reply call. When an owner sent several messages in a burst in the same chat (e.g., two attachments + a question) and Antigravity answered them in fewer replies, the remaining entries timed out after 180 s and posted `"Antigravity worked on your message but did not send an answer. Try asking again."` in a chat Antigravity had already answered. `replied(chatId)` now clears all pending entries for that `chatId` (keeping the single-entry fallback only when no entry matches `chatId`).
- **Telegram & web chat Stop hooks (`plugins/telegram-grok/hooks/notify-stop.ts` → `plugins/telegram-agy/hooks/notify-stop.ts`, `plugins/dashboard/hooks/stop-reply-relay.ts`):** Antigravity fires its `Stop` hook with `fullyIdle: false` when the agent yields to wait for a running background task (such as a shell command past `WaitMsBeforeAsync`). Both hooks previously stamped `turn-ended` (flipping Telegram's working status to `"✅ Done in Ns"` early) and `notify-stop.ts` posted `"Antigravity finished working on your message but sent no answer"` before the background task finished and woke Antigravity to send the real reply. Both hooks now exit cleanly without stamping `turn-ended` or notifying when `fullyIdle === false` on a non-fatal stop.
- `test/dive10855-agy-no-answer.test.ts` + `test/dive7351-dashboard-agy.test.ts`: cover burst-message clearing per chat, cross-chat isolation, `fullyIdle: false` holding `turn-ended` and suppressing the no-answer ping in `telegram-agy/hooks/notify-stop.ts` and `dashboard/hooks/stop-reply-relay.ts`, and `fullyIdle: true` / fatal stops still closing the turn and notifying when unanswered.

### Fixed — browser 1.117.3 mirror: single-tab sites like Telegram Web stay on one tab across probes and verbs (DIVE-10842, DIVE-10878)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser main `9763249` (#229, 1.117.3). Every warm `act`, `snapshot`, `read`, `shot`, `tree`, `status`, and scheduled `probe-all` previously opened a second tab for `probeRequest`, tripping Telegram Web's single-tab lock (`[Inactive] Many sessions. So conflict... Reload App`) and leaving the next verb on an inactive tab. `adapters/web.telegram.org.json` now sets `probe.single_tab: true` and `probe.conflict_when_dom_matches`, `bin/browser` propagates those flags to daemon requests, and `bin/session-daemon` reuses the existing tab on that host across `probe`, `plan`, `snapshot`, `tree`, `read`, and `render`, closes stray duplicate tabs, awaits scratch-tab teardown when no tab existed, and heals a kept tab once if stuck on its conflict screen (never while a person is in the viewer or holds a handoff).

### Fixed — devteam 0.4.10: `task deliver` run outside a checkout uses the row's own one (DIVE-10876)

- A delivery run from `$HOME` was refused (DIVE-4733), and a seat that does not retry from its worktree went idle with graded work undelivered. Before refusing, `task deliver` now looks for the row's checkout from its `Branch:` line (checkouts under `$HOME/wt`) or a `Worktree:` path, keeping only the delivered pull request's repo and the result's `DELIVERED-SHA` (or a clean tree when none is stated). Exactly one match: it records that checkout's HEAD. Zero or several: the same refusal as before, and several are named.
- `tests/devteam/task_deliver_outside_checkout_unit.sh`: arms R0–R9; 6 of them fail on the old `delivery.sh`.

### Fixed — telegram 0.5.163, telegram-grok 0.5.48, telegram-agy 0.5.48: bots now receive incoming emoji reactions on messages (DIVE-10852)

- Telegram's Bot API omits `message_reaction` from `getUpdates` unless `allowed_updates` explicitly names it, and neither `telegram` nor `telegram-grok`/`telegram-agy` registered a `message_reaction` handler. Both bots could add reactions to the owner's messages, but never saw the owner's reactions on theirs.
- New pure `reaction.ts` (copied byte-exact across `telegram`, `telegram-grok` and `telegram-agy` via generator `COPY_FILES`): diffs `old_reaction` vs `new_reaction` (emoji, custom emoji, paid), enforces DM/group access control without minting pairing codes or waking on unrelated group reactions when `requireMention` is set, looks up the reacted-to message in `msglog` so the agent sees which message and preview were reacted to, and renders space-free `via=reaction` metadata (`reacted_message_id`, `reaction_added`, `reaction_removed`, `reacted_message_from`).
- Wired `allowed_updates` (including `'message_reaction'`) and `bot.on('message_reaction', ...)` in `plugins/telegram/server.ts` and `plugins/telegram-grok/server.ts` (regenerated into `plugins/telegram-agy/server.ts`). Reaction events skip typing indicators, `markInbound` / `liveStatus`, `last-inbound.stamp` and `askLedger` (so a reaction never triggers a stuck typing state, a spurious "Done" or "sent no answer" notice, or promotes/clobbers a message's owner role in `askLedger`). Reaction log entries omit `message_id` so subsequent reactions on the same message still resolve the original message text.
- `test/dive10852-telegram-reactions.test.ts`: covers diffing, preview sanitization, msglog lookup, DM/group access gating, byte-exactness across all three plugins, and `allowed_updates` / handler / no-typing-or-stamp / askLedger-skip wiring (with pre-fix mutation checks).

### Fixed — browser 1.117.2 mirror: Telegram login view and probe use Web A (`/a/`) instead of Web K (`/k/`) (DIVE-10850)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser branch `dive-10850-telegram-web-a` (1.117.2). On a fresh profile, Telegram Web K (`/k/`) stalled in `serve --login` (frozen QR code, empty Country field on phone form) while Web A (`/a/`) rotated its QR normally. `adapters/web.telegram.org.json` now opens `https://web.telegram.org/a/` for the login view, probe, and site-default verbs, recognizes both Web A's `chat-list` and Web K's `chatlist`, and matches Web A's QR and phone sign-in forms. Existing profiles signed in on K stay signed in on A because both clients share origin `localStorage` session slots (`account1`, `user_auth`).

### Fixed — telegram-codex 0.5.75, telegram-grok 0.5.47, telegram-agy 0.5.47: a guest can no longer stop, clear or restart the agent on the other bridges (DIVE-10819)

- DIVE-10812 on the Codex, Grok and Antigravity bridges: their `handleSlashCommand` ran /stop, /restart and (Codex) /clear for anyone allowFrom admits, and allowFrom holds the owner's guests too. Each bridge now ships a byte copy of the Claude plugin's `ownercmd.ts` (generator `COPY_FILES` for grok and agy; Codex's package `files`) and asks `ownerOnlyRefusal(…, FULL_OWNER_ONLY_COMMANDS)` before its command switch. Open to a guest: help, status, ping, tasks, org, start (and on Codex context, usage, heartbeat). Codex's `/context compact|new` is asked as clear, and its lite door asks the lite list before `runLiteCommand`.
- Taps: the owner check sits at the top of each callback router (after the allowFrom check on grok and agy). The ownercmd.ts prefixes (gate answers, row actions, `lsw:`) plus each bridge's own pickers: Codex `ctx:` `mdl:` `acct:` `eff:` and its permission prompt `tgcodex:`; grok and agy `mdl:` `mdl-x:`. `yn:`, `opt:` and agent buttons stay open; access, knock, guard and browser-ask taps check the owner in their own handlers. Typed «approve all» / «approve DIVE-N» (and on Codex «DIVE-N <answer>») is the owner's; a guest's goes on to the agent as a message.
- `ownercmd.ts` declares its own `Lang` (the same `'ru' | 'en'`) instead of a type import from `hooks/lib/lite.ts`, which the bridges do not have. Type-only; the Claude plugin's behaviour is unchanged.
- `test/dive10819-bridge-owner-commands.test.ts`: per bridge, owner + guest on one bot; every menu command and every callback prefix decided; every handler that interrupts, restarts, switches or posts a session control is owner-only; server.ts order arms. 19 wiring arms red on the pre-fix server.ts files.

### Fixed — telegram 0.5.162: a guest can no longer stop, clear or restart the agent (DIVE-10812)

- Report 3736 (lite profile): anyone the bot answers could send /stop (Ctrl-C into the agent's pane), /clear (wipe the conversation) or /restart, because the lite handlers and the full profile's `paired` scope checked allowFrom only, and allowFrom holds the owner's guests too. All three act on the one session everyone in the chat shares.
- New pure `ownercmd.ts`: /stop, /clear, /restart, and the Clear now, Remember & clear and Restart buttons (`ho:clear`, `ho:now`, `ho:restart`), run only for an owner (`accessreq.ts` `isOwner`: the owners record, else the first paired user, so a one-person bot is unchanged). A guest gets one line, «Only the owner can do that.» / «Это может сделать только владелец.», and nothing runs. /start, /help, /usage, /status stay open. Wired in `server.ts` in `liteCommand`, the `COMMAND_REGISTRY` loop and the callback handler; `commands.ts` (byte-pinned) is untouched.
- Full profile (quinn's reject, iteration 1): /update and /resume also reach `_self_restart`, and other registry commands act on the same session or the box. `FULL_OWNER_ONLY_COMMANDS`, asked in the `COMMAND_REGISTRY` loop: stop, clear, restart, update, resume, checkpoint, goal, model, effort, login, account, agents, team, task, digest, alerts. Open to a guest: start, help, status, context, usage, tasks, inbox, heartbeat, org (they read). The reason per command is in `ownercmd.ts`. Their picker buttons (`model:`, `effort:`, `account:`, `rot:`, `lsw:`, `la:`) are refused to a guest the same way. The lite profile's list is unchanged.
- Taps and typed gate answers (quinn's reject, iteration 2): a guest's /inbox digest carried ✅ buttons whose `gclear:` / `gclearall` taps applied the owner's pending gate decisions, and other buttons reached the queue or the session. The owner check now sits at the top of the callback router, after the allowFrom check, and every prefix it handles is decided in `ownercmd.ts`. Owner-only: `ho:` Clear/Restart, `model:` `effort:` `account:` `rot:` `lsw:` `la:` `login:`, `perm:` (the session's tool-permission prompts), `tna:` `gans:` `gclear:` `gclearall` `gresend:` (gate answers) and `esc:` `donow:` `tdone:` `tcancel:` `tcancelc:` `tkeep:` `twake:` (row actions). `q:` (the session's question) is answered only in the chat it was asked in, or by an owner. `yn:`, `opt:` and agent buttons still reach the agent as the tapper's message. /inbox is owner-only, and typed «approve all» / «approve DIVE-N» and the /inbox digest ask isOwner, on the DM path and the team-bot relay path.
- `test/dive10812-guest-owner-commands.test.ts` (69 arms, owner + guest on one bot): guest arms for every owner-only command and tap; every registry command and every prefix the callback router matches must be decided; every `commandHandlers` entry that restarts, types into the pane or switches model/account must be owner-only; server.ts order arms for the tap guard, the q: check, and the clear-recs and inbox --send calls. Red on the pre-fix base, on iteration 1 and on iteration 2 (3 wiring arms with the new `ownercmd.ts`); dropping `gclear:` reds 2 arms, dropping `update` reds 3.

### Added — telegram-agy 0.5.46, telegram-grok 0.5.46, dashboard 0.5.55: Antigravity agents show the step they are on, in Telegram and in the app chat (DIVE-10800)

- lodar 12-16: «agy need to be closer to codex and claude code for telegram and 5dive app chat». On Telegram an agy (and Grok) turn only showed "typing…", which Telegram drops when the app is in the background, so a long job looked dead. Now a turn past 8 s gets one silent "⏳ Working on it · <step> · 40s" message, edited every 10 s and closed as "✅ Done in …", the Codex bridge's behaviour (`livestatus.ts` over a byte copy of telegram-codex's `progress.ts`). The step comes from a new PreToolUse `hooks/status-label.ts`; the turn ends on the Stop hook's new `turn-ended` stamp, on the next `wait_for_message`, or on a newer message. Made in the telegram-grok base and generated into telegram-agy (`generate.ts --check` green; the generator lists the new files, three of them byte copies).
- The web chat: an agy seat now shows "working: <step>" like a Claude or Codex seat. The dashboard's `status-label.ts` reads agy's PreToolUse payload (`toolCall.name`, camelCase) through the new `hooks/agy-tools.ts`, which maps agy's tool names to the Claude ones the label rules know and never reads an argument; `server.ts` turns the status poll on for `--runtime=antigravity` once a Stop hook has stamped a turn. Wired by the 5dive CLI change in the same row.
- The no-answer Stop notice says what happened in plain words instead of "🟢 agy: turn complete".
- `test/dive10800-agy-live-status.test.ts` (16 arms).
- Telegram `/model` on an agy agent is three buttons, Hydrogen · light, Neon · strong, Carbon · top (lodar 12-16: «Neon carbon hydrogen», ≈ Sonnet / Opus / Fable). A tap runs `5dive agent config <name> set model=gemini-4-<tier>` (the CLI writes agy's settings.json and restarts), keeping agy's effort suffix when the new tier lists it. What the sign-in offers is read from `agy models` (cached 10 min); a tier it lacks shows as "🔒 Carbon · needs a higher Google plan" and a tap only explains. A typed `/model <id>` the list lacks is refused before the restart (agy 1.5.32 refuses an unknown id: "invalid model selection"), and `/status` names the model from settings.json. The pure half is the new base file `model-tiers.ts`; grok has no tiers, so its `/model` is unchanged. `test/dive10800-agy-model-picker.test.ts` (17 arms).

### Added — telegram-agy 0.5.45, telegram-grok 0.5.45: Antigravity and Grok agents get Telegram's recent_messages and access_request tools (DIVE-10806)

- lodar 12-16 on DIVE-10800: «i mean for plugin capabilities». Two tools the Claude and Codex bridges have were missing. `recent_messages`: the bridge now keeps a bounded per-chat log (200 messages, local, 0600) of what came in and what the agent replied, and returns it after a restart instead of the agent asking the person to repeat. `access_request`: when the owner says "let Masha in" or "remove @masha", the agent asks the owner with Allow / No (or Telegram's pick-a-person button); only an owner's tap changes access, and the agent gets an `[access]` note.
- Made in the telegram-grok base and generated into telegram-agy (`generate.ts --check` byte-exact). `msglog.ts` and `accessreq.ts` are byte copies of telegram-codex's; `access-taps.ts` is the access slice of codex's `owner-taps.ts`. All three are copied verbatim by the generator. An `acc:` tap is answered before any tap that reaches the agent.
- Fixed on the way: the grok/agy access.json reader dropped every key it did not model, so the first save after an owner's tap would have erased the `owners` record (and the app's group settings). It now keeps them.
- `test/dive10806-agy-channel-tools.test.ts` (14 arms); `test/parity.test.ts` moves both tools into the shared fork set.

### Added — telegram 0.5.161, telegram-codex 0.5.74: the owner's Undo, Keep and Turn on buttons for Root's guard steps (DIVE-10767)

- `5dive guard block` sends the owner a card with `gu:<id>:<nonce>` (Undo) and `gk:<id>:<nonce>` (Keep); `5dive guard ask` sends `gon:<rid>:<nonce>` (Turn on). A tap lands in the new `guardtap.ts` and runs `5dive guard undo|keep <id>` or `5dive guard on --request=<rid>`, each with `--proof=<nonce> --by=telegram:<uid> --json`, only when the tapper is in the bot's owners record. A guest's tap, a malformed one and one with the wrong shape are answered and run nothing. On success the card is edited to the outcome ("Undone: 203.0.113.9 can reach the server again." / "Kept." / "Turned on."); on a refusal the CLI's one line is shown.
- Mirrors the knock tap (`kn:`, DIVE-8036), with one difference: no `sudo`. The CLI crosses to root through its own sudoers line, so the bridge runs the bare `5dive` with an argv array (no shell) and a 45 s timeout. telegram: wired in `server.ts` before the generic bridge; telegram-codex: `owner-taps.ts` (`OWNED_RE`, new `bare5dive` dep) and `taps.ts` (`SYSTEM_TAP_RE`, so the nonce is never handed to the agent). `guardtap.ts` is a byte copy in both; the Codex parity test checks it. Depends on the `5dive guard` CLI change in the same row.
- `test/dive10767-guard-tap.test.ts`.

### Fixed — browser 1.117.1 mirror: a saved document or login on the page the browser already holds (DIVE-10780)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser branch dive-10780 (1.117.1). An upload of a Vault document to the page the agent had just opened was refused both ways (exit 64): the act dropped its URL because the browser already held that page, and the saved-value hop then refused for a missing start page. The start now falls back to that profile's page; the driver still checks a login's host where it types. The use-browser skill's trigger line names Vault documents.

### Added — browser 1.117.0 mirror: documents in the Vault, used only after the owner's yes (DIVE-10699)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser branch dive-10699-vault-docs (1.117.0), on top of the 1.116.0 mirror, and carrying 1.116.1 (DIVE-10708: a box that cannot show a browser sends no Connect button). lodar 12-15: «can we also add documents to vault? like company papers / ids / contracts?». A document saved on the box goes to a site as an upload step `"saved":"<name>.doc"`, or is read with `doc-read <name> --why=…`; both ask the owner every time (kind `document`, no policy allows it), and before the yes the seat gets only an empty stand-in. Also fixed: both step loops dropped `sign` from an upload, so a saved signature's upload never asked; and an approved `sign-pdf` looped through sudo on a real box. The parity job runs the new doc-read harness.

### Fixed — browser 1.116.2 mirror: a page behind a hidden cookie banner is waited for, not read as empty (DIVE-10704)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser#223 (branch dive-10704-hidden-banner-empty, 91a11a9), on top of the 1.116.0 mirror. It also carries browser 1.116.1 (DIVE-10708, 5dive-browser#224): a box that cannot show a browser viewer refuses `connect-request` with exit 69 instead of sending the owner a Connect button that fails. Box report 3593: a read that started the browser came back with no words and exit 0, because the page's only content was a cookie banner that was still hidden, and its hidden links counted as the page. Blank is now judged by what a person would see (hidden elements do not count, and the served browser asks the live page), so a page still drawing is waited for and one that stays blank is NOT READY (exit 76).

### Fixed — browser 1.116.0 mirror: after the owner logs in through an agent's Connect and taps Done, that agent uses the login (DIVE-10669)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser branch dive-10669-own-copy-done (1.116.0), on top of the 1.115.1 mirror. Box report 3552: an agent with its own old signed-out copy of a site kept reading "expired" after the owner logged in to the box login through its Connect, because its own copy hid that login. Done now removes the asking agent's own copy when it is seen signed out, so the agent uses the new login at once; a copy that may still be signed in is kept and the agent is told `5dive browser forget <site>`. `ls` and the "is logged out" refusal say the same.

### Fixed — browser 1.115.1 mirror: the agent signs in with the login your Vault holds, instead of being told to and then refused (DIVE-10660)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser#219 (branch dive-10660-saved-signin, ce4d997, on top of the 1.115.0 mirror). Box report 3542: `connect-request google.com` told the agent to sign in with the Vault's login, then `snapshot` and `act` refused it as logged out. While the Vault holds a login for the site, a snapshot of its sign-in page and an act typing that login's saved fields now go through; Google's email and password pages allow only Vault values, and a refused login points to `--saved-failed`. Everything else still refuses.

### Fixed — browser 1.115.0 mirror: a captcha mid-form is handed to the owner in the same window, form and all (DIVE-10654)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser branch dive-10654-handoff-same-window (1.115.0), on top of the 1.114.0 mirror. Box report 3527: an agent filling Bright Data's sign-up in the automated browser met a captcha; `handoff` refused anything not in input mode, and `connect-request` restarted the browser on the homepage, losing the form. `handoff` now hands over the automated browser's own window (no restart; the agent waits until Done), a check on a warm automated box browser is shown in that window, and a sign-in's plain restart opens the tab's own page instead of the start page.

### Fixed — browser 1.114.0 mirror: on a phone, Google's sign-in window fits the screen (DIVE-10641)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser branch dive-10641-popup-fit (1.114.0), on top of the 1.113.0 mirror (DIVE-10136). "Sign in with Google" (Bright Data, on lodar's box) opens Google in a second browser window at the site's size; the phone fit only resized the main window, so Google's card ran off the right edge of the login viewer. While a phone is at the viewer, every other browser window now gets the phone's size at the corner the phone sees, and its own size back after.

### Fixed — dashboard 0.5.54: the app chat keeps "working" while a long command runs in the background (DIVE-10638)

- QA 12-14 (DIVE-10635): «run sleep 90 three times, then reply late» showed the working line for 4 s, then nothing for 4.5 minutes until the reply, so the chat looked finished. A long command runs in the background: the turn stops seconds after it starts and the job wakes the agent when it is done. The Stop hook stamped that first stop as the end of the work, and the chat dropped the line.
- `stop-reply-relay.ts` now holds the end (`holdTurnEnd`, hooks/lib/dashboard-chat.ts) while the newest web-chat message is unanswered and the turn, since its newest prompt (the message or a job's wake), started something with `run_in_background`. The server keeps the status up (its 60 s heartbeat; its 30-minute silence ceiling still ends it). The turn that answers, one that starts nothing more, or one whose text is relayed as the answer ends it as before; no transcript, or the hook's own deadline, ends it at once.
- `test/dive10638-background-turn.test.ts`: 12 arms through the real hook (the QA repro turn by turn, string and text-block wakes, answered first, relayed text, a Telegram turn, a plain turn, no transcript) plus the pure half. Mutation: the hold off, the two repro arms red.

### Added — browser 1.113.0 mirror: an agent joins a Teams, Webex, Meet or Zoom call by link and hands back notes (DIVE-10136)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser main 3be5b99 (#212, 1.113.0), with `tests/browser_mirror.sh sync`. New: `5dive browser meeting join|status|leave|ls`, `bin/meeting-runner` (guest join in a fresh profile, camera off and muted, AI-named; audio transcribed on the box with local whisper) and the `attend-meeting` skill (owner links only, follow-ups held until the owner says go). Teams and Webex passed on real meetings (DIVE-10626); Zoom refuses browser guests as bots and is reported as "not let in".

### Fixed — telegram-codex 0.5.73: a Codex dispatcher stays bounded while a step hangs, and drops stale replays (DIVE-10630)

- Box report 3504: a Codex seat's dispatcher reached 2.4 GB RSS and 64% CPU over ~80 h of 5dive control-plane failures, then after a restart replayed 2-day-old task wakes and closed ten sessions in 699 ms. `ingest` re-submitted every inbox file on each 15 s drain with no in-flight set, behind a serial lock that one unanswered app-server call held forever, and each failed file grew one more 1 s retry loop per drain.
- `inboxIngester` (dispatcher-core.ts): a file still in hand is skipped; a failed one gets a single retry chain, 1 s doubling to 60 s. `timedRpc`: `turn/start`, `turn/steer`, `thread/start`, `thread/compact/start` and `config/value/write` fail after 120 s with no answer and restart the app-server (the DIVE-9977 path), so the lock frees. Queue: a teammate turn received over 6 h ago is dropped (logged), and a teammate `/clear` of a session that has run no turn yet is skipped. Owner messages are never dropped.
- README (box report 3505): a `codex` window opened by hand is a separate session and does not get the seat's own provider key; reset the agent with `/clear` in its chat or `sudo 5dive agent send <name> /clear`.
- `test/dive10630-codex-dispatcher-growth.test.ts`: 10 arms; six mutations (no in-flight skip, a retry chain per drain, no fresh-reset skip, no stale drop in the queue, no stale drop at submit, no timeout) each turn an arm red.

### Fixed — browser 1.112.0 mirror: a seat's AGENTS.md carries a 1.5 KB browser block, not the 33.8 KB manual (DIVE-10586)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser branch dive-10586-fresh-thread (1.112.0), on top of 1.111.0 (DIVE-10570). The `5dive:browser` block every Codex, pi, opencode or grok seat gets in its AGENTS.md was the whole manual, about 8.7k tokens on every fresh thread (box reports 3432, 3433). It is now 1.5 KB: the rules that must stay loaded and a pointer to the `use-browser` skill or `5dive browser doc`. The manual moved to `plugins/browser/MANUAL.md`, which `5dive browser doc` prints, with DIVE-10570's signature text; the block keeps only its safety line (every signature asks the owner first).

### Fixed — telegram-codex 0.5.72: a Codex agent's saved state is always valid JSON (DIVE-10587)

- Box report 3434: `~/.codex/channels/dispatcher/state.json` held a lone UTF-16 surrogate escape, and jq refused the file ("Invalid \uXXXX\uXXXX surrogate pair escape"). The bridge clipped text (transcript lines, progress and note statuses, snippets, error text, `lastTurnError.detail`, a lost-thread reason) by UTF-16 units, so a cut inside an emoji left half of it; `JSON.stringify` writes that as `\udXXX`.
- Every clip now goes through `clipUnits`/`clipEllipsis`, which back off a split character. The state write (`atomicJson`) uses `wellFormedJson`, which turns any lone surrogate in a string or key into U+FFFD, so no future clip can write a file jq refuses. A state.json that is already broken still loads (the bridge's own `JSON.parse` accepts it) and is written clean on the next save.
- `test/dive10587-codex-wellformed-state.test.ts`: 10 arms; each clip site with an emoji straddling its limit, then `jq .` on the written state exits 0 and the text round-trips. With the back-off and the well-formed pass removed, 8 arms go red with the box report's jq error.

### Added — browser 1.111.0 mirror: the owner's signature, and every signature asks the owner first (DIVE-10570)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser branch dive-10570-signature (1.111.0). A fifth approval kind, `sign`, asks by default under every preset; `5dive browser sign-pdf` puts the signature the owner saved in the Vault on a PDF after their yes (bound to that file and spot, spent once; the ask shows the page with a box where it goes), and an upload of `"saved":"<name>.image"` or a click on Adopt and Sign / Sign now stops as `sign`. pdf-lib 1.17.1 is committed as `lib/pdf.bundle.cjs`. The parity job runs the new `browser_sign_pdf_unit.sh`.

### Fixed — telegram-codex 0.5.71: a Codex agent moved to its own AI provider no longer stops when its conversation gets long (DIVE-10585)

- Box report 3431: two Codex seats moved from the ChatGPT login to the owner's own provider (`fivedive-custom`) failed compaction with "Error running remote compact task: Your access token could not be refreshed", and stopped answering. Codex pins a thread to the provider it was started on: `thread/resume` keeps it, and codex 0.173 refuses a `modelProvider` override ("Cannot change this thread's model provider"). The dispatcher kept resuming the seat's old `openai` thread, so its compaction ran OpenAI's remote compact on the expired login. Measured on real codex 0.173.0 (no login): config says `fivedive-custom`, the resumed thread reports `openai` and its compaction reaches OpenAI (401). A fresh thread reports `fivedive-custom` and compacts against the configured server.
- At boot, the dispatcher compares the resumed thread's `modelProvider` with the seat's `model_provider` (`config/read`; unset means `openai`). On a mismatch, it receipts the old thread and starts a fresh one on the seat's provider. The fresh thread gets the usual handoff line and sends one notice. Memory files and the task board are untouched. `/resume` to a checkpoint saved on another provider is refused, and the agent stays on its current thread.
- `test/dive10585-codex-provider-pin.test.ts`: 7 arms. Controls: a native seat on its `openai` thread and a custom seat on its own thread keep them. No reading (no `modelProvider`, no configured provider) changes nothing. With the check removed, 3 arms go red.

### Fixed — browser 1.110.1 mirror: a live Telegram login no longer reads UNKNOWN on status (DIVE-10556)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser branch dive-10556-cold-unknown (1.110.1, on top of 1.110.0). When a quick `status` look sees neither marker and the adapter names a longer wait, it looks again in a served browser it starts and stops; Telegram waits 25 s there. The UNKNOWN line says "acting verbs stay refused" only when they do (box report 3331). Parity runs the new `browser_status_served_look_unit.sh`.

### Fixed — hosted 0.6.1: a new team's first job survives the switch to the owner's own AI, and shows on Tasks from the first minute (DIVE-10544)

- lodar, 12-13, signing up as a Market Publishers buyer: the report he picked during onboarding was never worked and Tasks showed nothing. The first job went to the team lead as a one-shot `agent ask` typed into its window. Three minutes later he connected his own AI, the box moved the team onto it, and that move restarts every seat. The fresh session never saw the ask, nothing re-sent it, and the job stayed "running" with no task on the board.
- A team lead's first job is now an open task on the board, assigned to the lead in the team's project, high priority, no grader, from the moment it starts. The lead plans it and hands parts to the team. The owner sees it on Tasks while it runs, and a restarted seat picks it up again from the board. When the lead closes it, its result is the first message, as before, and the done report names the task. A restarted run waits on the task it already filed, never a second one. The wait ends after 24 hours from filing (the unit's hard limit is now 97 hours).
- A solo agent is still asked directly, and now a restart mid-job no longer loses the job: the seat's unit is watched while the ask waits. A new start of the unit ends that ask, and the job is sent again to the new session, at most 3 times (`resent` on the record).
- Not a lead (a solo project, a member, an archived team, an unreadable project list), or a board that refuses the row: asked as before. A cancelled team task fails the job with the reason.
- `tests/hosted_first_job_unit.sh`: TM1-TM6 (the team task) and RS1-RS2 (the restart re-send), plus NC3-NC5: a copy that never watches the seat, one without the open-task check and one that always asks are each caught. J0 and W4 re-pinned to the new limit and the new carried body. 66 arms, 66 pass.

### Fixed — dashboard 0.5.53: an agent working a task stops posting progress in the owner's app chat (DIVE-10516)

- Every message an agent sends to the app chat pings the owner's phone. The dashboard plugin's instructions said only "anything you want them to see must go through the reply tool", so a turn working a task another agent filed used the chat as its status board (one box: 65 progress lines in 3 days).
- The default and Antigravity instructions now carry the Telegram plugin's rule (send only: finished, blocked on the owner, or your own mistake; progress goes where you track work) plus one line: a turn working a task another agent filed reports on that task, its result or a gate, and writes in the chat only to answer the owner or when blocked on them. Grok and the chat-only visitor agent keep their own contracts. No push-side change.
- `test/dive10516-owner-chat-rule.test.ts`: 3 arms. Mutations: the rule dropped from the Antigravity branch, then from the default branch, each red.

### Fixed — mod 0.6.8: a partner's seat opens pull requests on the partner's own private org without the weekly escape (DIVE-10538)

- Report 3297: every week the partner's seat opens a pull request on the partner's own private repo, and every week the guard refused it twice. `public-wording` read the partner's name in the repo path as a public mention, although that rule covers only public 5dive-ai repos. `external-reply` treated the partner's org as a foreign project, so the seat had to set the escape, restart, open the pull request, unset it and restart again. lodar to that seat, 2026-12-13: take the initiative yourself, don't wait on my clicks.
- `public-wording`: a command naming the partner's own org with `--repo`/`-R` is no longer judged, on any seat, the same as a private `lodar/` repo. A public 5dive-ai repo is judged as before. A look-alike org (a prefix or suffix on the name) is judged too.
- `external-reply`: new per-check engine field `allow_env`. It names a seat setting that lists further permitted values, comma- or space-separated, matched whole and case-insensitively. Both checks read `FIVEDIVE_MOD_GUARD_OWN_ORGS`. Only the partner's seat sets it to its org, so no other seat, main included, can publish there without approval. Without the setting, or with `0` or `false`, nothing changes. Unlike `FIVEDIVE_MOD_GUARD_EXTERNAL_REPLY_APPROVED`, it opens one org and not every org.
- `test/mod-guard.test.ts`: 8 new arms. Report 3297's command passes on the partner's seat. The same pull request on a 5dive-ai repo is still refused. The partner's org without the setting, any other org, a look-alike org and a chained foreign comment are all refused. Engine arms cover `allow_env`.

### Added — hosted 0.6.0: `5dive calls`, the call minutes a plan includes (DIVE-10481)

- Market Publishers' all-in plan includes 30 call minutes a week on 5dive's phone account (api#1018). `5dive calls allowance|place|status` is how an agent on that server uses them: minutes left, place one call (only its six named string fields reach the API), read it until it ends. The phone key stays on the API.
- Built as DIVE-10442 in the core CLI (5dive#1952), closed unmerged by lodar: "we ship to people who self host and our call was to keep core lean and composable". Moved here unchanged in name and answers; core gets no lines. A self-hosted server never has this plugin, so there `5dive calls` is an unknown command.
- Who can call: root and admin seats. A plugin verb cannot give standard seats a sudo grant, and that grant would be a core line, so a team member gets `lead_only` ("calls run from your team lead on this server") and hands the request to its lead (decided on DIVE-10481, 12-12).
- `tests/hosted_calls_unit.sh`: DIVE-10442's arms against a mock API (allowance, place with field filtering, every API answer, bad stdin and ids send nothing, no box identity), plus lead_only for a seat that cannot read the identity, the bearer never on argv, and the wiring (plugin.json verb, executable, marketplace). Runs in `parity.yml`.

### Added — telegram-codex 0.5.70: /goal, /checkpoint, /resume, /update, the wait-loop guard and «More» on Codex (DIVE-10452)

- The rest of the Codex parity list (DIVE-9629's residual, found again by the DIVE-10435 audit). /goal uses Codex's own thread goal (codex 0.153.3 `thread/goal/set|get|clear`): `/goal <text>`, `status`, `pause`, `resume`, `clear`. A goal set while idle starts a turn on it; a turn Codex starts on its own to continue the goal is adopted, so its answer reaches the chat that set it and the queue waits for it.
- /checkpoint pins the dispatcher's current thread; /resume reopens it (`thread/resume`) at the turn boundary, the current thread kept as a session receipt. A failed or oversized resume keeps the current one.
- /update runs `5dive-refresh-plugins.sh <agent>` (it stages every fork plugin) and restarts only when this bridge moved; a seat sudo refuses says so.
- `hooks/wait-loop-guard.ts`: the Claude plugin's DIVE-9613 detector (`hooks/wait-loop.ts`, a byte copy) as a Codex PreToolUse deny, declared in `.codex-plugin/plugin.json` `fivedive.codex_hooks`. 5dive-agent-start wires it on dispatcher seats with Telegram (the CLI half of this row) and the dispatcher trusts it.
- «More» on the permission prompt opens the full command, reason, cwd and model in place, Allow/Deny kept.
- Dropped with reason: Claude's silence-watchdog nag. On a dispatcher seat the bridge itself sends the ack and the live progress line, and 0.5.67's stall watchdog handles a silent turn; the old opt-in ping hook stays as it was.
- `test/dive10452-codex-parity-residual.test.ts`: 23 arms. Mutations: goal-turn adoption off, guard never denying — each red. `parity.test.ts` and `codex-phone-controls.test.ts` pins updated for the four commands and two controls.

### Added — teams 0.8.0: the agent interprets a phone call between its owner and someone who speaks another language (DIVE-10455)

- Slice 2 of Interpreter mode (slice 1, the app's Call screen, was DIVE-10072). `5dive agent teams phone interpret <agent> <+number> --owner=<+number> --their-language=<lang> [--owner-language=English]`: the agent's Teams number rings the owner, then brings the other side into the same call, and its voice translates both ways.
- The interpreter is its own OpenAI realtime session on the firm's key: no tools, none of the agent's phone instructions, so nothing said on the call can file a task, hang up or make it answer. A tool call is refused on the socket. Translations finish even when someone talks over them (`interrupt_response: false`, no StopAudio), and the call's audio is dropped while its own translation plays plus 400 ms, so it never translates itself.
- The end-of-call task is the record both ways (🗣 heard / → translated), so the owner keeps what was agreed. If the other side does not pick up, or Microsoft refuses to add them, the owner hears it in their language, the line hangs up after 7 s, and the record says why.
- Same live-arm residual as DIVE-9956 (no test tenant; lodar 2026-12-06: the first client's tenant is the e2e). Added to its unverified list: the `participants:add` body for a phone number on a Teams resource-account call, and whether ACS's mixed stream carries the bot's own audio (the echo gate covers it either way).
- `test/dive10455-teams-phone-interpret.test.ts`: 10 arms against fakes of ACS and OpenAI. Mutations, each red: no echo gate, barge-in stopping a translation, tools run in interpret mode, the other side added twice, the session minted with the agent's own setup. `tests/teams_phone_cli_unit.sh`: 3 new arms for the verb.

### Fixed — browser 1.110.0 mirror: a refused saved sign-in says what the site said, and a suspended account stops (DIVE-10553)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser branch dive-10553-signin-refused (1.110.0). An `act` that typed a saved login and got the sign-in form back now quotes the site's own line (box report 3327: «This account has been suspended. Please contact us.», hidden for 5 days while a job signed in every 30 min) and names the next step: suspended or "contact us" → stop and tell the owner; a wrong login → `login-ask --saved-failed`. Saved values are masked in the quote; still exit 75, `--json` adds `signin_error`. The parity job runs the new `browser_signin_refused_unit.sh`.

### Fixed — browser 1.109.2 mirror: a slow page is read as far as it got, and a page still drawing is waited for (DIVE-10483)

- `plugins/browser` re-synced byte for byte from 5dive-ai/5dive-browser#213 (1.109.2); it also carries 1.104.0 to 1.109.1, which this copy had not taken yet. On a served browser, a page whose DOMContentLoaded came after the 30 s goto timeout exited 69 with nothing (box report 3016); it now comes back with what had loaded, `partial: true`, exit 76. A page still blank after the settle is looked at again every 500 ms for up to 10 s. A failed read leaves no empty artifacts directory, and the browser's reason is one plain line.

### Fixed — telegram 0.5.160, telegram-codex 0.5.69, telegram-grok 0.5.43, telegram-agy 0.5.43, telegram-opencode 0.5.21: after /login, the owner hears it worked (DIVE-10412)

- lodar, 2026-12-12, /login on a self-hosted box: "stuck on Submitting… not showing it was successful" — "but it worked". `5dive agent auth poll` writes state ok and then restarts the agent's own unit to load the new token. Since DIVE-10411 that poll runs as a child of the bridge, inside that unit, so the restart killed the bridge before the poll returned ok, and the ✅ line was never sent.
- New `loginconfirm.ts`: a marker (chat, sign-in session, time; never the code) is written before the code is submitted. On boot, a marker under 10 minutes old is polled once to its end and reported: "✅ Signed in — your agent is back on the new login.", or the failure reason. An older marker is dropped silently. Works with every CLI version, so self-hosted boxes need only the plugin update.
- The forks' device-code /login (and the base's self-poll path) had the same cut-off: the CLI restarts on the new credential file there too. Their marker carries the session's own end (`until`, capped at one hour) so the approval wait is covered. Shared `loginconfirm.ts` is byte-identical in all five bridges and on the generator's copy list; the codex package lists it.
- No double ✅: the in-process ending (a CLI that does not restart us) clears the marker before it reports; a submit error clears it too. The boot check runs once per process, and a newer /login's marker is never taken by an older one.
- `test/dive10412-login-confirm.test.ts`: 23 arms (fresh marker → exactly one ✅ and the marker gone; stale and future markers dropped unpolled; error reason; no answer stays silent; timeout cancels; a newer /login survives; server.ts writes before submit, clears on both endings, checks from onStart; each fork carries the same module, marks before its wait, clears before its report and checks once from onStart). Mutations: boot check off, in-process clear removed, age check off, a fork's clear removed — each red. `dive10411-auth-sudo-first` now counts five sudo-first sign-in calls per fork (the boot-time cancel).

### Fixed — telegram 0.5.159, telegram-codex 0.5.68, telegram-grok 0.5.42, telegram-agy 0.5.42, telegram-opencode 0.5.20: /login says why the sign-in link never came (DIVE-10411)

- lodar, 2026-12-11, /login on a self-hosted box: "Login didn't produce an auth link in time". The auth session had already ended in `error`, and `5dive agent auth poll` carried the reason (the login screen's last lines, or "login process exited before printing an OAuth URL"), but every bridge dropped it and printed the timeout line.
- New `loginfail.ts` (pure, byte-identical in all five bridges; added to the generator's copy list): `error` → "⚠️ Login failed: <reason>" with the retry hint, the reason stripped of terminal codes and cut to 300 characters; `expired` → the reason if any, else "the login session expired". The timeout line stays only for a real 90 s wait with the session still waiting for its link.
- `test/dive10411-login-fail-reason.test.ts`: 19 arms (each state; the reason cleanup; every bridge imports the helper, carries the same copy, and its reply is the reason on error and its timeout line on a real timeout).

### Added — telegram 0.5.158: the agent can change a group's photo, name and description when its owner asks (DIVE-10354)

- Box report 2800: an owner asked their lead agent to set a logo it had made as the group photo. Its bot was a group admin, but the plugin had no tool for it.
- New tool `set_group` {chat_id, photo_path?, title?, description?, request_chat_id?, request_message_id}: `setChatPhoto` (a local .jpg/.png, max 10MB, under reply's file rules), `setChatTitle`, `setChatDescription`.
- Owner-only in code: the call names the message that asked, and the bridge checks it delivered that message from an owner within the last hour (`AskLedger`, recorded in `deliverInbound`). A guest or member's ask is refused with nothing changed.
- Groups only (a DM chat_id is refused before any call). It checks the bot's own admin rights first: without "Change group info" it says "make me an admin with Change group info" instead of a raw 400.
- `plugins/telegram/groupset.ts`, `test/dive10354-set-group.test.ts`.

### Fixed — devteam 0.4.9: `5dive push` works again on a customer's server (DIVE-10386)

- Reports 2837/2839: on a customer box installed since CLI v0.143.0, every `5dive push` refused with "PII content scan COULD NOT RUN — no scanner payload on this host". DIVE-9307 moved the guard-home staging out of the public installer into ops, which stages it on 5dive's own hosts only (the denylist is 5dive's own PII and means nothing for a customer's repo), so no new customer box has one.
- `_push_pii_required` (new) says whether a host is one of ours: any one trace of the staging — the guard home, the per-user guard home, `/usr/local/lib/5dive/pii-guard-src`, ops' `/usr/local/lib/5dive/ops-pii-guard` or its cron file, or an explicit `/etc/5dive/pii-scan-required` marker. With no payload AND no trace, the scan is skipped with one notice line and the dry-run says "skipped", never "clean". With any trace and no payload it still refuses (DIVE-2264); with a payload it scans as before. The range bound is still resolved on a skip, since the first push into an empty repo reads it (DIVE-9177).
- The root pass runs over `sudo -n`, which strips the `PII_*` overrides, so a caller cannot skip the deciding pass on one of our hosts.
- `tests/devteam/push_unit.sh`: 14 new arms (no home and no marker proceeds and says so once; a marker with no payload refuses; a payload still refuses a hit; the authoritative pass on each kind of host; the default trace list; a mutation arm). 161 pass; 11 of them are red on the pre-fix `cmd_push.sh`.

### Changed — dashboard 0.5.52: encrypted chat envelope v2, a post-quantum layer in every message key (DIVE-10188)

- `plugins/dashboard/e2e.ts` gains envelope v2: each recipient's wrap key also takes an ML-KEM-768 shared secret (`HKDF(ECDH || ML-KEM, …)`, the KEM ciphertext and key bound in the info), so envelopes recorded today stay closed once P-256 falls. v1 is unchanged and still opens.
- ML-KEM is handed in by the caller (`Kem`, @noble/post-quantum 0.7.1's `ml_kem768`), so the file stays import-free and byte-identical in the 5dive app and the CLI's root verb, which seal and open; this plugin only carries envelopes (`parseEnvelope` already took any numeric version).
- `docs/chat-e2e.md`: the v2 wrap, ML-KEM keys riding inside the sealed roster (`sync.kem`, `roster.devices[].kem`, `boxKem`), v2 only when every recipient has a key.
- `test/dive6876-chat-e2e-envelope.test.ts` passes unchanged (v1 arms); the v2 arms live with the code that seals: 5dive `tests/chat_e2e_unit.sh` and the app's `chat-e2e-v2.test.ts`.

### Fixed — telegram 0.5.157, dashboard 0.5.51, teams 0.7.1: a message typed into the agent's screen while a Claude Code dialog is open is no longer lost (DIVE-10124)

- DIVE-10123 real-prod e2e, 2026-12-07: a fresh demo-AI agent's setup installed browser@5dive-browser while its session was open, and Claude Code 2.1.337 asked "Turn on the plugin …? It was installed while this session was open". The next web-chat message was typed into that dialog: its Enter chose "Not now", the text was gone, and the row was acked as delivered, so a restart did not bring it back. DIVE-5255's first-boot question was the same class.
- The pane injector (`channelroute.ts`, the three copies kept identical) now reads the pane first. A dialog is open when the last ❯ line is a numbered option (`paneDialogOpen`). It then types nothing and presses no Enter: it waits up to 20 s for the dialog to close, then presses Escape once (cancel, the way a person would leave it; nobody else is at this seat's keyboard), and types the message after it. A dialog that survives the Escape, or opens while the message is typed, throws `PaneDialogOpen` with nothing submitted. Each step is logged (lifecycle.log on dashboard and teams, stderr on telegram).
- Dashboard: a held message is thrown instead of falling back to the notification a refused seat drops, so the pending row stays unacked and is offered again.
- `test/dive10124-inject-waits-out-a-dialog.test.ts` (all three modules, plus a real tmux pane that opens with a dialog).

### Fixed — telegram 0.5.156: a message Claude Code drops because the AI sign-in is refused gets an answer from the bot (DIVE-10106)

- lodar 2026-12-07: a company admin switched off Claude subscription access for Claude Code, and the agent's Telegram went silent with no word. Claude Code 2.1.337 then never loads the org policy ("--channels waiting for your organization's policy · Messages are dropped until it loads"): it logs "Channel notifications registered" and drops each message before its own `notifications/claude/channel (<n> chars)` line, so no turn runs and the StopFailure hook never fires.
- The bridge now counts that line before and 15 s after each message it hands over (`signinwatch.ts`). Not taken in: it reads why from the seat's newest transcripts (the newest assistant entry) and tells the sender itself, once per 3 h per chat, kept on disk (`signin-drop-notified.json`). A delivered message clears it. The company's refusal (`oauth_org_not_allowed`) says the admin switched the sign-in off and both fixes (another AI from the agent's card, or the admin); another sign-in refusal gets the /login line; no refusal on record gets "my AI hasn't loaded its account settings" with /restart. A partner client's box never names 5dive.
- The StopFailure hook tells a turn the company refused the same way, instead of "The agent stopped with an error" (`hooks/lib/signin.ts`: `isOrgRefusalText`, `ORG_REFUSAL_NOTICE`).
- `test/dive10106-signin-drop.test.ts`.
- 0.5.156 follows DIVE-10114's 0.5.155.

### Fixed — telegram 0.5.155: the wait guard no longer refuses a call that only mentions the word sleep (DIVE-10114)

- teal-fox 2026-12-06/07 and main on poke-two: a python heredoc scanning for a regex, a `--title "…the word sleep inside…"` argument and a heredoc that only wrote a `.mts` file were refused as "a wait, with no end". Any operand after the word counted as an endless sleep, and a python/JS `for` opened a loop no `done` closed.
- `sleep X` now counts only when X is a duration (`15`, `"15"`, `.5`, `2m`, `infinity`) or an expansion (`$D`, `"$D"`, `${D}`, `$(…)`, backticks); any other word is skipped. A `for` with no `do`, a JS `for (` and a python `for … :` are not shell loops. Every real wait the guard refused before still refuses. `test/dive9613-wait-loop-guard.test.ts`.
- 0.5.155 follows DIVE-10106's 0.5.154.

### Fixed — voice 1.11.11: hearing is told the box's own words, so "5dive" and the agents' names come through (DIVE-10107)

- Mirrors 5dive-voice 1.11.11. Box report 2420: four short dashboard voice notes in a row came out garbled on local whisper `base`, and "5dive" was heard as "Five Guys". Nothing in a note's sound spells our brand or an agent's name.
- `5dive-transcribe` now sends whisper-service an `initial_prompt`: "5dive", then each `agent-*` seat's name, oldest first, under 200 characters (the lead seat `claude` is left out). `whisper-service` passes it to faster-whisper, cuts it at 200 and lists it in `/health`'s `accepts`; a service on older code ignores the field. OpenRouter gets the same text as `prompt`, and a model that refuses it is asked once more without it, keeping the language. Measured on base: 5dive spelled right in 5 of 5 test notes with it, 0 of 5 without; median time unchanged. 5dive-voice `tests/stt-vocabulary.test.sh`.

### Added — mod 0.6.7 and devteam 0.4.8: a banned word is refused before a public pull request or push, not after (DIVE-10006)

- lodar 2026-12-06, on a public pull request and release that named a country's language: public repos never name it. The repos' wording check only runs once a pull request is already visible, and a pushed commit message cannot be taken back.
- mod: guard policy `public-wording` refuses `gh pr create|edit|comment|review`, `gh release create|edit` and `gh issue create|edit|comment` whose text, body file or notes file names any word on the public list (the language, the country, its cities, partners, region-only services, .ru sites). A command that names a private `lodar/` repo with `--repo` is not judged. The file spells none of the words: the patterns are written as escapes. Opened only by `FIVEDIVE_MOD_GUARD_ALLOW_PUBLIC_WORDING`.
- devteam: `5dive push` to a 5dive-ai repo runs the same list first, over the branch name, the pull request title and body, and the commit messages, added lines and file paths not yet on any remote ref, and refuses with what to write instead. The list is read from 5dive-ai/5dive@main (cached 6 h); if it cannot be fetched the push goes on with a warning, and CI still checks.
- Comments, tests and notes across the plugins name the code `ru` or the Cyrillic script instead of the language; the name-forms helper is now `cyrillicForms`. Behaviour is unchanged.

### Fixed — dashboard 0.5.50: an ask with one button shows that button in the app chat (DIVE-10004)

- An agent's question with a single option (a lone «Done») was dropped to plain text by `parseQuestion`, which wanted 2 to 10. It now takes 1 to 10, as Telegram does; none is still not a question. A box whose 5dive relay predates one-button asks refuses it, and the question then goes as one numbered line, never lost. `test/dive6715-dashboard-chat-parity.test.ts`.
- 0.5.50 follows DIVE-10003's 0.5.49.

### Fixed — dashboard 0.5.49: the live step in an app chat follows the chat's language, and the app chat says when the owner last wrote (DIVE-10003)

- DIVE-9861 gap 3: in lodar's non-English (`ru`) chat with Felix the step under the reply read «Note the pending archive login in the queue…». The status-label hook writes the model's own English description of a command; the server now shows the step in the language the person last wrote in that chat: a step already in that language as written, else the tool's fixed phrase in that language (`statuslang.ts`). An English chat is unchanged; Telegram is untouched.
- The hook also writes `generic`, the tool's fixed phrase, beside the description.
- Every web-chat message stamps `~/.claude/channels/dashboard/last-inbound` (epoch seconds, 0600). The browser plugin reads it to send a Connect or take-over ask to the app chat while the owner is talking there (gap 5, 5dive-browser).
- `test/dive10003-dashboard-status-lang.test.ts`.

### Fixed — voice 1.11.10: an agent speaks in its own persona voice on a box with a shared sign-in (DIVE-10000)

- Mirrors 5dive-voice 1.11.10. Box report 2203: Felix (voice Charon, male) answered in the box default female voice. The persona lookup read `CLAUDE_CONFIG_DIR` first, and every login shell has it pointed at claude's folder (or an auth-profile folder on a shared sign-in), where Felix's persona is not.
- The persona is now read from `.claude/persona.yaml` in the calling user's own home (from passwd); `CLAUDE_CONFIG_DIR`, then `HOME`, only when that holds none. An explicit `VOICE_PERSONA_FILE` still wins. 5dive-voice `tests/persona-home.test.sh`.

### Fixed — telegram 0.5.153: the carry-over nudge and /context count against the whole window again (DIVE-9958)

- lodar 2026-12-04: «you started showing me Context's at ~45% - but its only 178.7k / 1m tokens». Claude Code 2.1.334+ measures the statusline's `used_percentage` against the seat's auto-compact window (400k on a 5dive claude seat), so the 45% nudge fired at ~180k and /context printed 46% next to "184.5k / 1m".
- Both now count used tokens / `context_window_size` (`hooks/lib/context-usage.ts`) and never read `used_percentage`: that cache reads 18%, and the nudge stays silent until ~450k. Thresholds unchanged. A seat with no compact window reads the same as before.

### Fixed — voice 1.11.9: a reply whose OpenRouter key fails is spoken in the free voice (DIVE-9950)

- Mirrors 5dive-voice 1.11.9. When the paid voice fails for a reply (OpenRouter's 402 once a capped key runs low, a revoked key, an outage), that reply is spoken by edge-tts in the agent's own Microsoft voice instead of falling back to text. `backend` stays `openrouter`, so the next reply tries the key again. `fallback_local=0` in the voice config turns it off; an explicit `--backend=openrouter` never falls back.

### Fixed — telegram-codex 0.5.67: a Codex agent no longer goes silent when a turn stalls (DIVE-9977)

- Box report 2302: a 73-word reply was refused by the chat cap, the rewrite turn started and then the app-server sent nothing for 6+ minutes; three owner messages stayed queued with no answer and no error. Nothing timed out a turn that had started.
- The dispatcher's 15 s tick now interrupts a turn that has been silent for 5 minutes (30 with an item open; never while an approval waits on the owner). The chat gets one line and the queue moves. An interrupt the app-server does not honour within 60 s releases the turn and restarts the app-server through the run-loop.
- A rewrite turn that stalls or fails sends the over-cap reply as written, never silence. `test/dive9977-codex-stall-watchdog.test.ts`.

### Fixed — telegram 0.5.152 (+ telegram-codex docs): the 👍 rule no longer breaks the rules' word budget (DIVE-9940)

- 0.5.151 put the reaction sentence in the MCP instructions too, which took the rule sentences to 144 words, over their 119-word ratchet (`tests/telegram_instructions_unit.sh`). It merged while GitHub Actions was down, so no check saw it. The sentence is out of the instructions block again (the block is 0.5.150's, byte for byte); the rule stays in the `react` tool description, the silence reminder and the notify-user skill.
- telegram-codex README roadmap and TODO name v0.5.66 (`test/codex-compat.test.ts`).

### Fixed — telegram 0.5.151 (+ telegram-codex 0.5.66, telegram-grok 0.5.41, telegram-agy 0.5.41): a 👍 is only for a message that needs no reply (DIVE-9940)

- lodar 2026-12-04: «thumbs up emoji should be used if reply not needed… you and marketing and other bots overuse it now». The silence reminder credits any reaction as contact (DIVE-4276), so a seat quieted it with a 👍 on a question it had not answered yet.
- The wording every seat reads now says it: the server instructions, the `react` tool description, the silence reminder and the notify-user skill. A question or request gets words; a reaction only on an ok, a thanks, a tap already handled. The codex, grok and agy forks get the same `react` description. No behaviour change: the reminder still treats a reaction as contact.

### Added — dashboard 0.5.48: an encrypted app chat gets the browser's Connect button (DIVE-9861)

- A 5dive server's agent with no Telegram owner now asks for a site login in its app chat (browser 1.104.0, 5dive-browser). An encrypted chat refuses a message the server did not seal, so root drops that ask in this seat's notice outbox (or a Codex seat's dispatcher outbox) and the dashboard seals it: the words, Done / Not now, and the Connect link, which rides inside the seal and never crosses the API in the clear (the CLI's `seal` keeps `link` from DIVE-9861; an older CLI drops it, so the owner gets the words and the two buttons).
- `question.ts parseLink`: https and a label of up to 60, as the app's `chatLink`; anything else is dropped. In a clear chat a direct post carries the link in metadata; the relay's fixed ops carry none, so a standard seat sends it without the link and says so on stderr.
- Harness: `test/dive6876-dashboard-chat-e2e.test.ts` A5b (the link sealed, absent from the envelope), `test/dive6715-dashboard-chat-parity.test.ts` parseLink.

### Added — telegram 0.5.150: /alerts — pick which limit alerts you get, per AI subscription (DIVE-9779)

- `/alerts` answers one message: a block per subscription («Claude (max1) · 10 agents») with three switches, «When work starts waiting», «When it runs out», «When it's back», and the line «An agent that answers your clients goes silent when the limit runs out.» A tap runs `5dive usage alerts set <account> --<switch>=on|off` (DIVE-9778) and edits that same message. No percentages; «Details» shows the state in words and points at /usage.
- English and ru (`alerts.ts` string table, the tapper's language). Root-only like /usage's board: a standard seat gets the admin-tier line. Default profile only; the lite menu and the generated forks have no such command.
- Harness: `test/dive9779-alerts.test.ts` (keyboard builder, tap handler with a stubbed CLI, RU strings, wiring); the registry pins in the lite and parity tests move by this one entry.

### Fixed — browser 1.103.4 mirror: the robot-check ask no longer fails on large pages (DIVE-9732)

- `plugins/browser` re-synced byte for byte (`tests/browser_mirror.sh sync`) from 5dive-ai/5dive-browser main @aadea6f (1.103.4, DIVE-9666). `snapshot --json` put the page tree and delta on jq's argv, which Linux caps at 128 KB per string, so on a big page it printed nothing and the owner never got the robot-check button. The JSON now goes by stdin and `--slurpfile`; the same move covers act's look, replay's result and a tool's values, outputs and trial.
- parity: the upstream snapshot_argv harness runs on this copy in the harness step.

### Fixed — browser 1.103.3 mirror: a read's files are deleted after 7 days, so a box's disk no longer fills (DIVE-9730)

- `plugins/browser` re-synced byte for byte (`tests/browser_mirror.sh sync`) from 5dive-ai/5dive-browser main @78348e6 (1.103.3, DIVE-9706). Boxes that install `browser@5dive-plugins` were still on 1.100.1.
- It also carries the upstream versions never mirrored: 1.101.0 (DIVE-9520, paying and saved logins checked by the browser, not the agent's word), 1.102.0/1.102.1 (DIVE-9527/DIVE-9621, watch the box's browser), 1.103.0 (DIVE-9646, fetch hint and finish check on Codex agents), 1.103.2 (DIVE-9700, a hung box browser is restarted).
- parity: six more upstream harnesses run on this copy in the harness step, as upstream runs them before its playwright-core install: approval_amount, input_gate, wait_seats, watch, hung_daemon_restart, read_artifacts_prune.

### Added — telegram-codex 0.5.64: the partner-client bot (the Telegram lite profile) on Codex (DIVE-9659)

- lodar 2026-11-30: «support codex as much as we support claude». `TELEGRAM_PROFILE=lite` did nothing on a Codex seat, so the CLI and the API refused it for Codex. Now the same flag gives the client's bot: the lite commands only, English and ru (every other command, `/task_N` included, answers /help); a stranger is told to ask the owner, never given a pairing code; no typed gate answers, no needs-you banner.
- The dispatcher's own lines (sticky progress ack, «🆕 Fresh session», model notices, failure detail) become the typing indicator or one plain lite line; the detail goes to `ops-failures.jsonl`. The thread starts or resumes with the client rules appended to its developer instructions, and a seat switched back to the default bot resumes once with the default text.
- `lite.ts` and `local-only.ts` are byte copies of the Claude plugin's; the Codex-only part is `lite-door.ts`. Harness: `test/dive9659-codex-lite-profile.test.ts` (18 arms; the 4 dispatcher and wiring arms go red on the pre-change code).

### Added — dashboard 0.5.47, telegram-codex 0.5.63: the web chat shows the step on a Codex agent, and its voice notes are heard in the owner's language (DIVE-9646)

- dashboard: the manifest declares `fivedive.codex_hooks` (PreToolUse `hooks/status-label.ts`, Stop `hooks/codex-turn-end.ts`), which the 5dive CLI wires into a Codex seat's config.toml. `status-label.ts` reads Codex tool names (`exec`, `exec_command`, `shell`, `unified_exec`, `apply_patch`, `request_user_input` …) as the Claude tool they are (`hooks/codex-tools.ts`); only the name is mapped, never the command text. On the Codex dispatcher's adapter the server now polls the status files and opens "working" for a web-chat message, but only once the seat's Stop hook has stamped a turn there, so a seat whose 5dive does not wire the hooks yet never shows "working" for 30 minutes.
- telegram-codex: every allowed inbound records the sender's Telegram language in `<state>/lite-lang` (`lite-lang.ts`, the Claude bridge's rule: ru, else English), the file `5dive-transcribe` reads for a note in `<state>/inbox/`. Before, a Codex seat's voice notes were heard with no language hint.
- Not changed, measured: the usage-limit notice and auto-resume already reach the web chat on Codex (the dispatcher, DIVE-9629); question taps are not wired (the dispatcher has no handler for Codex's `request_user_input`, and it is off outside plan mode); persona voice already works (a Codex seat carries `~/.claude/persona.yaml`, where `voice-backend.sh` reads it).
- Harness: `test/dive9646-codex-chat-status-voice.test.ts`, 10 arms, including an end-to-end run of the adapter.

### Added — telegram-codex 0.5.62: a Codex agent sees who said what, and answers formatted, quoted, with a reaction or an edit (DIVE-9628)

- **Who said what.** Every chat message reaches the dispatcher's model with a `<telegram …>` line (its own input item, never mixed into the words): `user`, `name`, `user_id`, `message_id`, `sender_role` (owner, guest or member), and the forwarded-from, replied-to and quoted keys of the Claude plugin (`replyctx.ts`, byte copy). Values are flattened, so a crafted display name cannot forge an attribute. The pane path's `<telegram>` tag gets the same keys.
- **Groups, as on Claude.** Called by @mention, a reply, its name, the app's "Also answers to" names or `mentionPatterns` (was: the literal @username only). A message that does not call it goes to a group log, and the untagged lines since the last call ride in front of the next one; an edit is logged beside its original. A non-owner's words are fenced as untrusted (`untrusted.ts`). "Owner only" (`groupsOwnerOnly`) drops everyone else before the log, a forum-topic-bound group answers only in its topic, and bots are dropped unless `botToBot` allows them (loop + rate guard, `botguard.ts`). The owner adding the agent from the app lets the group in at once and it says hello; anyone else's add waits in `discovered` (`groupjoin.ts`). Byte copies of the Claude plugin's `grouplog.ts`, `botguard.ts`, `untrusted.ts`, `groupjoin.ts` (one type import differs), pinned by the harness.
- **The owner record.** The first paired user is stored as `owners` (the Claude plugin's `nextOwners`), so `sender_role` and "owner only" mean the same thing; access.json's group keys are no longer dropped on the plugin's next save.
- **Answers.** Markdown goes out as Telegram formatting (`tg-html.ts`, HTML mode; plain text if Telegram refuses the markup) instead of being stripped. A turn's first answer quotes the message it answers in a group, and in a DM once the owner has written again. The model can add a `[[react:👍]]` line (a reaction alone sends no text) or start with `[[edit]]` to replace its last message in that chat.
- Residuals: a group with an empty `allowFrom` still admits only paired users (Claude opens it to members); a thread resumed from before this release learns the new directives at its next new session; the boot greeting and the first-job reply are a separate row.
- Harness: `test/dive9628-codex-chat-context.test.ts`. Three structural pins in older codex tests follow the new outbox send and the wrapped turn text.

### Fixed — telegram-codex 0.5.60: button taps, round videos, failed photos and permission prompts work as on Claude Code (DIVE-9623)
- A tap on a button the bridge does not own (a keyboard the agent sent itself) was dropped and the tapper's spinner kept running. It now reaches the agent the way a typed message does, as `[callback_query data=…]` (the Claude Code wording, DIVE-279), and the tap is answered. A tap on one of 5dive's own buttons (gate answers, connect requests, access requests and the rest) is never forwarded, since those can carry a human nonce; it gets a short toast (`taps.ts`).
- A round video note had no handler and was ignored. It is handled like a video.
- A photo whose download failed reached the agent as a bare "(photo)". `photofetch.ts` (DIVE-8489) is now shared byte-exact; on the dispatcher path the bridge retries once and either hands the photo over or names both reasons and the file id; on the MCP path the inbound carries `attachment_error` and the file id.
- A permission prompt went to the first allowlisted DM only. It goes to every one (a request that names its chat is still asked there, DIVE-5504); the answer file is created exclusively, so the first answer wins, and every copy is edited. The prompt copy stays English (the Claude Code strings need its per-chat language tracking); `/login` stays off the fork menu by design (unverified self-poll sign-in path).
- Harness: `test/dive9623-codex-parity.test.ts` (16 arms; the 4 wiring arms go red on the pre-fix server.ts).

### Added — telegram-codex 0.5.59: the owner's buttons and gates work on Codex (DIVE-9627)

- lodar 2026-11-30: «we need to support codex as much as we support claude». On a Codex seat these taps reached the bridge and fell off its router: browser Approve/Decline (`bap:`/`bdn:`), «Connect <site>» (`bconn:`/`bdone:`), knock Allow/Admin/No (`kn:`), access Allow/No (`acc:`), council veto and ballot (`veto:`/`cvote:`), the card's `gans:`/`gresend:`/`twake:` and the digest's `gclearall`. New `owner-taps.ts` answers each one first in the callback router, before any tap that reaches the agent; root-only verbs run `sudo -n 5dive` per tap and a seat without the line is told so instead of spinning.
- The /task card now carries the gate's answer buttons (tier<2), «🔐 Answer this gate» (the CLI re-sends the sealed alert) and «⏰ Wake now» on a parked row, as on Claude.
- A typed «DIVE-N <answer>» in the owner's DM answers that gate with the message as evidence (DIVE-2818); ordinary chat that names a ticket still goes to the agent. The CLI shows Codex the reply line in the same change (5dive `codex-gate-reply-to-clear`).
- `access_request` MCP tool plus the «pick a person» reply, and `access` / `configure` skills written for `~/.codex/channels/telegram`. In dispatcher mode the model has no MCP tools, so `access_request` is for the MCP-server mode only.
- owner-ask.ts, knocktap.ts, browser-connect.ts, gatereply.ts, council.ts and taskcard.ts are byte copies of the Claude plugin's (a test pins it); accessreq.ts differs by one type import. Harness: `test/dive9627-codex-owner-taps.test.ts`, 24 arms; parity golden adds `access_request` to codex's extra tools.

### Added — mod 0.6.6: the tool-call guard runs on Codex seats too (DIVE-9646)

- New `hooks/codex-guard.ts`, a Codex PreToolUse command hook over the same `guard.ts` and `policy/guard.json`. It reads Codex shell calls as Bash, `apply_patch` as one Write per file (the content is the lines the patch adds), and code-mode `exec` scripts as the commands and patches they name. A deny is exit 2 with the policy's reason. Settings come from the hook's environment. It fails open, and load failures go to `~/.5dive/mod-guard-codex.log`.
- The manifest declares it as `fivedive.codex_hooks`, so on a box that seats mod (box.json `mod_seat: on`) 5dive-agent-start writes it into each Codex seat's config.toml from the store's marketplace clone.
- Telemetry is not ported: nothing reads the sink, and Codex seats already report busy/idle through the dispatcher's health.json. See docs/mod-guard.md.
- Harness: `test/dive9646-codex-mod-guard.test.ts`.

### Added — telegram-codex 0.5.58: /stop interrupts the turn, /model and /account pickers, usage-limit hold and resume (DIVE-9629)

- /stop on a dispatcher seat posts a new `interrupt` control: the dispatcher calls app-server `turn/interrupt` on the running turn, and the turn's own completion says "✋ Stopped" (no error notice, never re-run). Before, /stop sent tmux C-c to the pane, which on a dispatcher seat is the bridge. Queued messages stay queued. A pane seat keeps C-c.
- /model on a dispatcher seat: one button per model from the account's `model/list` (read once at start into health.json `models`, never fatal). A tap, or `/model <id>`, posts `pick-model`: written to config.toml via `config/value/write` (so a restart keeps it), applied from the next turn, no restart, and it clears any Auto model override and the model's plan-refusal mark.
- /account: one button per account holding a sign-in for this agent's AI; a tap runs `5dive agent set-account <me> <name>` (the CLI repoints and restarts). A refusal is said plainly.
- Usage limit (`codexErrorInfo: usageLimitExceeded`, or the text): the dispatcher reads `account/rateLimits/read`, holds the chat message (`limitHold` in state and health.json, at most 5), tells the owner when the plan resets, and runs it a minute after. A chat message sent meanwhile joins the hold without a refused turn. /stop drops the hold. The hold survives a restart. No reset time reported: one plain notice, nothing held. A teammate turn is never held.
- The limit notice gets «Switch to <account>» when another account of this AI has a fresh reading under 90% on both windows (the Claude seat's DIVE-9477 rule, `limit-hold.ts`). The tap leaves a marker the NEXT dispatcher start takes, so the held message runs at once on the new account.
- New /heartbeat and /digest, ported from the Claude seat.
- Harness: `test/dive9629-codex-telegram-controls.test.ts`. `dive8462` now uses a context overflow as its "any other failure" (a usage limit is held now); `codex-phone-controls` lists the two new verbs.

### Added — telegram-codex 0.5.56: `set-model`, a session model override for Auto model on Codex (DIVE-9622)

- A new dispatcher control, `set-model` (`{control:"set-model", model:"<id>"}` in the inbox), runs at once like `set-effort`. Every later `turn/start` passes that model; config.toml is never written, so the seat's own model stays the owner's pick. `model: "default"` (or the seat's own model) drops the override, and so does a restart.
- 5dive's heartbeat sends it on a Codex seat with Auto model on: a simple task runs on a lighter model, a hard one on the seat's model. It reads `controls` in health.json first, so an older bridge is never sent it.
- A plan that refuses the override model drops the override and re-runs the same message on the seat's model, with no `model/list` read and no config write (the DIVE-8462 fallback still handles a refused seat model).
- health.json gets `modelOverride`. Harness: `test/dive9622-codex-set-model.test.ts`.

### Fixed — telegram 0.5.149: a paired seat no longer goes deaf inside one long foreground wait loop (DIVE-9613)
- lodar 2026-11-30: «agent marketing is stuck». marketing ran one foreground `for i in $(seq 1 38); do …; sleep 15; done` waiting for a grade; three of lodar's messages sat undelivered for 6+ min, because inbound reaches the model only between tool calls and no hook runs during one. Claude Code refuses a bare `sleep N`, not a loop.
- New PreToolUse hook `hooks/wait-loop-guard.ts` (matcher `Bash`): on a seat whose access.json pairs it to someone, a FOREGROUND call that is a wait longer than 60 s is refused with «a foreground wait makes you deaf to your owner; run it with run_in_background, or end your turn». A wait is a sleep inside a loop (iterations × sleep, unbounded for while/until), a bare sleep, or `gh run watch` / `gh pr checks --watch`; a leading `timeout N` or the Bash tool timeout bounds it. `run_in_background: true`, an unpaired seat, a short wait and a long command that is not a wait (a test run, a build) all pass; any hook error allows the call. Detection in `hooks/lib/wait-loop.ts`.
- Chosen over interrupting the pane on inbound: an Esc kills legitimate long builds and test runs, while the refusal costs a waiting call nothing but a re-issue in the background.
- Harness: `test/dive9613-wait-loop-guard.test.ts`, 12 arms (the exact marketing command refused; same with run_in_background, a ≤60 s loop, an unpaired seat and a 90 s test run all pass; the wiring; the classifier's bounds). `test/dive5121-lite-profile.test.ts` re-pins the hooks.json sha.

### Fixed — browser 1.100.1: sign-in groups show again in the app; `group ls` answers the CLI's forwarded --json (DIVE-9530)
- Mirror of 5dive-ai/5dive-browser `dive-9530-group-ls-json-mode` (901c7fa), which also brings 1.99.0 (#191, DIVE-9506:
  the finish check before a turn that drove a page stops) and 1.100.0 (#192, DIVE-9513: a second job on a busy site
  waits its turn). The 5dive CLI passes a global `--json` to a plugin as `FIVEDIVE_JSON_MODE=1`; `group ls` and ten
  other verbs only read the literal flag, so `5dive browser group ls --json` printed text and the groups control never
  showed. They read both now.
- parity runs three more upstream harnesses on this copy (`browser_finish_check_unit.sh`, `browser_lease_wait_unit.sh`,
  `browser_groups_unit.sh`) and pins `FIVEDIVE_BROWSER_LEASE_WAIT=no` for the older ones, as upstream's CI does.

### Fixed — browser 1.98.1: opening a menu card is not a payment, and a typed yes approves nothing (DIVE-9502)
- Mirror of 5dive-ai/5dive-browser#190 (85c8e72), which also brings 1.98.0 (#189, DIVE-9500: a failed page fetch
  points the agent at `5dive browser read`, the new `hooks/`). A click is classified by the control's name plus its
  visible first line, so a menu card whose description mentions payments no longer stops as a pay; "Buy now" still
  does, also under an unrelated aria-label. A stop that reached no chat says the owner approves by pressing Approve on
  the card, and a typed yes approves nothing.
- parity runs two more upstream harnesses on this copy: `browser_pay_checkout_unit.sh`, `browser_fetch_nudge_unit.sh`.

### Added — telegram 0.5.148, dashboard 0.5.46: «Switch to <account>» on the usage-limit notice, in Telegram and the 5dive app chat, when a second account has room (DIVE-9477)

- lodar 2026-11-28: at the limit, one button to move the agent onto the box's other account, and nothing switches without the tap. When an owner's agent hits its usage limit in a Telegram chat and another account holding a Claude sign-in reads under 90% on both windows (a reading from the last 6 h, no failed poll), the notice carries one button, «Switch to <account>». No such account, a read that does not answer inside the hook's budget (≤ 4 s, never past 7.5 s into the hook), a partner box, the demo key or an autonomous turn: no button, and the notice is exactly what it was.
- The tap (`lsw:<account>`) is the `/account` switch (`applyAccount` → `5dive agent set-account`), once, after arming the same one-shot `resume-next` the rotation path arms, so the agent comes back in this conversation on the new account and answers the message that hit the limit. A refused or failed switch removes that marker. Rotation, its defaults and its settings are untouched.
- `hooks/lib/limit-switch.ts` holds the pick, the button's words, the callback and the resume arm. The dashboard runs a byte-identical copy (`SHARED.txt`), so both channels pick the same account by the same rules.
- **The app chat (dashboard 0.5.46):** the dashboard's StopFailure hook sends the same notice words with two buttons, «Switch to <account>» and «Wait for reset». App buttons are a question of 2 to 10 options, enforced by the app, the relay's `ask` op and `question.ts`, so the one action is paired with a do-nothing choice (the notice's own promise) instead of changing three repos' floor. An older relay without `ask` gets the existing numbered-text fallback, and "1"/"2" are answered the same. The offer is recorded under `limit-switch/` until the limit lifts (6 h at most). The server answers a tap before the session sees it: «Switch» runs `5dive agent set-account` once (root first, then the seat's own call for a standard seat; a failed call that in fact landed counts as done and is not repeated), after arming the same `resume-next`, which is removed if nothing moved. «Wait» answers one line. No second account with room, a partner box, or a read past the budget: the notice is byte-for-byte what it was.
- Harness (app): `test/dive9477-app-limit-switch.test.ts`, 17 arms: the real dashboard hook with a fake `5dive` (one account, or the other at its limit: today's notice, no buttons, no offer; a second account with room: same words plus the two buttons, in English and ru, passing the server's question parser), the agent-name read, the tap (switch once, wait, "1"/"2", other text passes through, other chat, expiry), the switch runner (root, standard seat, landed-despite-error, refused, bad name) and the server wiring.
- Harness: `test/dive9477-limit-switch.test.ts`, 14 arms: the button only with a second same-AI account with room (no second account, other AI, at limit on 5h or 7d, no/failed/stale reading, unknown current account, typeless list: all none), the callback round trip and its refusals, the budget (a slow read is no button, on time), the resume marker in the shape `5dive-agent-start` validates and its removal, and the wiring (the hook's only new markup; the tap's set-account path).

### Added — voice 1.11.8: agents learn the app's Faster voice switch (DIVE-9468)

- **`5dive-setup-voice`:** the Voice section in the box's CLAUDE.md is now v8, with one line: the 5dive app has a «Faster voice» switch (chat ⋮ menu and Settings › Voice), on by default except in encrypted chats; the phone hears, so it is faster, but the audio goes to Google or Apple. An owner who finds app voice slow is pointed to it; one who wants their voice private is told to switch it off. v7 joins the replaced markers, bounded by its closing marker. Mirrors 5dive-voice 1.11.8 byte for byte.

Harness: 5dive-voice `tests/whisper-model.test.sh` (48 arms; 8 of the 10 new v7-to-v8 arms red on 1.11.7, the other two guard the lines below the old section).

### Fixed — telegram 0.5.147, dashboard 0.5.45: a numeric dated reset (`reset at 12-12 16:00:00 UTC`) is that date, and a monthly one is waited out (DIVE-9420)

- A Qwen monthly quota prints `Your token-plan 1-month quota has been exhausted. The quota will reset at 12-12 16:00:00 UTC.` No arm in `hooks/lib/time.ts` knew a numeric date, so the clock path read `16:00` as today: the seat was scheduled to resume, and the sender told, 15 days early (teal-fox 2026-11-27, sig e4defe98903d). The bare sentence was worse: the loose `Date.parse` read it as 2001-12-12.
- `time.ts`: a numeric `MM-DD HH:MM[:SS]` arm after `reset(s) (at )`, read month-day; when both numbers could be a month and differ, the one reading inside the bound wins, and both or neither is null. A line naming a monthly quota (`1-month`, `monthly`), or a numeric date on a line that names no shorter window, may reset up to 32 days out (`takesMonthlyBound`); every other dated line keeps 8 days, so a stale weekly banner stays unknown. `Date.parse` now runs only on ISO-shaped text.
- `resume-retry.ts` `planWait`: a monthly reset (the hook passes `monthly` as the helper's 8th argument, from `resolveResetEpoch`) waits up to 32 days, and outside that goes to the blind park-hold, never to `untrusted`, which typed `continue` every few minutes into the wall. Non-monthly windows are unchanged.
- The shared files are synced to the dashboard copy (`bun generator/sync-dashboard-hooks.ts`); the dashboard hook passes the same flag.
- Harness: `test/dive9420-monthly-numeric-dated-reset.test.ts`, 20 arms, run against both copies: 17 are red on the 0.5.146 tree; the arm keeping the old forms (`resets 4pm`, `resets at 21:00 UTC`, `resets Nov 9, 5am (Europe/Nicosia)`, epoch and ISO passthrough) is green on both.

### Added — phone 0.3.0: routines, shown once and repeated with no AI (DIVE-9347)

- `plugins/phone` synced from 5dive-ai/5dive-phone 0.3.0 (`bash tests/phone_mirror.sh sync`). `act --record=<name>` keeps a run's steps by control name, never sign-in text; the save asks the owner (the browser's ask, grant bound to the steps); `replay <name>` runs it with no model and stops on a wrong screen (exit 65), naming the step. Details: 5dive-phone's CHANGES.md. Merge 5dive-phone first.

### Fixed — mod 0.6.5: the guard lets 5dive-bot open a list PR on someone else's repo (DIVE-9350)

- lodar gave a standing yes on 2026-11-26: a PR that adds a 5dive entry to a free list, opened as 5dive-bot, needs no per-thread approval. `external-reply` could not tell `5dive gh --as=bot` from the seat's own `gh` login, so it refused marketing's awesome-pi PR on two seats. Its one check is now two: `gh-comment-foreign-repo` (pr/issue comment, pr review, issue create; still refused from any login, the bot included) and `gh-pr-create-foreign-repo-not-bot` (a `pr create` refused unless it runs as `5dive gh --as=bot`, the wrapper's explicit bot form; `5dive gh` with no `--as`, `--as=caller` and a later `--as=` that overrides it stay refused).
- Harness: `test/mod-guard.test.ts` +5 arms. Two arms are red on the 0.6.4 policy file: the bot-PR pass-through, and the one naming the new check. The other refusal arms (plain `gh pr create`, `5dive gh --as=caller`, bot comments/reviews/issues, a bot PR chained with a plain one) and the own-repo arm are green on both.

### Added — hosted 0.5.0: a premium team's update moves in from the core (DIVE-9330)

- `bin/premium-team` (`5dive premium-team update <team> [--allow-downgrade]`; core's `5dive team update` forwards here, official plugin only) is the CLI's `_team_premium_update_online` (step 6e of DIVE-9262): it asks 5dive's API as the box for the newest signed file of a premium team and hands it to core's `5dive team import`, which checks and applies it. The verify side stays in core, so an offline box still imports the file by hand.
- `tools/premium-team-build.sh` is the CLI's `packaging/premium-team/build.sh`, the reference producer of premium team files (5dive's API makes the real ones with a port of it). The CLI's tests now use a small test producer of their own.
- Core installs this plugin on every server 5dive built, and now also on any server with a box token that holds a premium team.
- Either repo can ship first: an older CLI keeps its own `team update` and never runs this verb (named `premium-team`, which no core ever held, so an older core accepts the plugin); a newer CLI without this version answers `team update` with one line naming the plugin and the offline import until the nightly `plugin auto-upgrade`. Merge this first: a CLI upgrade then upgrades the plugin in the same run.
- Harness: `tests/hosted_premium_team_unit.sh` (the CLI's O arms of `team update`, the producer's B1/B2 arms, and wiring). Runs in `parity.yml`.

### Added — hosted 0.4.0: the pre-sale handover to the first hire moves in from the core (DIVE-9329)

- `bin/handover` (`5dive handover _tick|status`) is the handover half of the 5dive CLI's `src/cmd_helper.sh` (step 6b of DIVE-9262): what the owner told 5dive before buying goes to their first hire once, as a marked block in its instructions file and one notice. It reads 5dive's API as the box, so it leaves the public core.
- Core's heartbeat runs `handover _tick` only on a box with the demo AI account, no `handed-over`/`welcomed` record and this official plugin claiming the verb; a finished box pays one stat and no fork. The state dir is core's, so a box that handed over before the move never does again.
- The old helper seat's one welcome (seats built by CLI 0.138.0-0.140.x) is retired, not moved: it needed core's chat encryption and dashboard relay. A built seat with no welcome now gets the handover in its first hire like every other box.
- Either repo can ship first: an older CLI never runs this verb (it keeps its own tick), and a newer CLI without this version waits, nothing recorded, until the nightly `plugin auto-upgrade`.
- Harness: `tests/hosted_handover_unit.sh` (the CLI's handover arms, plus the old-seat cases, the instructions paths, status and wiring). Runs in `parity.yml`.

### Added — hosted 0.3.0: the owner's first job at hire moves in from the core (DIVE-9328)

- `bin/first-job` is the 5dive CLI's `src/cmd_agent_first_job.sh` at 5dive-ai/5dive 2edbe6f9 with one function replaced (step 6c of DIVE-9262). It only works against 5dive's API as the box, so it leaves the public core.
- The done task (DIVE-5946) is filed through the CLI's new root-only `5dive task record-done` (fields as JSON on stdin) instead of an INSERT into core's tasks table: a plugin never writes core's schema.
- Core keeps `agent first-job` and `agent _first_job_run` and forwards both here (official plugin only), so the API's call and every first-job unit already running are unchanged. Merge this before the CLI change ships: a CLI without the built-in and a box without this version refuse a new first job (the API retries) until the nightly `plugin auto-upgrade`.
- Harness: `tests/hosted_first_job_unit.sh`, moved from the CLI's `tests/agent_first_job_unit.sh` (V, S, I, R, J arms unchanged; T arms now grade the `task record-done` call; W arms grade the manifest, the entry and the carried body). Runs in `parity.yml`.

### Added — hosted 0.2.0: the native-push helper moves in from the core (DIVE-9327)

- `lib/push-notify.sh` is the 5dive CLI's `hooks/push-notify.sh` at 5dive-ai/5dive 3a1c941c, carried verbatim: the best-effort phone push an agent's failure hook sends, as the box, to 5dive's API. It is a no-op on a self-hosted box, so it leaves the public core (step 6d of DIVE-9262).
- It is not a verb. The CLI's install and upgrade copy it, root-owned, to `/usr/local/lib/5dive/push-notify.sh`, the exact path every seat's sudoers grant and `stop-failure-telegram.sh` already name, so no grant is rewritten. An older CLI ignores the file and keeps shipping its own copy; a newer CLI with an older plugin keeps the copy already on the box. Either can ship first.
- Harness: `tests/hosted_push_notify_unit.sh` (P1-P3 moved unchanged from the CLI's `tests/secrets_posture_unit.sh` T7; P4-P5 pin the request; W1 the verbatim sha; NC1 a copy without the `sudo -l` probe turns P2 red). Runs in `parity.yml`.

### Added — hosted 0.1.0: `5dive partner hire` moves in from the core (DIVE-9324)

- New plugin `hosted`: commands that only work on a server 5dive built, because they talk to 5dive's servers as that server. First one: `5dive partner hire <pack> [--as=<name>]`, core's `src/cmd_partner.sh` at 5dive-ai/5dive 3a1c941c carried verbatim in `bin/partner`, with a prelude for the core helpers it used (same messages, JSON envelopes and exit codes). The seats' sudoers grant and every caller are unchanged.
- The CLI's install and upgrade add it on every 5dive-built box in the same run that removes the built-in; merge this before the CLI change ships.
- Harness: `tests/hosted_partner_unit.sh`, moved from the CLI's `tests/partner_hire_unit.sh` (H and NC arms unchanged; W arms now grade the manifest, the executable, the carried body's sha and the marketplace entry). Runs in `parity.yml`.

### Fixed — browser 1.97.7: a second site served on a running group browser is shown its own tab (DIVE-9318)
- Mirror of 5dive-ai/5dive-browser#187. `serve` for a site whose group browser is already up for another site now
  brings that site's tab forward instead of only saying "already serving", never while the browser is in use. A sign-in
  window open on another site of the group is reopened on this site by `serve` and `viewer`; an agent's automatic start
  never closes it.

### Changed — devteam 0.4.7: 5dive's seat names, GitHub orgs and paths live here now, not in the CLI (DIVE-9315)

- The 5dive CLI stopped carrying 5dive's own names (5dive-ai/5dive, DIVE-9315, step 5 of DIVE-9262): main and marketing never going cold, 5dive-ai and lodar as "our" GitHub orgs, lodar as a person who files tasks, and /home/claude/projects/5dive as where checkouts and community/wiki live. They are four box settings now (`5dive config wake-protected= own-orgs= principals= projects-root=`), empty by default.
- `core/box-defaults.json` supplies today's values for any of the four a box leaves unset, so 5dive's own boxes keep them with no config step. It is data: the CLI reads it with jq and never sources it, after the same ownership check as the modules. An older CLI ignores it; a newer CLI without it reads the settings as empty.
- Harness: `tests/devteam_core_unit.sh` T16-T18; `tests/devteam/escalation_resume_unit.sh` names the orgs through the setting.

### Fixed — telegram-codex 0.5.55: a turn cut off by a dropped stream is re-run, not dropped (DIVE-9316)

- Box report 1450: Codex seats stopped mid-task and needed a nudge. A turn that ended on "stream disconnected" was final and silent: the dispatcher cleared it and moved on, a heartbeat turn's error notice went nowhere, and the row sat in progress until the reaper took it 20+ minutes later.
- Now a failed turn whose error is transient (`codexErrorInfo` of a stream/connection/server failure, else the text: stream disconnected, 5xx, timeout) and that sent no final answer runs the same message again, ahead of the queue, with a "you were cut off, continue" preface. At most 2 re-runs (`MAX_DROP_RETRIES`); then the error goes out as before. Usage limits, context overflow and refusals are never re-run.
- `health.json` gets `lastTurnError` (`at`, `detail`, `source`, `messageId`, `transient`, `retrying`, `attempt`), cleared by the next completed turn. Optional field, no schema bump. A teammate turn's failure is also logged to stderr.
- Harness: `test/dive9316-codex-stream-drop-retry.test.ts` (6 arms; with the requeue removed 3 go red).

### Changed — devteam 0.4.6: seating the mod guard on new Claude agents lives here now (DIVE-9307)

- `lib/mod_seat.sh` left the 5dive CLI (5dive-ai/5dive, DIVE-9307, step 4 of DIVE-9262): it seats `mod@5dive-plugins` and its function-hooks flag on new Claude seats, and backs `doctor --category=mod`, on 5dive's own box only (`5dive config mod-seat=on`; off everywhere else). It moved here verbatim as `core/lib/mod_seat.sh`, an optional module like `task/filing_cap.sh`: the CLI's four callers ask `declare -F` first, so either side can ship first, and a box without this plugin reads `mod-seat = off`.
- Harness: `tests/devteam/mod_seat_unit.sh`, moved unchanged from the CLI's `tests/mod_seat_unit.sh`, plus T8 (the probe's half of the CLI's DIVE-7573 quiet-env arm); `tests/devteam_core_harnesses.sh` puts the file back into a core that no longer has it; `tests/devteam_core_unit.sh` T15.

### Changed — devteam 0.4.5: two heartbeat sweeps, three scripts and two docs move in from the core (DIVE-9281)

- The gate-shipped flag sweep is now `_gate_shipped_sweep` in `core/task/gate_evidence.sh`, and the forge merge poll is `_forge_merge_sweep` (with `_forge_merge_reading_path` and `_forge_merge_record_reading`) in `core/task/delivery.sh`. Their code is unchanged apart from those names. The core's `_hb_gate_shipped_sweep` and `_hb_forge_merge_sweep` only call them; a box without the plugin skips both as before. The new names do not clash with an older core, so 0.4.5 loads on today's CLI (which still runs its own copies) and on the next one.
- `scripts/grade-burn.sh`, `scripts/dispatch-bytes.sh` (now takes the 5dive checkout as its one argument), `scripts/publish-zero-human.sh`, `docs/zero-human.md` and `docs/delegated-push.md` moved here from 5dive-ai/5dive.
- Harness: `tests/devteam/heartbeat_forge_merge_poll_unit.sh` mutates whichever function holds the sweep body, so it grades the core from either side of the move; it calls `_forge_merge_record_reading`.

### Changed — devteam 0.4.4: 5dive's filing cap lives here now, not in the CLI (DIVE-9262)

- The title-word filing cap (harness, lint, rails, smoke…), its 1-in-4 refusal at `task add` and its grader skip refused customers' own tasks, so the 5dive CLI dropped them (5dive-ai/5dive, DIVE-9262). They moved here verbatim as `core/task/filing_cap.sh`, an optional module: a CLI that knows it reads it, an older CLI ignores it, so either side can ship first. It also supplies 15 as the default for the CLI's new `agent-task-cap` owner setting, so 5dive's own boxes keep today's per-agent cap.
- Harness: `tests/devteam/filing_ratio_cap_unit.sh` carries the cap's arms from the CLI's `task_verifier_rail_unit.sh` (T11/T12), unchanged; `tests/devteam_core_unit.sh` T13/T14.

### Added — dashboard 0.5.44: a chat-only agent's reply sends text only (DIVE-9253)

- The reply tool's `files` array copied any absolute path on the box into the chat outbox and served it, so an agent with no tools could still send its own sign-in file if someone in the chat talked it into it. For a chat-only agent (`5dive agent create --chat-only`: `DASHBOARD_CHAT_ONLY_AGENT=1` from the launcher, or a root-owned marker at `/etc/5dive/chat-only-agents/<agent>`; either one turns it on and neither turns it off) the tool offers only `chat_id` and `text`, every reply path drops `files` and `voice`, and the instructions no longer say to read or attach paths. Other agents are unchanged. The markers have their own directory because `/etc/5dive/chat-only` is already the chat-only box file.
- 0.5.43 is skipped: an earlier version of this change was merged and reverted under that number.
- Harness: `test/dive9253-dashboard-chat-only-agent.test.ts`, 8 arms. The process arms drive the real server: a reply naming the agent's credentials file sends the text and nothing else, with the env or the marker alone; with the lock off the same call copies the file out, so the arm can see a leak. Removing the strip turns both lock-on arms red.

### Changed — phone 0.2.0: type in any language; a restart needs one switch, not a port (DIVE-9242)

- `plugins/phone` synced to 5dive-phone 0.2.0. `type` now takes any text (Cyrillic, accents, emoji, line breaks): it is pasted through `lib/type.dex`, our own code built from `android/src`, copied to the phone's temp folder for that step and deleted after; no app is installed. After a restart the owner only switches Wireless debugging back on and the next command finds the new port (`lib/ports.py`). Details: 5dive-phone's CHANGES.md.

### Changed — phone 0.1.1: the phone plugin has its own repo (DIVE-9230)

- Phone now lives at 5dive-ai/5dive-phone and installs with `sudo 5dive plugin add 5dive-ai/5dive-phone`. `phone@5dive-plugins` keeps working: `plugins/phone` is a byte-for-byte mirror of 5dive-phone's `phone/` (0.1.1 changes only the manifest's `homepage` and version), checked by `tests/phone_mirror.sh check` in the parity workflow. 5dive-phone's own harness grades this tree (`tests/phone_mirror.sh run phone_unit.sh`), so the hand-kept `tests/phone_unit.sh` and its fixtures moved there.
- `tests/browser_mirror.sh` became `tests/plugin_mirror.sh <plugin>`, shared by browser and phone; `tests/browser_mirror.sh` and `tests/phone_mirror.sh` are two-line wrappers, with the same commands and environment as before (`BROWSER_UPSTREAM_DIR`, `PHONE_MIRROR_BRANCH`, …).

### Fixed — browser 1.97.4: no robot check seen, no take-over call to the owner (DIVE-9188)

- lodar 11-24, "false takeovers": `connect-request --challenge` sent the owner a take-over even when the box's own look saw no check on the page. It is now refused (rc 69): nothing is sent and no code is minted. The look also runs `lib/page-check.cjs ask`, so a Turnstile that is still waiting, a visible hCaptcha or reCAPTCHA, or check words on the page count as a check. A Turnstile that is already answered does not. `plugins/browser` is re-synced byte for byte from 5dive-ai/5dive-browser main c2be6ad (#185, `tests/browser_mirror.sh sync`).

### Fixed — devteam 0.4.3: `task done` no longer logs a refused sudo on every close (DIVE-9184)

- The merge gate's token lookup ran `sudo -n -u "$SUDO_USER" gh auth token` even when `SUDO_USER` named the account already running. sudo could only refuse it, so every close on a scoped seat wrote a "command not allowed" line to the auth log, which reads like an escalation attempt. That step is now skipped for the running account and the lookup goes straight to the seat's own gh login, which is what it ended up using anyway. Any other `SUDO_USER` is tried exactly as before.
- Harness: `tests/devteam/task_merge_gate_gh_resolve_unit.sh` T6 (no sudo call for the running account, red on the old code) and T7 (another account is still tried first).

### Fixed — devteam 0.4.2: an approved push to a private repo lands (DIVE-9177)

- `5dive push` refused every approved push to a private repo whose work tree had no cached `origin/main` ("author check COULD NOT RUN"). Root ran the author and PII scans before it minted the App token, so their fetch of `main` had no credential. Root now mints a read-only token for that one repo first, fetches with it (the token travels in git's environment, never in argv), runs the scans, and then mints the write token for the push. A fetch that still fails with the token refuses as before.
- A repo with no branches at all is now measured as `empty`: every commit is new, and the scans say so. The push lands, and `--open-pr` opens nothing because there is no base branch. It prints one line saying why instead of failing at GitHub.
- Harness: `tests/devteam/push_private_repo_unit.sh`, 19 arms. It drives root's push end to end against a stub GitHub that serves the repo only with a token. 12 arms are red on the old code, and a mutant that moves the scans back before the mint is red too.

### Added — desktop 0.1.0: `5dive desktop`, agents use apps on the owner's Windows PC (DIVE-9063)

- New plugin `desktop` (verb `5dive desktop`), the box half of desktop control slice 1. Agents run `snapshot` and `act --steps` (refs from the snapshot, `do` mapped onto agent-desktop in one table), `status` and `log`. The 5dive desktop app polls over the API's exec tunnel with `_poll`, answers with `_result` and reports Stop with `_stopped`, all root-only and refused to an agent seat's sudo. Jobs pass through a spool in `/var/lib/5dive/desktop`. A seat writes its request 0600 into a 1733 queue, and root hands the result back chowned 0600 to that seat, which deletes it on read. Snapshot content never reaches the action log, and typed text appears there only as its length. Steps that pay, post, send or delete go through the browser's approvals policy, read from the browser's own file. A stopped step exits 73 and nothing runs. Root checks the policy again when the PC claims a job. `sudo 5dive desktop off|on` is a server-side switch.
- Harness: `tests/desktop_spool_unit.sh` (no PC, no root) runs the spool end to end. It covers snapshot and act round trips, careful + send giving 73 with nothing queued, the root re-check at claim, Stop giving 75 for claimed and queued jobs, timeouts and cancels, an answer over 64 KB, a PC with no poll in 30 s giving 69 fast, and a log with no typed text and no screen content.

### Added — phone 0.1.0: your agent uses apps on a spare Android phone (DIVE-9064)

- New plugin `phone` (`5dive phone`). It drives an Android phone the owner sets aside, over adb on the phone's Tailscale address; the screen is read with uiautomator and taps and typing go through `input`, both part of Android, so nothing is installed on the phone and no third-party code runs on either side. Same shape as the browser: `snapshot` prints controls with refs (`[e3] button "Send"  ⚠ send`, or by name `button/Send`), `act --steps=[…]` opens apps and links, taps, types, scrolls and presses keys, `screenshot` saves a private PNG. `guide` and `connect` cover the one-time setup (Developer options, Wireless debugging pairing, then adb's fixed port 5555); after a phone restart every command exits 69 with the words to send the owner.
- Sending, posting, paying and deleting follow the owner's browser policy (the same file): a tap on such a control, or a step the agent labels with `kind`, stops with exit 73 BEFORE any step runs when the policy says ask (a money button — Send money, Send payment, Request money, Withdraw, Send $50 or Send 50 USD, and Geld senden, Überweisen, Enviar dinero, Transferir, Virement, Отправить деньги, Перевод — is paying, so the default asks for it), writes the ask in the browser's format and hands it to `5dive owner-ask`, so the owner's Approve button and `sudo 5dive browser approve <id>` answer it. The grant fits those exact steps on that phone, once, for 30 minutes. Every step is logged to the seat's `~/.5dive/phone/actions.jsonl` (0600).
- Harness: `tests/phone_unit.sh`, 60 arms against a fake adb (now in the parity workflow). Live arm on the redroid rig (Android 13): Contacts opened, text typed and read back from the snapshot; a Send under careful stopped with nothing typed, the approved re-run sent, the spent grant was refused.

### Fixed — browser 1.97.5: an inbox row's ref says which message it is (DIVE-9179)

- Box report 1397 (a webmail inbox): an inbox row is one link too long to be a ref's name, so a 50-message inbox printed fifty `ref=link/#n` with nothing to tell them apart. A ref with no name now carries the row's visible text (`shows: "…"` in snapshot and tree, `text` in tree.json, cut at 160 characters, never mid-emoji). Refs themselves are unchanged, so saved steps still match. `plugins/browser` is re-synced byte for byte from 5dive-ai/5dive-browser branch `dive-9179-inbox-row-text`. That branch has browser main merged in, so this sync also carries 1.97.4 (DIVE-9188, mirrored on its own in #367).

### Fixed — browser 1.97.3: a captcha ask with no page is refused, not sent to the site's sign-in page (DIVE-9152)

- Box report 1393: `connect-request google.com --challenge` with no `--url` used Google's login-probe page (the sign-in page), where the robot check never appears, so the owner was sent a take-over with nothing to clear. `--challenge` without `--url` is now refused before anything is minted or sent; the skill docs show `--url=<the page>`. Also carries upstream 1.97.2's DIVE-9102 doc lines (input mode has no eval or click_at). `plugins/browser` is re-synced byte for byte from 5dive-ai/5dive-browser branch `dive-9152-challenge-needs-url` (`tests/browser_mirror.sh sync`).

### Fixed — browser 1.97.2: a webmail inbox is in page.md, not deleted as a dropdown (DIVE-9058)

- Box report 1348: a signed-in webmail read had folders and file names but no senders or subjects, because the page reader drops every form and selectable list as clutter. A list or form holding a real share of the page's text is now kept; small forms and dropdowns are still dropped. A read that still comes back near empty on a page with text gets that text under `## Visible text` and `thin_extract: true`. `plugins/browser` is re-synced byte for byte from 5dive-ai/5dive-browser branch `dive-browser-webmail-extract` (5dive-browser#180).

### Fixed — browser 1.97.1: the first mint on a cold box no longer dies with net::ERR_ABORTED (DIVE-9042)

- The act that starts a served browser lost its page load to that browser's own start load. It now waits for the tab to reach the site, loads the page once more if both loads were dropped, and counts a tab already on the URL as loaded. `plugins/browser` is re-synced byte for byte from 5dive-ai/5dive-browser branch `fix/dive-9042-mint-cold-shelf` (`tests/browser_mirror.sh sync`).

### Added — browser 1.97.0: a site task becomes a tool every agent on the box can call, with no model (DIVE-9033)

- `5dive browser mint <url-with-{{input}}> <tool> --task=… --inputs=… --outputs=… --example=…` keeps a task an agent did once as a tool with named, typed inputs and typed outputs; mint runs the example and saves it only if every output matched. `replay <site> <tool> --input='{…}'` runs it with no snapshot and no model, and `tools` lists the box's tools for every seat. `plugins/browser` is re-synced byte for byte from 5dive-ai/5dive-browser branch `feat/dive-9033-mint` (`tests/browser_mirror.sh sync`), which also carries upstream 1.96.0 (DIVE-9011).

### Fixed — browser 1.95.3: an agent can ask its owner to clear a captcha on a site two saved logins cover (DIVE-9003)

- Box report 1323: with example.com and studio.example.com both saved, the captcha ask on studio.example.com died "2 connected accounts … name it" although the site was named. The look before the ask now runs in the named site's profile when the agent has that login. `plugins/browser` is re-synced byte for byte from 5dive-ai/5dive-browser (`tests/browser_mirror.sh sync`), which also carries upstream 1.92.0–1.95.2 to the registry copy (it sat at 1.91.0).

### Fixed — telegram 0.5.146, codex 0.5.54, grok/agy 0.5.40, opencode 0.5.16, pi 0.1.16: a 409 from a second poller on the bot token is logged as a deaf window, not counted as a poll (DIVE-8896)

- Report 1250 (an agy seat missed five owner messages in a row while its bridge "ran"). The likely cause is a second `getUpdates` consumer on the same token: Telegram ends the bridge's poll with 409 and hands the messages to the other consumer. `pollguard.ts` sees Telegram's raw answer before grammY throws, and it counted that `ok:false` answer as a completed poll. So `bot.lastpoll` stayed fresh and the liveness check read "polling" for the whole deaf window. Now any `ok:false` getUpdates leaves `bot.lastpoll` alone and is logged as a failure. A 409 says in plain words that another process is polling the token and the owner's messages go to it, and names the other local pollers it can see (bridges, the team-bot listener, `telegram-discover`) or says the token is in use elsewhere. It writes `bot.conflict` (`since`, `last`, `count`, `local_rivals`) beside `bot.lastpoll`. The first good poll removes the file, including one left by a process that died mid-conflict, and logs how long the bridge was deaf. Rate-limited like other poll failures. Byte-identical in all six bridges. The guard reads and logs only: it never signals another process, and it redacts bot tokens from the command lines it logs. Stopping a non-sibling poller is left open until the box log names which consumer it was.
- Harness: `test/dive7825-poll-guard.test.ts` +5 arms (409 holds lastpoll and writes and clears bot.conflict; 409 with no local rival; a 502 answer; a stale bot.conflict; the /proc rival scan). 3 of them are red with the `ok:false` check removed. New `test/dive8896-second-consumer-409.test.ts` (live): a real telegram-agy server.ts and a rival poller outside its session, against a stand-in Bot API with Telegram's one-poll-per-token rule. While the rival polls, the bridge logs the 409 and writes bot.conflict. When the rival stops, the bridge clears it, and the agent gets the message that arrived during the conflict. Red on the old pollguard.

### Fixed — telegram 0.5.145: in a group, only an owner's reply answers a gate (DIVE-8803)

- A gate alert can sit in a group: a bot with no owner DM, or a group bound to a topic. Its buttons already took a tap only from someone in allowFrom, but a typed reply to a manual gate («🙋 [DIVE-N] needs you») was taken from anyone in the group and cleared the gate with their words. `gateAlertIdent` now takes whether the sender is an owner (`isOwner`), and a reply from anyone else goes to the agent as ordinary chat. DMs are unchanged. The CLI half of the same row stops sending a gate to a group at all when the owner has a DM.
- Harness: `test/gatereply.test.ts` +2 arms (a non-owner's reply to the alert is not an answer, an owner's is; server.ts passes `isOwner` for the sender).

### Fixed — mod 0.6.4: on poke-two the guard refuses starting Chrome and a full install of a Next app (DIVE-8804)

- poke-two ran out of RAM on 2026-11-19 (swap full, load 217, every seat stalled) from ~40 orphaned headless Chromes left by local runs of 5dive-browser harnesses, plus a whole-frontend `npm ci` whose node reached 3.3 GB. Two new policies, poke-two only, same escape as `heavy-local` (`FIVEDIVE_MOD_GUARD_ALLOW_HEAVY_LOCAL`), and anything over `ssh` runs: `heavy-local-chrome` refuses starting Chrome/Chromium/headless_shell directly and running a `tests/browser_*.sh` harness (alone or in a loop), and says to push and let browser-tests.yml run it or use `ci-browser`; `heavy-local-install` refuses `npm ci`, bare `npm install`/`npm i`, `bun install`, `pnpm install` or `yarn install` on a line that names a Next app, and says to read CI at the graded head.
- Harness: `test/mod-guard.test.ts` +11 arms; the 7 refusal arms are red on the 0.6.3 policy file, the pass-through arms (`ci-browser shot`, `node --test <file>`, `ssh 5dive-ci …`, `--version`, `killall chrome`, reading a harness, one-package installs, another repo's `npm ci`) green on both.

### Fixed — telegram 0.5.144: a partner client whose weekly AI allowance runs out hears that, not "sign in again" (DIVE-8800)

- OpenRouter refuses a capped key with 403 "Key limit exceeded (weekly limit)", and Claude Code files it under `authentication_failed`, so DIVE-7835's sign-in matcher told a partner client whose $3 weekly key was used up «Войдите снова в личном кабинете» on every agent: she has no sign-in. "Key limit exceeded" in the text now outranks the error code (`hooks/lib/signin.ts`: `NOT_SIGNIN_RE`, and `isSigninPayload` checks every field before the code). Both hooks pick by who is asking: a partner client hears her existing allowance line (`liteLimitText`, with the reset day and the account button), an agent on a my.5dive box's free key the once-per-key demo notice (the same O_EXCL stamp), and an owner on their own capped key `KEY_LIMIT_NOTICE` (en/ru: raise the key's limit or add credit), never /login. The Stop hook gained that branch (`endedOnKeyLimit`); StopFailure has its own `keylimit` dedup kind. A revoked or expired sign-in is unchanged. The dashboard plugin reads no sign-in refusal, so it had no such misread.
- Harness: `test/dive8800-key-limit-not-signin.test.ts` (12 arms: the matcher, the payload, the transcript; the real Stop hook for a client (en, ru), an owner, a demo key once across two turns, a revoked control; the real StopFailure hook for a client, one notice across three failures, an owner, an expired control).

### Added — dashboard 0.5.42: lodar's test version, part two: first sentence first, and the reply tool always loaded (DIVE-8649)

- Two more words for the same one-box labs file (`/var/lib/5dive/voice/labs`, absent on every box). `split`: a voice reply of two or more sentences is spoken as two notes, the first sentence first, posted in order and tagged `voice_part: { turn, n, of }` in the message metadata, so the first words play while the rest is still being made (implies `fast`; a one-sentence reply stays one untagged note; an encrypted chat is spoken whole, as its metadata keeps no tag). Needs the app's player queue (frontend, same row); an older app plays part one only. `loaded`: the reply tool is listed with `_meta["anthropic/alwaysLoad"]: true`, so a new session's first answer does not pay Claude Code's tool search for it (from the next session on). The timing line gains `parts`, `first_ms` and `first_box_ms` for a split reply.
- Harness: `test/dive8649-dashboard-voice-fast.test.ts` +6 arms (14): the split rule (English, ru, short first pieces, decimals, a too-long first sentence), the split timing line, and through a stand-in API that keeps metadata: `split` (text, then part 1, then part 2, one turn, no file left), `split` with one sentence (one untagged note), no file (one untagged note, no `_meta`), `loaded` (`_meta` set).

### Added — dashboard 0.5.41: a test version of faster voice answers, on one box only (DIVE-8649)

- A box with `/var/lib/5dive/voice/labs` gets it; no box has that file, so every other box runs exactly as before. The file holds words: `timing` logs one line per voice reply to `voice-timing.log` beside `lifecycle.log` (stage durations and the chat id only, never the text or audio); `fast` also starts `5dive-speak` when the agent calls reply, instead of after the text is posted. A text that fails to post throws its early speech away, unposted. The file is read on every voice reply (no restart), and no installer or nightly writes that directory.
- Harness: `test/dive8649-dashboard-voice-fast.test.ts` (8 arms: the switch's parse, the clock, the line holds no text, the bounded log; the real adapter with no file (order and no log unchanged), `fast` (speech starts before the text post ends), `fast` with a refused text (no voice note, no file left), `timing` from a real voice note's hand-over).

### Fixed — dashboard 0.5.40: when the AI server does not have the agent's model, the office chat says so instead of "Working…" forever (DIVE-8610)

- An office box moved its AI server to another model and the agents kept asking for the old one (the CLI half of DIVE-8610 moves them now). The server answered 404, Claude Code showed "There's an issue with the selected model", and the person in the web chat got no line at all. `classifyFailure` (telegram's `hooks/lib/failure.ts`, synced to the dashboard copy) has a refused-model kind: Claude Code's own sentence, an Anthropic-shape `not_found_error`, `API Error: 404`, and a server's "model … not found / does not exist"; on the pane only Claude Code's status line counts. The dashboard StopFailure hook posts one plain line (`MODEL_NOTICE`, en/ru, no model name or code) in the chat the person wrote in, and starts no resume helper: retrying cannot fix it. Telegram's hook is unchanged (the owner DM still carries the technical line).
- Harness: `test/dive8610-model-refused.test.ts` (10 arms: each live text, the pane line, 3 negative controls, the notice's wording, and the real dashboard hook with dedup, no helper, the turn-ended signal, ru, and a plain-stop control).

### Added — teams 0.6.0 + telegram-codex 0.5.53: Microsoft Teams on every enterprise setup (DIVE-8464)

- Teams now answers on Claude Code with the firm's own AI server: Claude Code turns channels off there, so the message is typed into the session (`plugins/teams/channelroute.ts`, a copy of the dashboard's DIVE-6000 router; an org policy is never typed around).
- Teams now answers on Codex seats: the dispatcher runs it as an adapter (`codex-adapter.ts` + `dispatch.ts`: inbox in, `outbox/teams/` out, through the reply tool's own send). `hooks/codex-role-guard.ts` holds a member's risky ask on Codex. `bin/teams` accepts Codex agents.
- telegram-codex: `CODEX_DISPATCHER_PLUGIN_ADAPTERS` starts any channel plugin as an adapter and accepts its name as an inbox source; unconfigured names stay refused.

### Fixed — browser 1.91.0: a signed-in page with a change-password form no longer reads as a sign-in; the agent's browser opens at 1280x800 (DIVE-8523)

- Registry copy synced byte-for-byte from 5dive-browser main @8888ccf (`tests/browser_mirror.sh sync`). Box report 1004: on a site with no adapter, a signed-in page carrying a change-password dialog or a hidden password decoy made act, read and snapshot stop with "sign in" (exit 75); a real login form is still caught. The automated browser window now opens at 1280x800 instead of Chrome's 800x600, so a point taken from a shot lands inside it. Detail in 5dive-browser's CHANGES.md.

### Fixed — telegram 0.5.143: an agent's group-join lines speak the adder's language on every box (DIVE-8513)

- On the default profile the three lines an agent posts when it is added to a group (the hello, the "I'll stay quiet until my owner approves this group" line, and the Group Privacy hint) were English only; lite already followed the adder's Telegram language. They now follow it in every language the 5dive app ships (en, ru, zh, tr, es, ar, pt, de, fr, ja, ko), keeping the emoji, the group id, the app's own menu names in that language and the @BotFather path. An unknown or missing language gets the English lines, unchanged. Lite is untouched.

### Fixed — browser 1.90.0: the sign-in window is the site, one tab, filling the phone (DIVE-8487)

- Registry copy synced byte-for-byte from 5dive-browser branch dive-8487-signin-window-2 @3fb28d9 (`tests/browser_mirror.sh sync`). A person's sign-in window opens the site as a Chrome app window: no tabs, no address bar, no toolbar (`FIVEDIVE_BROWSER_LOGIN_WINDOW=tab` gives back the old window). Connect in the automated browser reuses a blank tab and closes other blank tabs and second tabs of the site. A phone taller than the box's screen keeps its shape, so no black band under the window. Detail in 5dive-browser's CHANGES.md.

### Fixed — telegram 0.5.142: a photo that cannot be saved still reaches the agent (DIVE-8489)

- Box report 994 (partner client): owner photos reached the agent as a bare `(photo)`, with no file and no file id, so the photo was lost and nobody was told. Any failure to save a photo (Telegram unreachable, disk full, an unwritable inbox, a non-200 download) now delivers it as an attachment: `attachment_kind=photo`, `attachment_file_id` and a short `attachment_error` in meta, so the agent can retry with `download_attachment`. A non-200 download is no longer saved as a `.jpg`, and the reason never carries the bot token.

### Fixed — browser 1.89.0: a signed-out site whose Log in button is only an icon no longer reads connected (DIVE-8483)

- Registry copy synced byte-for-byte from 5dive-browser main @03d2794 (`tests/browser_mirror.sh sync`). The generic sign-in check counted header controls with no words and no label as a signed-in header, so chatplace.io's signed-out home page (its Log in is an icon) read connected on Done. Such a link is now read by its address: a log-in, sign-in or sign-up path reads signed out. Detail in 5dive-browser's CHANGES.md.

### Fixed — browser 1.88.0: an Instagram account not linked to Facebook no longer reads "sign in again" while signed in (DIVE-8477)

- Registry copy synced byte-for-byte from 5dive-browser main @0014691 (`tests/browser_mirror.sh sync`). 1.87.0 read Instagram's viewer record with account 0 as signed out, but that field is the Facebook account, and it is 0 for every Instagram account not linked to Facebook; the Instagram account sits in a second field of the same record. Signed out is now both fields at 0, or the login form; signed in is a real id in either. A partner's client, signed in, got "sign in again" on every Done. Detail in 5dive-browser's CHANGES.md.

### Fixed — telegram-codex 0.5.52: a Codex hire on a ChatGPT plan without Sol answers instead of failing every turn (DIVE-8462)

- Box report, 2026-11-14: a partner client's new Codex hire answered every message with "Codex could not complete this turn: The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account." New Codex seats start on Sol, and that client's plan does not offer it.
- On that refusal the dispatcher reads the account's own model list, switches the seat to the first model not yet refused (written to `config.toml`, so a restart keeps it), says so once in the chat, and runs the same message again. An already-pinned seat is fixed on its next message. Any other error is reported as before; a message is re-run at most 3 times.

### Fixed — browser 1.87.0: an Instagram sign-in no longer reads "sign in again" because the page has a password field (DIVE-8457)

- Registry copy synced byte-for-byte from 5dive-browser main @3468e9c (`tests/browser_mirror.sh sync`). Instagram's check read any page holding a password field as signed out, so a signed-in page that carried one read "session expired" and Done reopened the sign-in window right after a real sign-in. Signed out is now Instagram's viewer record with account 0 or its login form; signed in is the same record with a real account; a page showing neither reads "could not tell" and Done hands the site over. Box reports 942/974 (partner client). Detail in 5dive-browser's CHANGES.md.

### Fixed — browser 1.86.0: a Done that cannot confirm the sign-in no longer locks the agent out (DIVE-8450)

- Registry copy synced byte-for-byte from 5dive-browser main @c678b61 (`tests/browser_mirror.sh sync`). A Done whose login check cannot confirm a site (no adapter, an unknown reading) now hands the session to the agent and closes the owner's window, reading "connected, not confirmed"; only a positive signed-out reading reopens it. The agent's "still open in the owner's sign-in window" refusal now names the admin stop as a way out. Box reports 974/975: an owner pressed Done on ChatPlace again and again while the agent stayed locked out. Detail in 5dive-browser's CHANGES.md.

### Fixed — browser 1.85.0: an act of page scripts only saves nothing of the page (DIVE-8443)

- Registry copy synced byte-for-byte from 5dive-browser branch dive-8443-act-read-only @6bfbc46 (`tests/browser_mirror.sh sync`). An act whose steps are only `eval` (after a `goto` or `wait_for`) now prints each script's answer and nothing else: no page.md, page.html, tree.json or page.png, and no page text. Box report 970: an owner could not let his agent read only which Telegram chats are muted, because every act also saved the chat list's text. The use-browser skill gains notes for Telegram Web (own account, muted chats). Detail in 5dive-browser's CHANGES.md.

### Fixed — devteam 0.4.1: a graded PR no longer merges while its CI is still running or red (DIVE-8435)

- On 11-13, 4 of the 10 bot merges on the private api and frontend repos landed seconds after a seat's PASS, with the PR's test job still running (3) or already red (1). Main went red three times; one prod deploy failed. Only CI-graded rows waited for checks; a seat-graded row merged on the premise its grader had read CI. Private repos get no branch protection, so nothing else caught it.
- `_merge_do` now reads every check at the PR head (the rollup, not `mergeStateStatus`) for every row, companions included. Pending or red merges nothing and names the check. The row is not bounced: it keeps its grade, and the merge tick or the next `task merge` merges it once green. An already-merged PR is still recorded, not refused.
- The merge tick read only required checks, and on a repo with none (`gh` errors there) it skipped every row forever. It now reads all checks there: green merges, running waits, red goes back to the maker.

### Fixed — telegram-codex 0.5.51: a Codex lead woken by a teammate can hand its owner the result (DIVE-8414)

- Box reports 958/960: a Codex lead routed "write 3 headlines" to a teammate, got them back by `5dive agent send`, wrote its answer to the owner, and the owner got nothing until he wrote again. A teammate's message runs as an `agent` turn, its answers went only to the dispatcher's log, and the thread's instructions told the model every answer goes back to the chat.
- A teammate turn now starts with a `[5dive teammate]` line: the answer goes to that agent only, and a message with a separate `[[5dive-to-owner]]` line also goes to the owner's chat, files included, with a notification. The owner is the one paired in the Telegram access file, else the last private Telegram chat the dispatcher served (kept across restarts), else the last dashboard chat.
- Nothing is forwarded without the line, so teammate chatter never reaches the owner. The thread instructions no longer promise a route that does not exist. The grok, agy, pi and opencode forks have no dispatcher (they reply with the `reply` tool like Claude) and are unchanged.

### Fixed — telegram 0.5.141, dashboard 0.5.39: a seat on its weekly limit waits for the printed reset day instead of typing "continue" every few minutes (DIVE-8374)

- The weekly wall prints a date (`resets Nov 17, 8am`) and the hook resolved it to the right time, about 88h out. The resume helper trusted a reset only up to 30h ahead, so it skipped the wait and typed `continue` at 5, 10, 20 minutes, each answered by the same weekly-limit line. It now trusts a reset up to 8 days out (the same bound the parser puts on a dated reset), parks once, and resumes at the printed time. Further out is still a stale line and still goes to the retry path.
- A reset learned from the screen during retries keeps the 30h window: that wait counts against the 6h retry budget.
- The decision is `planWait()` in `hooks/lib/resume-retry.ts`; the dashboard runs the same shared copy.

### Fixed — browser 1.83.0: the viewer's Done on a sign-in no agent asked for checks the sign-in (DIVE-8354)

- Registry copy synced byte-for-byte from 5dive-browser main @e3808ba (`tests/browser_mirror.sh sync`). A viewer opened from the settings screen's Connect, with no agent ask behind it, used to answer Done with "This sign-in is already finished" while the site was still on its sign-in page. Done now checks the sign-in the way the settings screen's Done does: signed out reads "Not signed in yet." with an "Open it again" link; "already finished" shows only when an ask really ended. Detail in 5dive-browser's CHANGES.md.

### Fixed — telegram-codex 0.5.50: a file Telegram refuses no longer re-sends the answer forever, and the agent and owner are told (DIVE-8328)

- Box report 930: a Codex agent named two PNGs in its answer; the owner got the text twice and no images. Any failed file re-ingested the whole outbox file, so every retry sent the text again. Now the text goes once and the outbox file is removed as soon as it is out; each file is tried on its own (`outbox-send.ts`).
- A picture `sendPhoto` refuses (a tall screenshot fails with PHOTO_INVALID_DIMENSIONS) goes again as a document. A file that still fails costs one line in the chat: "couldn't send <name>: <reason>".
- An explicit `[[5dive-attachment:…]]` now obeys the same 50 MB cap as auto-attach (a 479 MB video went straight to Telegram): it is not uploaded and the footer says "too large to send".
- An answer over the word cap that carried files: its rewrite sends them, whether or not the rewrite repeats the attachment lines. `replycap.ts` is unchanged (no fork bump).
- The model learns the outcome: its next turn on that chat starts with `[5dive attachments] sent a.png · not sent: c.mp4 (479 MB, over Telegram's 50 MB)`.

### Fixed — mod 0.6.3: on poke-two the guard refuses a whole-project typecheck, `next build`/`next dev` and a full test suite (DIVE-8299)

- New policy `heavy-local`. Two seats ran `npx tsc --noEmit -p .` on the frontend at once and every seat on poke-two went silent for 7 minutes (2026-11-12). The refusal says "CI runs this — push and let it" and names the targeted forms, which still run: `node --test <file>`, `bun test <file>`, `npm test -- <file>`, `tsc --noEmit <file>`. Anything sent over `ssh` runs. Escape: the seat setting `FIVEDIVE_MOD_GUARD_ALLOW_HEAVY_LOCAL`.
- The engine gains `hosts` (a policy applies only on a host whose name matches; read once from `/etc/hostname`) and `unless_any` (context that cancels a check). `heavy-local` is scoped to `^poke-two$`, so it never fires on 5dive-ci or a customer box.

### Changed — browser 1.82.0: a harmless choice the job left open is picked and said, a blocked site gets a second source, and `read --grep` (DIVE-8281)

- Registry copy synced byte-for-byte from 5dive-browser `dev/dive-8281-defaults` @53a15fe (`tests/browser_mirror.sh sync`), which also carries 1.81.0 (DIVE-8331: a brokered seat whose owner's sign-in window is still open is told to ask for Done). The use-browser skill now sets a choice the job did not name and that harms no one (condition, size, delivery, sort order) to the neutral option and says so ("assumed: Good condition"); never for money, a person's details or anything sent. A site that blocks or lacks the fact gets one other public source, named, before "not possible". `read <url> --grep=<regex>` prints only the matching lines with their page.md line numbers. Detail in 5dive-browser's CHANGES.md.

### Fixed — browser 1.80.0: `act --help` lists its step ops, upload included (DIVE-8287)

- `plugins/browser` synced byte-for-byte from 5dive-browser `dive-8287-act-help-steps` (`tests/browser_mirror.sh sync`). `5dive browser act --help` prints one JSON example per step op with its fields, e.g. `{"op":"upload","selector":"ref=…","path":"/abs/file"}` (up to 16 MB), walked from `ACT_VOCAB`. Agents read the help, saw no step ops, and filed "act has no upload step" while upload existed.

### Added — browser 1.79.0: an act clicks by position on a normal page, and reads the page with a script that cannot act (DIVE-8241)

- `plugins/browser` synced byte-for-byte from 5dive-browser `dev/dive-8241-xy-eval` (`tests/browser_mirror.sh sync`). An act takes `click_at` / `hover_at` / `type_at` at a pixel of `page.png` on any page; the owner's pay/publish/send/delete stops are read off the element under the point, and a point nothing can be read under counts as pay. An act's `eval` returns JSON from a page expression under Chrome's side-effect check (no clicks, typing, navigation or network through it; cookies and filled passwords unreadable). Adapters keep their closed vocabulary.

### Fixed — browser 1.78.0: a site the owner connected (Done) reads `connected`, not `unconfirmed` (DIVE-8263)

- `plugins/browser` synced byte-for-byte from 5dive-browser `dive-8263-owner-done-connected` (`tests/browser_mirror.sh sync`). The owner's Done on a Connect is recorded, and a site with no automatic check whose page is not a sign-in form then reads `connected … Agents: use it.` instead of `unconfirmed`, so agents stop refusing sites their owner signed in to. A sign-in form still reads expired. Sites with a built-in check (instagram.com, smmplanner.com, tilda.cc from 1.77.0) keep their own verdict.

### Fixed — browser 1.77.0: a connected Instagram, SMMplanner or Tilda reads signed in or signed out, not "unknown" (DIVE-8258)

- `plugins/browser` synced byte-for-byte from 5dive-browser `dive-8258-site-checks` (`tests/browser_mirror.sh sync`). Built-in login checks for instagram.com, smmplanner.com and tilda.cc, each read off the site's real signed-out page; before them a connected Instagram read UNKNOWN forever on a partner box (box bug 902).

### Fixed — browser 1.76.0: setup finishes an interrupted package install itself (DIVE-8250)

- `plugins/browser` synced byte-for-byte from 5dive-browser `dive-8250-dpkg-heal` (`tests/browser_mirror.sh sync`). When dpkg was left half-done, a person's setup (and the app's Finish setup) now runs `dpkg --configure -a` and `apt-get -f install` before installing, instead of telling an owner with no terminal to run it. If that fails, it names the packages, shows dpkg's last lines and exits 69.

### Fixed — browser 1.75.0: a Chrome that will not install says why; a person's setup exits 69 until ready (DIVE-8206)

- `plugins/browser` synced byte-for-byte from 5dive-browser `dive-8206-setup-apt-reason` (`tests/browser_mirror.sh sync`). Setup now shows the last lines apt printed when Chrome, the X packages or Node.js will not install, names low disk, an unfinished dpkg and a Signed-By conflict, and a person's run ends `browser NOT ready: missing …` with exit 69 instead of 0. Box bug report 886 (wry-rune).

### Fixed — the OpenClaw 5dive channel and the box's own OpenClaw reader no longer both answer (DIVE-8177)

- **`@5dive/openclaw-channel`:** while the gateway runs the channel it writes `<spool>/reader.json` `{pid, by: "openclaw"}` and drops it on stop, the same mark the Pi and OpenCode packages use.
- **Dashboard 0.5.38:** `openclawdispatch.ts` takes no message while that mark names a live gateway (`readerActive(…, 'openclaw')`). The gateway renames its process to `openclaw-gateway` (measured on OpenClaw 2026.11.1), so that is the name it matches. A dead or reused pid does not count, so a crashed gateway never silences the chat.
- This was the publish blocker found in DIVE-8145: before it, both readers could take the same message.

### Added — Pi and OpenCode chat packages, and dashboard 0.5.37 steps aside for them (DIVE-8146)

5dive app chat on a Pi or OpenCode seat ran one headless turn per message, in a session of its own. The packages answer in the session the person has open.

- **`@5dive/pi-chat`** (`plugins/dashboard/pi-chat`, a Pi package): while Pi runs with a UI (terminal or `--mode rpc`), a chat message waits for Pi to go idle, goes in as a user message, and the last text of the settled run goes back. `pi -p` never reads.
- **`@5dive/opencode-chat`** (`plugins/dashboard/opencode-chat`, an OpenCode plugin): under the TUI or `opencode serve`, each message is answered in the "5dive web chat" session (the same session file the bridge keeps). `opencode run` never reads.
- **Dashboard 0.5.37:** `clidispatch.ts` takes no message while `<spool>/reader.json` names a live process of that runtime (`readerActive`), so a message is never answered twice. A dead or reused pid does not count.

Checked: live turn through each package (Pi 1.5.2 RPC, OpenCode 1.19.5 serve, OpenRouter claude-haiku-4.5); `bun test test/dive8146-pi-opencode-chat-packages.test.ts` 13/13 (stand-down arm red with the check removed); dive7348 15/15. Nothing is published to npm or listed upstream.

### Fixed — dashboard 0.5.36: a parked chat row no longer spins the long poll, and a removed agent's poller stops (DIVE-8138)

Server 589: agent claudey made 560k polls a day for three days, and kept polling after it was removed from the box.

- **Nothing pushed paces like an empty poll.** A batch in which every row was parked, in backoff, already delivered live or unreadable returned `ok`, so the long poll asked again at once and the API answered at once (the row was still owed). It now returns `empty-fast`, which `runLongPoll` paces (at most every 8 backoff units). A failed ack (a 429 included) backs off like any failed call.
- **A parked row is acked.** Left unacked it stayed owed forever unless the API's attempt cap was at or below the box's 3. Each ack hides it for the API's re-drain TTL and counts toward that cap, so the API retires it whatever the cap. It is never pushed again.
- **The poller stops when its agent is gone** (`seatguard.ts`). If at boot this uid's passwd name was `$USER`, and two reads a minute apart later find no entry or another name (removed, or uid recycled), the process records `exit` and stops. Unreadable passwd never counts; a process faking `USER` never arms it.

Checked: `bun test test/dive8138-dashboard-park-spin.test.ts` 6/6 (pre-fix server.ts: 3 red, 49–51 held polls in 8 s vs 6–7); dashboard-redelivery, dive7271, dive6816, collect-now, dive3809 drain-lock 26/26.

### Fixed — browser 1.74.0 on the one-click install: the registry copy re-synced from 5dive-browser main (DIVE-8116)

`browser@5dive-plugins` (the app's one-click card) was still 1.73.0 after 5dive-browser 1.74.0 merged (DIVE-8051, #145). `bash tests/browser_mirror.sh sync ac8743f5`; `check` reads `OK: plugins/browser 1.74.0 == 5dive-browser main ac8743f`.

- **`plugins/browser`:** byte-for-byte 5dive-browser ac8743f. An act whose `--expect` matched below the fold scrolls the match into view before its screenshot, so the picture shows the proof; the use-browser skill says to `--expect` the proof, set filters on the page's own control, and never turn a named filter off.
- **CI (`parity.yml`):** upstream's new `browser_act_show_expect_unit.sh` joins the harnesses run on this tree.
- **No floor raise:** since DIVE-5645 the nightly converger moves official browser installs to the newest release; `_BS_PLUGIN_MIN` (1.25.0) is only a minimum.

### Fixed — teams 0.5.2: `connect --microsoft` works on a self-hosted box (DIVE-8111)

Measured on a fresh install.5dive.ai box (DIVE-8107): the sign-in never opened unless connect ran as the app runs it (`SUDO_USER=claude`).

- **The box's browser, as the box seat.** Every browser call (`serve`, `auth`, `viewer`, `viewer-revoke`, `forget`) now runs with `SUDO_USER=<box seat>` (`claude`, or `FIVEDIVE_BROWSER_BOX_SEAT`), as the app's `sudo -n 5dive browser …` does. Root at a terminal used to reach root's own store ("mode 755, want 700"; Chrome refuses root), a sudo user its own (`runuser: … Permission denied`).
- **A working view at a terminal.** Without `--json`, connect makes the `--bind=local` view itself and prints its VNC line and an ssh hint; the old printed `sudo 5dive browser viewer …` looked in the caller's store ("no browser is serving"). `--json` (the app) makes none: the app mints its own.
- **Prerequisites in one line, first.** The browser plugin, Chrome, Node 22.12+ and the box seat are checked before anything is installed or started, and named together with `sudo 5dive plugin install browser && sudo 5dive browser setup`. A box already signed in does not need them.
- **The port before the sign-in.** With `--endpoint`, the sign-in step (text and `--json`: `port`, `forward`) names `http://127.0.0.1:<port>`; without a public name, the error names it. It is the port the bot then listens on.
- **Knocks are visible without Telegram.** `ready` says a stranger's first message waits and how to answer; `agent teams status` lists this agent's waiting knocks (`--json`: `waiting`). The IT guide gains a short one-sign-in section.

Checked: `sudo bash tests/teams_cli_unit.sh` 80/80; 11 of its arms are red on the previous `bin/teams`.

### Fixed — browser 1.73.0: the registry copy is byte-for-byte 5dive-browser again, and CI keeps it that way (DIVE-8050)

Box bug report 828 (witty-palm): `act` with an `upload` step said "'upload' is not an act step". 5dive-browser has had it since 1.64.0 (DIVE-7237); this copy was last synced on 10-02 (1.32.0) and took only hand ports after. 87 upstream commits never arrived, among them `act` upload and the rc-133 crash fix (DIVE-7432, report 604). Boxes keep landing here because the app's one-click install names `browser@5dive-plugins`.

- **`plugins/browser`:** byte-for-byte 5dive-ai/5dive-browser 1.73.0 (its git tree hash equals upstream's `browser/`). Three of the four hand ports since 10-02 (DIVE-7972 page text is untrusted data, DIVE-7559 local-only mode, DIVE-7506 the viewer-link button) were never upstream; they went there first, in 1.73.0, so this sync keeps them. DIVE-7978 was already there (1.72.1).
- **A page-text fence id that cannot be made refuses, never spins (5dive-browser 4485977).** Bounded to eight tries; the upstream harness job also gained a 60-minute timeout.
- **`tests/browser_mirror.sh`:** `check` fails when `plugins/browser` equals no 5dive-browser main commit (on a PR, the same-named upstream branch too); behind main is a warning naming the gap. `run` runs 5dive-browser's OWN harnesses, from the matched commit, on a copy of this tree. `sync [<ref>]` is the whole port.
- **CI (`parity.yml`):** the nine hand-kept harness copies (`tests/browser_*.sh`, `tests/x11_stack.cjs`) are gone; they had drifted, and they are why each sync was a merge. CI now runs `check`, then upstream's plugin, connect-request, reflex-propose, tmpdir, input-drive, routine/delta, probe-timeout, served-probe, launch-env and act-upload harnesses, then totp with playwright-core installed.
- **`tests/browser_registry_unit.sh`:** the registry-only arms (the deprecation notice in `marketplace.json` and never inside the mirror; was TR28), R1-R4, 30 arms.

### Fixed — teams 0.5.1: a knock carries the sender's email from the tenant, so the box binds it to the person the owner added (DIVE-8032)

The owner can add a person in the app by name and email before they ever write. Their first Teams message knocked with no email, so the box made a second person record. The knock now carries the address Microsoft holds for that sender.

- **`teams/knock.ts`:** `onStranger` asks for the sender's member record (`HoldIO.member`) and `memberEmail` takes its `email`, else a UPN shaped like an email, only when the record's `aadObjectId` is the knocking id. `knockFileArgs(sender, name, email)` adds `--email=<addr>` (lowercased, at most 120 characters, never looser than the box's check). Never from the message text.
- **`teams/server.ts`:** `memberOf` is the REST call `TeamsInfo.getMember` makes, `GET {serviceUrl}/v3/conversations/{id}/members/{aadObjectId}`, with a 5 s timeout. A failed or slow lookup files the knock without an email, as before.

Checked: `bun test test/dive8036-knock.test.ts` 27/27; the 5 new tests do not load on the previous release (no `memberEmail`); dropping `--email` from the argv turns 2 red, dropping `member` from the server wiring turns 1 red.

### Fixed — telegram 0.5.140: a partner client's org-policy notice names their cabinet, not 5dive (DIVE-8012)

On a partner box (`TELEGRAM_PROFILE=lite`) the DIVE-5993 notice (a Claude Team/Enterprise org with chat channels off) goes straight to the partner's client. Its last line told them to switch accounts «на странице агента в панели 5dive», a dashboard they do not have.

- **`orgpolicy.ts`:** `orgPolicyText(name, lang, lite)`. On lite the way-out line says it is done in the cabinet, in the agent's settings («Это делается в кабинете, в настройках агента …» / "You do that from your account page, in …'s settings"). Step 5 keeps `/restart`: the lite bridge runs it itself, with no model turn. The settings JSON is unchanged and still lists `5dive-plugins`, since the org's list must name it.
- **`server.ts`:** the notice passes `LITE`. The default profile's text is byte-identical (six shas pinned from the previous release, ru and en).

Checked: `bun test test/dive8012-lite-org-policy-notice.test.ts`: 23 pass; 19 of them red on the previous release. Dropping `LITE` at the call site turns the wiring arm red.

### Added — teams 0.5.0 + telegram 0.5.139: a new person knocks; the owner lets them in from Telegram (DIVE-8036)

A Teams connection whose config says `access: "knock"` (every NEW `5dive agent teams connect`, and `5dive people sync`) no longer lets the whole tenant write. A message from someone not on `allowed_users` (and not an admin in `/etc/5dive/roles.json`) never reaches the agent:

- **Hold (`teams/knock.ts`):** the server keeps the message (the newest 5, text capped) in its own state, runs `sudo -n 5dive people knock file --channel=teams --sender=<entra id> --name=<shown name> --json`, and tells the person once: «I've asked the owner to let you talk to Vesper. Your message waits until they do.» The held chat is not opened to the agent, so it cannot reply into it.
- **Answer:** the CLI drops `knocks/<kid>.json` in the agent's teams state dir; the server watches it (plus a 5 s poll). Allow / Admin: «You're in — Vesper will answer here.», then the held messages arrive as normal inbound, with the sender's role. No: «Vesper isn't open to you — ask your admin.», then at most 3 such lines a day per sender, and silence.
- **Owner card (`telegram/knocktap.ts`):** a `kn:<kid>:allow|admin|no:<nonce>` tap is answered only for an id in the bot's owners record and relayed as `sudo -n 5dive people knock answer <kid> <choice> --proof=<that button's nonce> --by=telegram:<uid> --json`; the card is edited to the outcome. A guest's tap runs nothing. A standard seat reaches it through its probed `people knock answer *` line.
- A connection made before this keeps no `access` key: today's behaviour, also after a re-run of connect.

Checked: `bun test test/dive8036-knock.test.ts` 22/22 (hold, release on allow and admin, deny, rate limit, no-access-key unchanged, owner-only tap with a guest negative); `sudo bash tests/teams_cli_unit.sh` 69/69.

### Fixed — teams 0.3.1: a failed Teams connect shows Microsoft's reason, not a libsecret hint; the bot gets the agent's face (DIVE-8022)

When Microsoft did not make an agent's bot, the app card said "Install it for secure storage: sudo apt install libsecret-1-dev", which fixes nothing. Microsoft's CLI, run with `--json`, reports its error on stdout (`{ok:false, error:{message}}`), and prints its libsecret warning on stderr on every call on a box with no desktop keyring. Connect only read the last stderr line.

- The card now shows Microsoft's own error message. A crash outside the CLI's handler falls back to stderr, with warning lines and color codes removed.
- The whole answer (stdout, stderr, exit code) is kept in `last-error.log`, root-only (0600), beside the CLI's login, so the next failure can be diagnosed.
- The warning cannot be switched off: the CLI prints it unconditionally when the keyring is missing (`dist/auth/cache.js`, 3.0.4).

Also (lodar, «can we add avatars?»): an agent made this way now shows its face in Teams. `app create` gets `--color-icon` (the face, centre-cropped to 192x192) and `--outline-icon` (a 32x32 white ring), as the IT-guide package already had. Boxes have no Pillow, so `cli/package.py` now reads a plain PNG face with the standard library; that also gives the IT-guide package the face instead of the plain tile. No face, an unreadable one, or a symlink: no icons, and Teams shows its own tile. Agents already made keep their tile until made again (`app update` bumps the app's version and asks people to reinstall, so connect does not do it on its own).

Checked: `sudo bash tests/teams_cli_unit.sh` 59/59; the 4 error arms are red on the old `bin/teams`, the face arm is red on the old `bin/teams`, and the no-Pillow arm is red on the old `package.py`.

### Added — teams 0.3.0: admins and members on an office box (DIVE-7976)

Everyone a firm let in on Teams was equal, so any employee could tell an agent with sudo, logins and the Vault to do anything. Now each person is an **admin** (the owner and the people IT names) or a **member** (everyone else let in).

- **The role comes from the channel (`roles.ts`):** the server looks the sender's Entra object id up in the box's roles file (`/etc/5dive/roles.json`, root's, 0644; ids keyed `teams:<id>`, `telegram:<id>`) and puts `sender_role=admin|member` on the inbound tag, the field DIVE-7972 named. Message text and display names never change it.
- **A member's risky ask waits for an admin (`hooks/role-guard.ts`):** a PreToolUse hook holds root, paying, deleting, sending outside the firm, and changing settings, keys or access while the newest Teams message (30 min) is a member's. Its reason tells the agent to use the new `ask_admin` tool, which sends each admin who has chatted with it an Approve / Decline card. An admin's Approve is a message from an admin, so the held call then goes through; a Decline keeps the hold. The member is never asked. Ordinary work passes untouched.
- **The verb:** `sudo 5dive agent teams admins add|remove <Entra object id>`, `admins check on|off` (off = everyone equal again), `admins members-may <kinds|none>` to widen; `5dive agent teams admins` lists. No new service, no cloud login: it works on an offline box.

Checked: `bun test ./test/dive7976-teams-roles.test.ts`, 14 tests, the hook run as a real process; a mutant that makes every sender admin turns 6 red. `sudo bash tests/teams_admins_unit.sh`, 17 arms; a mutant with the root check removed turns 1 red. `sudo bash tests/teams_cli_unit.sh` 48/48 and `bun test ./test/teams-plugin.test.ts` 32/32 unchanged.

### Fixed — browser 1.32.3: a login view's stop waits out its cap on Ubuntu 26.04 (DIVE-7978)

Plugins main read red on `fork parity` from 2026-11-07: T49e's stop left after ~0.6 s instead of waiting out its 1 s cap. The same commit was green on GitHub's ubuntu-24.04 runner and red on ubuntu-26.04.

- **Cause:** Ubuntu 26.04's coreutils is uutils, and its `date +%3N` is wrong for the first 100 ms of every second. It drops the leading zeros of the nanoseconds, then cuts to 3 digits, so 0.005 s reads as 0.535 s. One such read inside the cookie wait ended it early. On a 26.04 box, Done could cut off a sign-in that the wait was there to save.
- **`bin/browser`:** a new `_now_ms` reads bash's own `EPOCHREALTIME` (no fork, no coreutils), and every `date +%s%3N` (the cookie wait, the routine replay timer) now uses it.
- **Harnesses:** the T49 fake Chrome, the T49/R11 stopwatches and the three bench timers use the same clock.
- **New arm T49g:** a fake `date` that jumps 5 s ahead on its second `%3N` read; the stop still waits out its cap. A mutant timed by `date +%s%3N` leaves at once.

### Fixed — telegram 0.5.138, browser 1.32.2: outside text no longer reaches an agent as if its owner sent it (DIVE-7972)

Three paths from the DIVE-7963 security pass, where someone other than the owner could give orders to an agent that has sudo.

- **Team-bot relay (telegram, `untrusted.ts` `relayInVerdict`):** the relay-in drain now re-checks every relayed message on the agent's own access.json before it is delivered: the agent's team group, its topic, and a sender on its allowFrom. No list means nobody gets through. The root listener checks the same thing first (5dive-cli, same row); this second check covers a planted file or a listener older than the fix.
- **Groups the owner adds (telegram, `groupjoin.ts`):** a new group lets in its owners only, unless the owner opened groups on purpose (the CLI's "by name" or "every message" now stores `groupsOwnerOnly: false`). Before, a new group let in anyone who joined through an invite link. Groups already set up keep their settings.
- **Who is speaking (telegram):** every inbound carries `sender_role` = `owner`, `guest` or `member`. In a group, a non-owner's message arrives inside a random-marker `UNTRUSTED` block. One sentence in the channel instructions says what the roles mean.
- **Browser page text (browser, `bin/browser`, `lib/delta.cjs`):** `page.md` and the snapshot delta put the page's text between two `UNTRUSTED-PAGE-<id>` markers, with a fresh id each read. After any page read, `publish` and `send` ask the owner first for 30 minutes (exit 73, answered with one tap), even under `standard`. Only `yolo` skips this. The delta ignores the marker lines, so a re-read is not counted as a change.

Checked: `bun test test/dive7972-outside-text-fenced.test.ts`: 21 pass. Two mutants (relay sender check removed; old open default for new groups) each turn arms red. The DIVE-5368/6675/7250/5121 tests were updated to the new default and the new instruction sentence. `tests/browser_plugin_unit.sh` through the new T7972 block: 1478 pass, 0 fail, including a mutant with the page-read rule removed. `tests/browser_routine_delta_unit.sh`: 95 pass.

### Added — crew 0.1.0: the CrewAI runtime is a plugin, and its feed receipt is off by default (DIVE-7950)

`5dive crew` left the core CLI (lodar 11-09: optional features are plugins, never core). `sudo 5dive plugin add crew@5dive-plugins` brings it back with the same subcommands; a box without it gets one line pointing here.

- **`plugins/crew/bin/crew`:** core's `src/cmd_crew.sh` (5dive-ai/5dive@1440f835), moved verbatim behind a prelude that stands in for core's `fail`/`ok`/`step`/`warn`, `--json` and local-only. Crews already under `~/.5dive/crews` keep working.
- **The work receipt is opt-in.** `crew run` sends nothing to the 5dive feed unless you pass `--receipt`. `--no-receipt` still parses. Local-only mode still wins over `--receipt`.
- **Fixed on the way:** install now makes the crew's `storage/` memory folder (core made one named `{storage}`), and a failed kickoff prints its output instead of dying silently under `set -e`.

Checked: `bun test test/crew-plugin.test.ts`, 12 pass (install, no receipt by default, `--receipt` posts one to a stub ingest, local-only, root refusal, `--json`); two mutants (receipt default-on, `--receipt` ignored) each turn 2 arms red.

### Fixed — dashboard 0.5.35: the Hermes app-chat plugin meets the Hermes plugin catalog rules (DIVE-7945)

Before we list `fivedive` in Hermes's plugin catalog (`hermes plugins catalog`), the plugin has to pass the catalog's admission rules, not only the validator.

- **`hermes/adapter.py`:** `FIVEDIVE_SPOOL_DIR` and `FIVEDIVE_REPLY_MAX_WORDS` are read through Hermes's profile-scoped reader (`gateway.platforms._shared.get_scoped_secret`, else `agent.secret_scope.get_secret`), never a bare `os.environ` read, so a multi-profile gateway never hands one profile another's spool. Hermes before 0.22 has neither and runs one profile per process; there it reads the env as before.
- **`hermes/plugin.yaml` 1.0.1:** declares every variable the adapter reads (`FIVEDIVE_REPLY_MAX_WORDS`, `FIVEDIVE_HOME_CHANNEL` added), a `requires_hermes: ">=0.19.0"` floor (what our seats run), and a disclosure line.
- **`hermes/README.md`:** the two variables, the floor, and what the plugin touches.

Checked: `hermes plugins validate --install-deps` on Hermes v0.23.0, 15 of 15 pass, security scan safe; `bun test` dive7349 + dive7811, 27 pass.

### Added — devteam 0.4.0: the daily proof publish also writes the review loop, `verifier.json` (DIVE-7863)

The /team page gets a second live chart: how often one agent's work is sent back by the agent that reviews it. It reads a new file on the same public `status` branch, written in the same commit as the badge.

- **`proof publish` → `_proof_review_build`:** per day, for the 30 whole days before the publish date, each shipped task counts once on the day of its last `task.done`: reviewed (graded or sent back), passed first review, or sent back at least once. A merge conflict after a pass is not a send-back. Plus the window totals, including every task shipped, reviewed or not.
- **Why it was sent back:** one fixed category per send-back (failing tests, unclear writing, no proof it works, clashes with newer work, not what was asked, safety or privacy, other), by rule from the reviewer's finding. No preserved finding or no rule hit is "other". Only the category leaves the box: never the feedback text, a title or an ident.
- A failure in this block never stops the badge; `verifier.json` keeps its old `date` and the page hides a stale one.

Harness: `tests/devteam/proof_review_unit.sh`, 18 arms, including a negative control (a finding that carries a title and an ident comes out only as its category; a leak mutation turns 6 arms red).

### Fixed — voice 1.11.7: setup fails when the speech engine never starts, instead of saying voice is set up (DIVE-7855)

Bug report 761: the whisper model download hung, nothing answered on :8765, and setup only warned, so the box reported voice as set up and on.

- **`5dive-setup-voice`:** when whisper-service does not answer within 6 minutes, the later steps still run (the model may finish later), then the run exits 1 with the reason and the log. Mirrors 5dive-voice 1.11.7 byte for byte.

Harness: 5dive-voice `tests/quiet-setup.test.sh` (57 arms; the 7 new ones red on 1.11.6).

### Fixed — telegram 0.5.137: a revoked AI sign-in tells the owner to sign in again, not "Please run /login" (DIVE-7835)

Seen 2026-11-06: a client's Claude sign-in was revoked and every agent answered every message with Claude Code's raw "OAuth token revoked · Please run /login" until the client wrote to support.

- **`hooks/lib/signin.ts`:** a turn that ended on Claude Code's own sign-in refusal (an API-error message saying the OAuth token was revoked or expired, "Not logged in", "Please run /login", or `authentication_failed`) is a sign-in, not an answer. An invalid API key or an empty balance is not; the agent's own words never are.
- **Stop hook:** that turn is no longer auto-relayed. The chat gets one line in the owner's language: the sign-in stopped working, tap /login to sign in again. A partner's client (lite) is told to sign in again on their account page, with the account button.
- **StopFailure hook:** the same line replaces "The agent stopped with an error: …", deduplicated per episode under its own kind (`signin`).
- **/login** now signs in the account the agent is bound to (`agent auth start <type> --auth-profile=<it>`); before, it signed in the box default and a seat on its own revoked account stayed revoked. On a standard-tier seat it says where to sign in instead of only "needs an admin-tier agent".

Harness: `bun test test/dive7835-signin-notice.test.ts`, 13 tests (8 drive the real hooks against a Bot API stub).

### Added — dashboard 0.5.34: Pi and OpenCode agents answer in the 5dive app chat (DIVE-7348)

A Pi or OpenCode agent can now be chatted with from 5dive.app. Neither runtime runs an MCP server for a channel (and on a Telegram seat the Telegram bridge is the seat's main process), so the dashboard server runs beside the seat (`server.ts --runtime=pi|opencode`, started by 5dive-agent-start as for OpenClaw) and **`clidispatch.ts`** answers each message with one headless turn of the seat's own CLI, always in the web chat's own session:

- **Pi:** `pi -p --session-dir ~/.pi/channels/5dive/pi-sessions --continue`; the answer is stdout, a failed turn exits 1 with the reason on stderr.
- **OpenCode:** `opencode run --format json`, then `--session <id>` with the id the first turn printed (kept in `~/.opencode/channels/5dive/opencode-session`; a session that is gone starts a new one, once). The answer is the text after the last tool call. A failed model call is an `error` event with exit 0, so the events decide, not the exit code. The turn drops the box-wide `XDG_CONFIG_HOME` and gets the pane's `OPENCODE_PERMISSION`, so it reads the seat's own model and asks nothing nobody can answer.
- The message rides stdin, never argv. Turns run one at a time in the seat's work folder (`DASHBOARD_AGENT_WORKDIR`), limit `DASHBOARD_CLI_TURN_TIMEOUT_S` (default 600 s). An over-cap answer is rewritten in the same session (DIVE-7811).
- **Never silence:** no answer, a provider refusal (its first sentence, no links: "Pi could not answer: You have no credits remaining."), a turn past the limit, a missing binary, each ends in a short notice.

Measured live on 2026-11-06 with pi 1.5.0 and opencode 1.19.5 on an OpenRouter key: the second turn remembered the first; opencode ran a tool and answered after it. pi 0.80.6 has the same flags.

Harness: `bun test test/dive7348-dashboard-pi-opencode.test.ts`, 15 tests (two through the real server with stand-in CLIs).

### Added — teams 0.2.0: one Microsoft sign-in makes each agent's Teams contact (DIVE-7831)

`sudo 5dive agent teams connect <agent> --microsoft [--json]` replaces the IT steps on a 5dive cloud server. Not signed in: it starts Microsoft's sign-in and opens the page in the server's own browser (site `login.microsoftonline.com`); the app shows that page to the owner through the usual one-time viewer link. Signed in: it checks that Teams allows custom apps (and names the admin switch if not), makes the agent's Teams bot with Microsoft's `teams` CLI, keeps the secret on the server through `secret write`, connects the agent as before, and prints the **Add to Teams** link (`state=ready`). Asking again returns the same link; a run that made the bot and stopped part-way finishes it instead of making a second one.

- Microsoft's CLI is pinned to 3.0.4 and installed once (`/opt/5dive/teams-cli`, with `libsecret-1-0` so its sign-in persists). Its login stays in `/var/lib/5dive/teams-cli` (0700); the secret file it writes is made 0600 and deleted after.
- The sign-in waits in its own unit (`5dive-teams-signin`, 15 minutes at most). `cli/ms-signin.mjs` runs the CLI's own sign-in and writes the page address to a file instead of opening a desktop browser; only a `https://login.microsoftonline.com/` address is ever opened.
- `status --json` now carries `install_link`.

Harness: `sudo bash tests/teams_cli_unit.sh`, 47 arms (29 new): the sign-in starts once and is reused, only Microsoft's page opens, the custom-apps checks stop before anything is made, the bot gets the agent's name and its own address, the secret never reaches argv or output, the second ask makes nothing new.

### Fixed — telegram 0.5.136, telegram-codex 0.5.49, telegram-grok / telegram-agy 0.5.39, telegram-opencode 0.5.15, telegram-pi 0.1.15: a Telegram poll that gets no answer is cut off and retried, not left hanging for 8 minutes (DIVE-7825)

Box report 748: after a Telegram outage a seat got no messages for about eight minutes, then all five at once. Every bridge built its bot with the client's default 500 s request timeout, and that covered the poll for new messages too. When Telegram stopped answering one poll, it sat for the full 500 s. The poll loop's error handler retries silently, and the heartbeat file beats on its own timer, so nothing showed it.

- **`pollguard.ts`** (byte-identical in all six bridges, and in the generator's copy list): a transformer on the poll only. A poll with no answer by its 30 s window plus 15 s is aborted, so the loop's 3 s retry fires. Uploads keep the long timeout.
- **A log line.** A failed poll writes `getUpdates failed (N in a row): <why>; retrying in 3s` to stderr (then at most one a minute while it keeps failing), and the first success after says it recovered.
- **`bot.lastpoll`** in the state dir: its time is the last poll that came back, set again when a process takes the poll slot and removed on shutdown. `5dive liveness` reads it (CLI DIVE-7825) to report a stuck poller as `poll-stalled`. `bot.heartbeat` is unchanged: it still marks who holds the poll slot.

Harness: `test/dive7825-poll-guard.test.ts` (15 tests): a fake transport that never answers is cut off at the deadline and the retry gets the queued messages, `bot.lastpoll` stays put during the hang and moves after, a 25-failure streak logs twice, a stop is not logged, other methods pass through, and every bridge wires it. Taking the poll guard out makes the hang test time out; unwiring it from one bridge fails that bridge's arm.

### Fixed — telegram-codex 0.5.48, telegram-grok / telegram-agy 0.5.38, dashboard 0.5.33 (telegram 0.5.135, shared file only): every agent's chat reply is held to 70 words, not just Claude Code's (DIVE-7811)

Since DIVE-6862 a Claude Code agent's `reply` over 70 words is refused and the error tells it to cut to 60. Codex, Grok, OpenClaw, Hermes and Antigravity agents had no such check: their answers left through the dispatchers, which never capped.

- **Telegram reply tools.** `reply` and `edit_message` in telegram-codex, telegram-grok and telegram-agy refuse an over-cap text with the same error (`replycap.ts`, now copied into each plugin, and into the generator's byte-exact list).
- **Web and office chat, where the answer is plain text.** The Codex dispatcher (Telegram and web), the Grok bridge, the OpenClaw dispatcher and the Hermes adapter hold an over-cap answer and send the model `[5dive chat: your last reply was not sent. too long: N words; cut to 60 … Write your answer again, shorter. Only the new version reaches the chat.]` as its next message. The rewrite is what the chat gets. The model does the cutting; nothing is truncated. After two rewrites the last version goes as written, and a rewrite that fails sends the long answer: a long answer beats none.
- **Unchanged:** the same count (closed code fences free, a URL is one word, `FIVEDIVE_REPLY_MAX_WORDS` overrides, 0 turns it off); agent-to-agent turns, progress lines and system notices are never capped; Claude Code behaviour is as before. Antigravity's web chat already answered through the capped dashboard `reply` tool.

Harness: `test/dive7811-reply-cap-every-harness.test.ts` (19 tests: codex Telegram and web, grok turn tracker and a live dispatcher with a fake pane, openclaw with a fake gateway, hermes through a stubbed gateway with a Python-vs-TS count parity table, and the three Telegram tools). Putting back the old file goes red per harness: codex 4, grok 3, openclaw 2, hermes 1, agy 1.

### Fixed — dashboard 0.5.32: an OpenClaw agent on a slow office AI is not cut off after 10 minutes (DIVE-7730)

The office chat ran every OpenClaw turn with `openclaw agent --timeout 600`. On a CPU-only office AI the first answer needs ~30 min (OpenClaw's opening prompt is ~12,800 tokens), so every turn ended "OpenClaw could not answer just now". The limit now comes from `DASHBOARD_OPENCLAW_TURN_TIMEOUT_S` (60 to 7200 seconds, else 600). The 5dive CLI exports 1800 for an OpenClaw seat on your own AI.

Harness: `test/dive7730-openclaw-turn-timeout.test.ts` (2 tests: the value check, and a fake `openclaw` binary receives `--timeout 1800`).

### Fixed — telegram-codex 0.5.47: a Codex agent can read a text, PDF or other non-picture file sent in chat (DIVE-7730)

The chat's one attachment field (`image_path`) carries the first upload whatever it is: the web chat, the office chat and Telegram all fill it. The Codex dispatcher handed it to the model as an image every time, so a `.txt` reached the model as "image content omitted because it could not be processed" and the agent answered that it could not read the file (measured on a firewalled box: a Codex agent on qwen3:8b in the office chat, DIVE-7730).

- **A picture (png, jpg, gif, webp, bmp) still goes as an image.** Any other file goes as one text line naming its path, which the agent opens with its own tools. On the same box the agent then ran `cat` on the file.

Harness: `test/codex-dispatcher.test.ts` (22 tests; the new one checks the helper and a real turn start with a `.pdf` attachment: no image input, the path in the last text input; the file is red on the pre-fix dispatcher).

### Fixed — telegram 0.5.134 (dashboard 0.5.31, shared lib only): a weekly wall parks the account until its printed date, not the next clock time (DIVE-7748)

teal-fox 2026-11-04: a seat's turn ended on `You've hit your weekly limit · resets Nov 9, 5am (Europe/Nicosia)`, and the StopFailure hook moved it with `--wall=1793842800` (Nov 5, 01:40Z). The walled account left cooldown ~97 h early, so rotation could put a seat straight back on it.

- **A dated reset is read as that date.** `resets Nov 9, 5am (TZ)` (also `4:30pm`, `November`, `at 17:00`) is the instant in that zone, with the year nearest to now (`resets Jan 2` read on Dec 30 is next year). It is tried before any clock, so `continuing automatically at 5am` beside it no longer wins. A date already past or more than 8 days out is unknown, never the next 5am (same bound as the CLI's DIVE-5837 parse).
- **`--wall` is the reset of the wall the turn ended on.** The retries now wait for Claude Code's wall line (the tagged rate-limit message, or a block that starts `You've hit your … limit` / `… limit reached`). Before, the first clock time in the window ended the wait, and in a session full of 5-hour `resets 10:40pm` lines that was the wrong one. A wall line in the payload message comes next. Any loose clock is only the last resort, and the pane is now read for the dated form too.
- **A late clock time east of UTC lands today.** The zone offset is read from the full date, not the clock alone: `resets 11pm (Europe/Nicosia)` read one day late before.

Harness: `test/dive7748-weekly-wall-dated-reset.test.ts` (14 tests, clock pinned to 2026-11-04T20:50Z). On the pre-fix lib 11 are red and the 3 that pin old behaviour pass. With only the parse fixed, the 3 transcript-selection arms are still red. Related suites (25 files, 434 tests) pass.

### Fixed — dashboard 0.5.30: an agent's reply that gets "too many requests" is sent again, not lost (DIVE-7713, 5dive-ai/5dive#1550)

A self-hosted box with nine agents lost eight web-chat replies in one morning: `dashboard reply failed: control plane returned 429 {"error":"Too many requests"}`. All nine agents' polls and replies shared one per-IP limit at the control plane (fixed there too, per box), and the reply tool gave up on the first refusal.

- **A reply answered 429 or 503 is retried** with backoff (1s, 2s, 4s … 30s), honouring `Retry-After`, for up to 2 minutes, before the tool reports failure. The same body goes every time: an encrypted reply is sealed once, before.
- **Other 5xx and a dropped connection are retried only when the reply carries a `reply_key`** (every direct post does, one key for all its tries). The control plane answers a repeat of a stored key with the stored row, so a retry after a proxy gave up on a reply the server had kept does not show it twice. Through the relay (positional ops, no key) only 429/503 are retried.
- `DASHBOARD_REPLY_RETRY_MS` sets the budget; `0` is one try.

Harness: `test/dive7713-reply-retry.test.ts` (10 tests; a mock control plane 429s twice with `Retry-After: 1`, then 200 → the tool succeeds and the same keyed reply went 3 times; on the pre-fix server both server arms are red, the 400 arm passes on both). `test/dive7520-dashboard-e2e-harden.test.ts` S1 pins one try, so its failed post still reaches the redelivery path it tests.

### Fixed — mod 0.6.2: the guard refuses a gate or row that asks lodar to fund OpenRouter (DIVE-7673)

On 11-04 a bench seat could not raise its OpenRouter key (the key-mint rule refused it), so it asked lodar to: a gate «… needs up to $15 more on OpenRouter; $1.65 is left. Raise the limit by $15?» reached his phone. lodar: *"you burned my OR again?? … now im furious"*.

- **New policy `openrouter-spend-ask`.** A `5dive task need` or `task add` whose text names OpenRouter AND asks for money (raise or bump a limit, cap, budget or balance; top up or fund with a dollar amount; "$N more"; "more credits") is refused before it runs. The reason says asking is the same spend, and names the Claude plan profile, the Anthropic test key or the product's own login instead.
- **A gate or row that only names OpenRouter runs**: a customer's error or empty credit, the OpenRouter option, a row about the credit balance on the AI tab.
- **Words moved into a file are judged too**: the engine gains `file_args` (the hook reads `--ask-file`, `--body-file`, `--recommend-file`, `--quote-file`, `--options-file`, 64 KB cap) and `require_flags` (a case-blind name). The escape is the key-mint rule's own setting, `FIVEDIVE_MOD_GUARD_ALLOW_OPENROUTER_MINT`.

Harness: `test/mod-guard.test.ts` (+10 tests; with the policy removed, its 5 refusal arms go red and the 3 open arms stay green).

### Fixed — telegram 0.5.133 (dashboard 0.5.29, shared lib only): a partner client's usage-limit line says how long until work goes on (DIVE-7657)

Follow-up to DIVE-7641, which named a clock time: «продолжу в 03:10». lodar, 2026-11-03: «продолжу через... будет лучше», then «в скобочках время».

- **Time left first, the clock time in brackets** (the box's zone): «Лимит исчерпан, продолжу через 2 ч 50 мин (в 03:10). Подробности в кабинете.» / "Limit reached, I'll continue in 2 h 50 min (at 03:10). Details in your account." Same for «обновится через …» / "resets in …".
- **Short forms, no plurals:** «через 40 мин», «через 3 ч» (no «0 мин»), «через 2 дн 5 ч (в ср 19:00)» from a day on with the weekday in the bracket, and «меньше чем через минуту» / "in under a minute" with no bracket.
- **Rounded up** (to the minute; to the hour from a day on), so the line never promises a return before the limit lifts. The weekly-cap line is unchanged.

Harness: `test/dive7657-lite-limit-time-left.test.ts` (20 tests; 18 red on the pre-fix tree, the 2 unchanged-line arms pass on both); `test/dive7641-lite-limit-time.test.ts` moved to the new words.

### Fixed — telegram 0.5.132 (dashboard 0.5.28, shared lib only): a partner client's usage-limit line says when work goes on (DIVE-7641)

On a partner box whose agent runs on the client's own subscription, a usage limit told the client only «Лимит исчерпан. Подробности в кабинете.», although the hook already knew the reset time. lodar, 2026-11-03: «сотрудник не пишет что лимит пришел - продолжу через 3 часа».

- **The line names the time**, as a clock time in the box's zone (the client's), with the day when it is not today: «Лимит исчерпан, продолжу в 03:10. Подробности в кабинете.» / "Limit reached, I'll continue at 03:10. Details in your account."
- **"I'll continue" only when the box resumes the work itself** (a reset time and a pane to drive, the same test as the owner's message). Otherwise «обновится в 03:10» / "resets at 03:10". With no reset time, the line is unchanged. The account button stays; the weekly-cap line keeps its day.

Harness: `test/dive7641-lite-limit-time.test.ts` (13 tests; the 4 hook arms with a reset time are red on the pre-fix hook, the 2 without one pass on both).

### Fixed — dashboard 0.5.27: a box without voice never loops on "voice note failed" (DIVE-7603)

The DIVE-7578 run 6 proof, on a local-only box with no voice add-on, saw a small local model (qwen3:8b) post 9 "voice note failed" messages in the owner's chat in 11 minutes, until the owner restarted the agent. The reply tool offered voice anyway, and each failure told the model to say that voice did not work, which it said with voice again.

- **Voice is offered only where it can be made.** With no `5dive-speak` on the box, the reply tool has no `voice` field and does not mention it; a `voice: true` sent anyway goes as text alone, and the agent is told to drop voice.
- **A failure never invites a retry.** The first failed voice note asks for one line in text only. For 10 minutes after it, a voice request is not tried and the agent is told to say nothing more.

Harness: `test/dive7603-dashboard-no-voice-loop.test.ts` (5 tests; both adapter arms are red on the pre-fix server).

### Fixed — dashboard 0.5.26: the chat hears again right after an agent restart, not two minutes later (DIVE-7573)

The DIVE-7560 run 2 proof measured the chat deaf for 80-120 s after every agent restart (79.9 s and 99.5 s), and a new agent deaf for its first two minutes, because `agent create` restarts it once. The killed adapter left its message-collection lock behind mid long-poll, and the new one waited until the lock was two minutes old. Every long-polling chat-only box had it, not only local-only ones.

- **The lock names its owner.** It now records the adapter's pid and the boot it was written in. A lock whose owner no longer exists, or that was written before a reboot, is broken at once. A live owner's lock is still honoured, and the two-minute bound stays as the backstop for an unreadable one.
- **A clean stop releases it.** An adapter stopped mid long-poll removes its lock on exit.

Harness: `test/dive3809-drain-lock.test.ts`, block DIVE-7573 (4 tests; the dead-pid, earlier-boot and release-on-exit arms are red on the pre-fix adapter, the live-owner arm passes on both).

### Fixed — dashboard 0.5.25: the office chat on a local-only box answers in seconds and its files reach the agent (DIVE-7566)

The DIVE-7560 end-to-end proof (main, 2026-11-02) ran a fully-local box with the office chat. Every message waited for the 5-minute timer (86 s to 4 min 38 s measured) and a file sent from the chat never reached the agent: both were only switched on by the chat-only marker, which a local-only box does not write.

- **The office chat counts as a self-held chat.** When `/etc/5dive/api-base` (the root-owned file, never `DASHBOARD_API_BASE`) points at a loopback address, which is what `5dive local serve` writes, the adapter holds the long poll and fetches each upload before the agent sees the message, as on a chat-only box. Reply files are posted to it first, too.
- **A box never linked to 5dive.app starts its chat.** With no token file at all, a seat on the office chat now asks the root relay, which holds the office chat's own token (5dive CLI, same row). Before, the adapter exited "connectord token not found".

Harness: `test/dive6816-dashboard-chat-only.test.ts`, block DIVE-7566 (3 tests, all red on the pre-fix adapter; the chat-only and marker-off arms still pass unchanged).

### Fixed — telegram-grok / telegram-agy 0.5.37: a Grok agent out of its weekly plan says so in plain words (DIVE-7565)

lodar on chill-gorge: «I think we didn't do proper usage limit hit handling». A Grok seat that ran out of its plan sent two raw `API error (status 402 Payment Required): Grok Build usage balance exhausted` relays, then «stopped responding — cause unknown … Try /restart», while a «Help improve Grok» box sat on its input.

- **One plain line, once per limit hit:** «Dude has used up this week's Grok plan, so it can't answer until the limit resets. To keep going now, upgrade the plan at grok.com.» (plus the reset time when the screen shows one). It replaces the raw 402 relay and the stall notice, never says /restart, and later 402s stay quiet. A marker in the channel state dir is shared by the relay hook and the bridge, cleared when the agent answers again or after a week.
- **«balance exhausted», «402 Payment Required» and «Weekly limit left: 0%»** now read as a used-up plan in the stall classifier, ahead of the generic quota and «cause unknown» branches. The stall auto-reply to an owner's message uses the same line.
- **The «Help improve Grok» box is answered at boot and every minute after:** Enter only when Opt out is the highlighted answer, otherwise Shift+X dismisses it (sharing stays at Grok's default, off). It can never opt in. The choice lives on the Grok account, so there is no config setting to set instead.
- **Grok only.** `plan-limit.ts` is rendered into telegram-agy (and qwen) switched off by the new `plan-limit-off` generator block; codex and the Claude plugin never show these words, so they are unchanged.

Harness: `test/dive7565-grok-plan-used-up.test.ts` (22 tests on the real chill-gorge pane text; 7 red on the pre-fix bridge and hook, 2 red with the old quota regex).

### Changed — dashboard 0.5.24, telegram 0.5.131, buzz 0.2.2, telegram-grok / telegram-agy 0.5.36, telegram-codex 0.5.46, voice 1.11.6, browser 1.32.1: the plugins honour local-only mode (DIVE-7559)

A law firm needs a box where nothing leaves the office (DIVE-7556). `/etc/5dive/local-only` (exists = on) is the switch every 5dive component reads; with it absent nothing here changes.

- **An offline box starts its plugins.** dashboard, telegram and buzz skip `bun install` at start when the switch is on and `node_modules` is already there.
- **The dashboard finds the office chat server.** Its control-plane address comes from `/etc/5dive/api-base` when present (`DASHBOARD_API_BASE` still wins; the default stays `https://api.5dive.com`).
- **No Telegram notices, no OpenRouter key checks.** Every hook that called api.telegram.org or openrouter.ai stays silent: the telegram and dashboard hook library, the question and context-nudge hooks, and the agy / codex / grok stop, relay and silence hooks. The question hook stands aside so the office chat asks instead.
- **No Microsoft voice.** `5dive-speak` refuses (text only), hearing stays on local whisper, edge-tts is neither healed nor installed, and switching to OpenRouter is refused. Mirrors 5dive-voice 1.11.6.
- **No Telegram login link.** `5dive browser connect-request` refuses before a code is minted.

Harness: `test/dive7559-local-only.test.ts` (33 tests; 26 red on the pre-fix tree), `tests/browser_connect_request_unit.sh` L1–L5, and 5dive-voice `tests/local-only.test.sh` (33 arms; 19 red on 1.11.5).

### Changed — telegram 0.5.130, telegram-codex 0.5.45, telegram-grok / telegram-agy 0.5.35, telegram-opencode 0.5.14, telegram-pi 0.1.14: the take-over link gets a one-tap Open button (DIVE-7506)

lodar on a take-over link: «why link is sent as code and not as url ?» · «i have to click to copy», then «keep the link as code» · «maybe add button too». A plain URL is unfurled by Telegram, and that preview visit spends the one-time ticket, so the link stays code.

- **An "Open the browser" button now sits under every one-time viewer link**, on the Connect / take-over message and on any send the transport guard sees. Telegram never previews a URL button, so the owner's tap is the first visit. One tap instead of tap, copy, switch app, paste.
- **The code span, previews off and "Do not paste it back here" stay** exactly as before; the line now reads "Tap Open the browser below, or copy-paste…".
- **No button where Telegram would refuse one or cannot carry one** (a reply keyboard, a path-only link, a raw IP or http link): the code span goes alone, as before.

Harness: `test/dive7506-viewer-open-button.test.ts` (66 tests across the six senders; red when the button or the code span is removed, and when a plain URL or previews come back).

### Fixed — dashboard 0.5.23: encrypted chat stays on once on, and a lost device list is posted again (DIVE-7520)

An outside review of encrypted chat found two gaps on the box side.

- **Pinned on.** Once a seat has seen encrypted chat on, a missing key folder (or root saying "not on") no longer reads as off: nothing reaches the agent and nothing goes out in the clear until the owner runs `sudo 5dive chat e2e disable` at the server.
- **A lost device list is posted again.** When posting the new list after an approval or revoke fails, the message is no longer acked: it is offered again, root answers the retry with the same list, and the post is retried.
- `docs/chat-e2e.md` writes down the new device-list rules (revision, owners, retries, agent binding) and the single-owner limit.

Harness: `test/dive7520-dashboard-e2e-harden.test.ts` (6 tests; P2, P5 and S1 are red on 0.5.22).

### Fixed — dashboard 0.5.22: encrypted chat from a standard seat on a 5dive server (DIVE-7503)

Encrypted web chat is coming to 5dive servers (DIVE-7499). A standard seat there reaches the API only through the root relay, and its server is not chat-only.

- **Replies, files and the "working" line leave sealed** through the relay's `event-e2e` / `status-e2e` ops; the file blobs stay in the outbox for the box's file server, never `put`.
- **A relay with no e2e ops refuses the reply** with "sudo 5dive self-update brings it", never resends it in the clear, and removes the sealed blobs.
- **Hands-free voice stays off** on a 5dive server: a clip a poll answer carries is not heard by a seat that never asked. Chat-only boxes are unchanged.

Harness: `test/dive7503-dashboard-relay-e2e.test.ts` (2 tests, real server.ts behind a relay stand-in; red when the seal branch, the e2e op, the refusal, the blob cleanup or the hands-free guard is removed).

### Fixed — telegram 0.5.129, telegram-codex 0.5.44, telegram-grok / telegram-agy 0.5.34, telegram-opencode 0.5.13, telegram-pi 0.1.13: one hello per chat when the box greets at connect (DIVE-7478)

lodar: «bit confusing first 40 seconds for any new customer with new agent on telegram when it connects». A new agent's bot answered nothing until its session had booted. The 5dive CLI now greets the owner the moment the bot is connected and shows "typing" until the agent is up, and records the chats it greeted in `connect-greeted.json`.

- **The bridge does not greet that chat again.** The queued /start, and the claude plugin's boot greeting, are skipped for 10 minutes for a chat the box greeted with this bot.
- **The codex, grok, agy, opencode and pi bridges** skip their /start reply for that chat too.
- **Anything else is unchanged:** a first-job result still goes out, a rotated token or an old marker holds nothing.

Harness: `test/dive7478-connect-greeted.test.ts` (12 tests; red when the hold or a fork's /start check is removed).

### Fixed — telegram-grok / telegram-agy 0.5.33: a seat no longer goes deaf when its CLI starts a second Telegram bridge (DIVE-7460)

lodar's messages to `dude` on chill-gorge got no answer while every process showed "running". Grok had started a second bridge without closing the first. The old one kept receiving the messages; Grok was listening on the new one.

- **The newer bridge takes over.** Once its own session calls it, it asks the older bridge of the same session to step down, and gets the slot within a few seconds.
- **Nothing is lost on the way.** Messages the old bridge was holding are handed to the new one.
- **The old bridge is not killed** (that made Grok start a third one). It waits, and takes over again only if the new one dies.
- **Unchanged for anything else:** a bridge started by another program still waits behind a healthy one, and only a newer bridge can ask.

Harness: `test/dive7460-grok-slot-handoff.test.ts` (6 tests; the live one boots two real bridges under one parent against a stand-in Telegram, and is red when the takeover request is disabled).

### Fixed — dashboard 0.5.21: an encrypted self-host chat no longer goes silent when the agent cannot see the switch (DIVE-7440)

lodar, on his encrypted test chat: «olivia stopped responding on my encrypt test». Turning encryption on locked the server's 5dive folder, so the agent read "not encrypted" and every reply was refused.

- **The agent asks the server when it cannot see the switch itself.** If the server cannot say either, nothing goes out in the clear: messages wait, a voice clip is not heard, and the owner is told to run one command.
- **Voice mode (0.5.20) follows the same rule**: a clip is heard only once the chat is known to be encrypted or not.

Harness: `test/dive7440-dashboard-e2e-unknown.test.ts`.

### Added — dashboard 0.5.20: voice mode works inside an encrypted self-host chat (DIVE-7443)

lodar, on his encrypted self-host test chat: «why cant I see voice mode in olivia chat?» Voice mode was off there because the words the server heard went back to the API in the clear.

- **A server with speech-to-text hears encrypted clips.** The app uploads each clip sealed. The server opens it, hears it on its own engine, and sends the words back sealed to the approved devices. The API only carries ciphertext, `""` for a clip with no words, or nothing.
- **A clip the server cannot open is not heard**: plaintext, or sealed by a device it does not know.
- **A voice note that already carries its words** is handed to the agent as words; its audio is not opened a second time.

Harness: `test/dive7443-dashboard-e2e-voice.test.ts` (3 tests; 2 red on the old tree: no `hear=1` from an encrypted box, and a heard note's audio re-opened).

### Fixed — telegram 0.5.128 / dashboard 0.5.18: a hook no longer reads the whole session and wedges the seat (DIVE-7434)

Box report 607 (smoky-canyon): both plugins' StopFailure hooks sat ~3 h at ~350 MB each. The seat ran out of memory headroom, everything in it stalled, and the Telegram poller died until a manual restart. Third time on that box.

- **Hooks read the end of the transcript, not all of it.** They start with the last 1 MB and widen only until the current turn's start (or, for the notice routing, the newest inbound) is in view, never past 16 MB. On a 60 MB transcript a hook now peaks at 62–86 MB; before, 185–330 MB.
- **The waits that compared entry counts compare the file size** (stop-reply-check, stop-reply-relay), and the resume helpers and the Stop re-entry lock remember a byte offset instead of a line number, so none of them parses the whole file either.
- **Every Bot API call from a hook gives up after 4 s.** Before, a stalled connection held the StopFailure hook open indefinitely.
- **Each Stop/StopFailure/PostToolUse hook ends itself** just under its hooks.json timeout, since Claude Code's timeout did not reap the throttled ones.

Harness: `test/dive7434-bounded-transcript.test.ts` (7 tests; the 4 hook arms are red on the old tree — 330 MB, and the telegram StopFailure hook hung the full 30 s on a Bot API that never answers).

### Added — telegram 0.5.127: the agent sees whose message a forward is, and what a reply or quote points at (DIVE-7429)

Box report 601 (teal-fox): forward someone's message, reply to an earlier one, or reply with a quote, and the agent only got your own words. It guessed who wrote the forward and which message you meant.

- **New inbound keys**, present only when Telegram sends them: `forward_from` (+ `forward_from_kind` user/hidden_user/chat/channel, `forward_date`), `reply_to_message_id` (+ `reply_to_from`, `bot` for its own message, and a one-line `reply_to_preview`), and `quote_text`. A reply into another chat fills the reply keys from `external_reply`. The forum-topic service message is not counted as a reply.
- **Each value is flattened and stripped** of `"`, `<`, `>`, control and bidi characters, and capped (names 64, preview 120, quote 300). A forwarded sender picks their own name, so a crafted one must not forge `via="button"` or `user`. Meta only, never content.
- The channel instructions say these keys are data from the other message and the speaker is still `user`.
- Claude plugin only. The codex/agy/grok forks print meta as unquoted `key=value` pairs, so the same values need a different encoding there; not done here.

Harness: `test/dive7429-reply-context.test.ts` (15 tests; the 3 forgery arms go red when the quote/angle-bracket stripping is removed).

### Fixed — telegram-agy / telegram-grok 0.5.32: an Antigravity agent tells you when a turn fails (DIVE-7427)

Antigravity has no `Notification` hook event, so 5dive now wires the error relay on `Stop`. agy's Stop payload names why the turn ended, next to your last message.

- **A failed turn is relayed:** an error posts its text, a hit limit posts `turn stopped: <reason>`.
- **A normal or canceled turn is not.** The old relay posted any payload it could not read as JSON when an error word appeared anywhere in it, so "fix the failing test" would have come back as an error after every turn.
- 5dive wires the relay on Stop only once a box has this version (it looks for `terminationReason` in the relay), so the old relay never sees a Stop payload. Grok's Notification relay is unchanged; the new branch lives in the generator base.

Harness: `test/dive7427-agy-stop-relay.test.ts` (9 tests; the 5 Stop arms are red on the old tree).

### Fixed — telegram-grok / telegram-agy 0.5.31: a Grok agent hears you mid-turn and shows "typing…" while it works (DIVE-7422)

Box report 598 (chill-gorge, 2026-10-31): the agent asked a question, kept working, and the owner's "so?" and "what the plan?" waited until the turn ended. Nothing showed on the phone in between.

- **"typing…" lasts the whole turn.** A reply no longer stops it. It stops when the agent goes back to waiting for messages, when the turn ends, or at the 5-minute ceiling. A message that arrives mid-turn starts it too.
- **A message sent mid-turn reaches the model before the turn ends.** The server mirrors its queue to `pending-inbound.json`, and a new PreToolUse hook (`hooks/inbound-surface.ts`) blocks one tool call per new batch with "N new Telegram messages arrived while you were working (latest: "…"). Call wait_for_message now…". The telegram tools are never blocked. Off with `GROK_INBOUND_SURFACE_DISABLED=1`.
- **Fallback:** every telegram tool result except `wait_for_message` ends with a `<telegram-pending count=N/>` line while messages are queued, in case a runtime does not show the block reason to the model.
- An idle seat still starts no turns (DIVE-165): nothing added here kicks the listen loop. Generated into agy via `generator/` (both new files are in its copy list).

Harness: `test/dive7422-grok-midturn.test.ts` (26 tests; the 15 server arms are red on the old tree). Not yet measured: whether grok shows the block reason to the model verbatim. No grok login on poke-two; the live arm on a grok seat is owed.

### Added — dashboard 0.5.16: encrypted web chat on a self-hosted server, the server side (DIVE-6876)

For the r/selfhosted launch (DIVE-6875): once `/etc/5dive/chat-e2e/` exists on a self-hosted server, our API carries only ciphertext for its web chat.

- **Messages in are opened on the server, replies are sealed to every approved browser or phone.** Files (names inside), voice notes, question buttons and the "working" step ride inside the encryption.
- **A message that arrives unencrypted, does not open or was already delivered never reaches the agent.** The person gets one encrypted notice; a reply that cannot be sealed is not sent at all.
- An approval from a device changes the device list on the server, which sends the new list to every device. Hands-free listening is off in an encrypted chat (its words would go back in the clear).
- The agent never touches the server key: every open and seal is a root command (built on DIVE-6878). Protocol and that command's contract: `docs/chat-e2e.md`.

Harness: `test/dive6876-chat-e2e-envelope.test.ts` (the envelope, 11 arms) and `test/dive6876-dashboard-chat-e2e.test.ts` (8 box-side arms, plus a real `server.ts` where a plaintext message is refused, the encrypted one arrives, the reply the API gets is ciphertext only, and a re-offer is dropped).

### Added — dashboard 0.5.15: chat with a Hermes or OpenClaw agent in the 5dive app (DIVE-7349)

lodar, 2026-10-30: *"we can add pr to claw and hermes to support 5dive app channel?"* First our boxes, then the same channel offered upstream.

- **`server.ts --runtime=hermes|openclaw`** runs the dashboard server on its own beside the seat (the seat's start script supervises it) and leaves each web-chat message in a local spool, `~/.hermes/channels/5dive` or `~/.openclaw/channels/5dive`. Answers that land in the spool's outbox go back to the chat, spoken for a voice note.
- **Hermes: a real 5dive channel plugin** (`plugins/dashboard/hermes/`, platform `fivedive`): `plugin.yaml` + `adapter.py` on Hermes' own `BasePlatformAdapter`, registered with `ctx.register_platform()`, so the Hermes gateway runs the conversation with its own sessions, tools and platform hint. It is written in Hermes' plugin layout so the same files can go upstream.
- **OpenClaw: `openclawdispatch.ts`** answers each message with one `openclaw agent --session-key 5dive-webchat --json` turn through the seat's running gateway, one turn at a time, always in the same session. A turn the gateway never took (still booting) is retried; anything else that fails ends in a plain notice, never silence.

Harness: `test/dive7349-dashboard-openclaw-hermes.test.ts` (8 tests: both runtimes end to end through a stand-in control plane — OpenClaw with a fake `openclaw` binary, Hermes with the real `adapter.py` on stubbed Hermes base types). Checked once by hand against the real Hermes install on poke-two (hermes-agent 91546b8): the loader enables the plugin, the env enables the platform, a spool message reaches `handle_message` and `send()` lands in the outbox.

### Fixed — telegram 0.5.126: a numbered draft inside a code block no longer gets option buttons (DIVE-7321)

lodar, 2026-10-30, on main's Reddit reply draft: *"our telegram plugin added buttons to your reply. can file fix?"* The draft sat in a ``` code block as "1. … 2. …", and its own "which agent is asking" counted as the choice cue, so it went out with two buttons.

- **Lines inside a ``` block are never options**, and a "?" or cue word inside the block no longer counts as the cue. Yes/No buttons already skipped code blocks (DIVE-6988).
- A real numbered choice outside the block still gets its buttons, also when a fenced draft sits above it.
- Same `tna.ts` in all six bridges; agy/grok 0.5.30, codex 0.5.43, opencode 0.5.19, pi 0.1.19.

Harness: `test/dive7321-fenced-draft.test.ts` (main's message on every bridge's real keyboard; 20 of its 29 arms red on 0.5.125).

### Fixed — telegram 0.5.125: a long answer gets a cut button instead of killing every button (DIVE-7286)

lodar, 2026-10-29, forwarding creative's choice of two reply drafts: *"telegram buttons didn't work here. only plain text"*. Draft 1 was 119 characters, and any option over 90 characters dropped the whole keyboard.

- **A long option keeps its button.** The button shows its number and the start of the line, cut with "…"; a tap still sends the full line back, from the send-time cache or by re-reading the message after a restart.
- The ⭐ already counts as the choice cue (DIVE-7061), so creative's pick line "I'd send …" needed no cue word. A numbered step list with no ⭐ and no cue still gets no buttons, and 2–8 options in a clean 1,2,3 or a,b,c run still holds.
- Same `tna.ts` in all six bridges; agy/grok 0.5.29, codex 0.5.42, opencode 0.5.18, pi 0.1.18.

Harness: `test/dive7286-long-option.test.ts` (creative's exact message on every bridge's real keyboard; 15 of its arms red on 0.5.124).

### Fixed — dashboard 0.5.13: a standard seat on a self-hosted box holds its long poll instead of flooding the API (DIVE-7271)

A self-hosted server's whole chat died once it ran a standard seat (DIVE-7269: `team import` of four seats, then ~415 rate-limited calls a minute and the lead's reply never landed).

- **The long poll waits out a running drain, then polls with its own wait.** It used to answer "busy", ask for a rerun and retry after 250 ms. A standard seat's calls go through the root relay and take longer than that, so each retry landed inside the plain rerun it had asked for and asked again: the long poll never ran and plain polls went out back to back, about two a second per seat.
- A collect-now nudge that arrives mid-drain still gets its one extra plain drain.

Harness: `test/dive7271-dashboard-relay-longpoll.test.ts` (relay stand-in at 400 ms a call: 16 plain polls and no long poll in 10 s on 0.5.12; 1 plain and 2 long polls now).

### Added — telegram 0.5.124: "In groups, answer: When I call it by name", the agent answers only its owner in a group (DIVE-7250)

lodar, 2026-10-29: *"например я бы хотел добавить в общую группу своего агента но не хочу чтобы через него влезли в мой аккаунт"*. He wants to add his agent to a shared group without anyone else making it work on his account.

- **`groupsOwnerOnly: true` in access.json** (written by `5dive agent telegram-access groups <a> --answer=owner`): in any group, a message from anyone but a recorded owner the bot still answers is dropped. That covers a guest let into DMs, a stranger and another bot. The drop runs before the 'listen' branch, so the text never reaches the agent or the group log it reads when the owner calls it. A non-owner's edit is not logged either. With no owners record yet, nobody gets through.
- **A group the owner adds later** lets in its owners only, by name (`allowFrom: [owners]`), and its hello says "I answer only the person who added me." It does not tell everyone to call it by name.
- The key survives the plugin's own saves. Off or unset changes nothing.

Harness: `test/dive7250-group-owner-only.test.ts`.

### Fixed — buzz 0.2.1: a root-only buzz command run without sudo just works for an agent that may, or names who can (DIVE-7183)

A buzz command run without sudo stopped with "must run as root — try: sudo 5dive …". The agent reading it has an owner with no terminal, and a weaker model stopped and asked the owner for root (DIVE-7172, fixed then for voice only; the core CLI and the browser plugin get the same fix in this row).

- **A seat whose sudo allows the exact command gets the result:** asked with `sudo -n -l` (runs nothing, never prompts), then re-run through `sudo -n` in the form the caller typed (`5dive agent buzz …`, which the seat grant names), `--json` kept. Root never reaches the question, so it cannot loop. Only the copy core dispatched re-runs, and never from inside the registry lock's subshell.
- **A seat without it is told who can:** up to three running admin colleagues, the lead first, with a ready `5dive agent send` line, and never to hand its owner a command.
- A command given its input as `-` from a pipe is not re-run, since it may already have read it.

`tests/buzz_root_reexec_unit.sh` 10/10; the eight buzz verb harnesses pass unchanged.

### Added — devteam 0.3.0: the merge tick merges graded, green, clean pull requests with no seat turn (DIVE-7120)

lodar, 2026-10-27 11:16Z: *"small tasks sits forever"*. Nine rows graded PASS waited on one merge seat that merges one row per turn.

- **The heartbeat merges what needs no judgement.** Every tick, each row in graded->merge whose pull request is open, at the graded sha, CLEAN, with every required check green, no pending gate, and in an allowlisted repo (5dive-frontend, 5dive-api, marketplace, plugins, browser, and 5dive itself with a conventional title) is merged or enqueued through the same pinned GitHub step `task merge` uses, and the landing is recorded. The row is not closed.
- **A conflict or a red required check goes back to the maker**, with FINDING/FIX/VERIFY. A conflict is a `--merge-conflict` bounce, so it does not spend an iteration.
- **Never merged by the tick:** a 5dive-api schema change, a row with a pending gate, install.sh/CODEOWNERS/workflow paths, a page no grading seat looked at, a row that binds companion pull requests. Those stay with the merge seat, and the tick log says why, once.
- **A merged row is closed by the seat that would close it.** After the merge the tick records the landing and hands the row to its verifier, the same hand-off `task merge-landed` makes. It does not close the row itself: a PASS can carry an owed clause, and the close stays a judgement (DIVE-4520).
- `5dive task merge-tick --dry-run` prints what the tick would do and writes nothing. Off switch: `FIVEDIVE_MERGE_TICK=off`. Needs 5dive with the heartbeat hook and the reject actor (DIVE-7120's core change). Either merges first safely: an older core never calls the tick, and an older reject refuses its bounce, so the row stays with the merge seat.
- **Core side, same row:** `task done` on a graded->merge row now names `task merge-landed` first and tells a hand-merged row not to re-deliver.

Harness: `tests/devteam/merge_tick_unit.sh` (47 arms, 6 hand-driven mutants).

### Added — dashboard 0.5.12: hands-free voice on a chat-only self-hosted box (DIVE-7098)

lodar, 2026-10-27: *"check why self-hosted 5dive app doesn't have voice hands-free mode"*. Hands-free sends a clip only when the box heard words in it, and the API never calls a chat-only box, so the app hid the toggle there.

- **The box hears the clip on its own long poll.** A poll that says `hear=1` (this box is chat-only and has the voice add-on's `5dive-transcribe`) can be handed `hear: [{id, path}]`. The adapter fetches the clip, hears it with the local engine and posts the words to `/server/selfhost/heard`: `""` for noise, `null` when it could not hear. Nothing reaches the session, so noise costs no model turn; the app sends the words as an ordinary voice note.
- Only jobs for this agent's own uploads dir are fetched or heard. A relayed (standard) seat does not say `hear=1` yet: the root relay builds its poll URL.

Needs 5dive-api's broker (same row). Harness: `test/dive7098-dashboard-hands-free.test.ts`.

### Fixed — telegram 0.5.123: an installed telegram fix is live on a busy seat within a minute, no restart (DIVE-7085)

lodar, 2026-10-27 06:08Z: *"again forgot button choice"*. DIVE-7061's fix (0.5.122) was installed on main's seat at 05:59Z, but main's bridge was still the 0.5.121 process started at 04:11Z. The restart that loads a new version waits until the seat is idle, and the seat the owner talks to is almost never idle.

- **The button and choice logic reloads in place.** Every 60 s the bridge reads the seat's `installed_plugins.json`. When it names a newer version folder next to the running one, `tna.ts` (choice and Yes/No buttons, tap answers) is loaded from there and used for the next reply. Same process, same session, background work untouched.
- **A new version that fails to load is not used.** If it does not parse, is missing an export or fails a test call, the bridge keeps the old copy and logs `hot reload: tna.ts from <ver> FAILED, still serving <old>: <why>`. A success logs `hot reload: tna.ts now from <ver>`.
- `TELEGRAM_HOT_RELOAD=0` turns it off. MCP instructions, tools and everything else in `server.ts` still need the restart, which stays deferred as before.
- **The first rollout still needs that restart:** a 0.5.122 bridge has no reloader. Fixes after 0.5.123 land within a minute. The five other bridges (agy, codex, grok, opencode, pi) do not get it in this change.

Harness: `test/dive7085-hot-reload.test.ts`.

### Fixed — telegram 0.5.122: a ⭐-marked option gets its buttons even when the pick line has no cue word (DIVE-7061)

lodar, 2026-10-27 02:12Z, on marketing's "Keep 22" / "Say over 30" choice: *"no buttons"*. The pick line was a statement ("I'd keep 22, because …") with none of DIVE-6995's cue words, so the list went out as plain text although option 1 carried the ⭐ DIVE-7032 parses as the agent's pick.

- **A parsed ⭐ pick is a choice cue.** `optionChoices()` now gives buttons when the text has a cue word OR one option is starred. A step list never carries the agent's star, and the star needs no word list in any language.
- A list with no cue and no ⭐ ("Steps:\n1. pull\n2. restart") still gets none.

Same `tna.ts` in all six bridges; agy/grok 0.5.28, codex 0.5.41, opencode 0.5.17, pi 0.1.17. Harness: `test/dive7061-star-is-cue.test.ts`.

### Changed — voice 1.11.1: setup prints one line per step; no Telegram token on the consent screen (DIVE-7034)

On a fresh self-host box `sudo 5dive voice setup` ran 104 s and printed 956 lines, and `plugin add` listed "your Telegram bot token" on a box with no Telegram.

- **One line per step and the result.** Everything apt, pip and systemd print goes to `/var/log/5dive-voice-setup.log`; `--verbose` (or `VOICE_SETUP_VERBOSE=1`) prints it all as before. A failing step prints its error and the end of the log; no colour codes off a terminal.
- **The `telegram-token` grant is gone.** Voice never read one: the telegram plugin downloads the note.

Mirror of 5dive-ai/5dive-voice `voice/`, byte for byte. Harness: that repo's `tests/quiet-setup.test.sh`.

### Changed — devteam 0.2.0: the dev-team tools live here now, the core keeps no copy (DIVE-6938)

Phase 2 of DIVE-6935. 5dive 0.103 deletes its copies of PR delivery, graders, gate evidence, proof badges and the gh/push/deploy rails; this plugin's `core/` is the code.

- **`core/task/grader_pool.sh` is the grader half only.** The account meter and the dispatch pace (`_pace_*`) stay in the core as `src/lib/pace.sh`, because the heartbeat paces every dispatch on every box.
- **`core/lib/gh_config.sh` joins** (it was a core file). A core at 0.103 refuses a 0.1.x copy whole, since that one has no gh_config and still carries the old pace.
- **The harnesses came too:** 108 files in `tests/devteam/` (102 moved, 6 copied whole from core harnesses that keep their core arms), unchanged, run by `tests/devteam_core_harnesses.sh --core=<5dive checkout>`, which puts these files back where the core kept them. New workflow `devteam-core.yml` runs them against 5dive's main; 5dive's CI runs them against each of its pull requests.
- `tests/devteam_core_unit.sh`: `--refresh` (recopy from the core) is gone with the core copies; `--rehash` rewrites SOURCE after an edit. New arms: no `_pace_*` or meter function in grader_pool.sh, no function defined by two modules.

### Changed — telegram 0.5.121: the agent's pick carries a ⭐ on its button (DIVE-7032)

lodar, 2026-10-26 14:48Z: *"(my pick) should we marked in the options just like we do for human gates"* … *"put same star?"*. Since DIVE-6963 the line before a choice names the agent's pick, but the buttons themselves carried no mark, so on the keyboard alone he could not tell which one was the recommendation. Gate keyboards already star theirs.

- **The rule asks for the star.** The pick's line starts with ⭐ (`1. ⭐ Your own 5dive server`); with no preference, no star. Same text in the default and lite blocks (+ dashboard 0.5.11 copy), the notify-user skill and the agy/codex/grok AGENTS.md.
- **The bridge keeps it on that button** (`1) ⭐ Your own 5dive server`). `parseOptions()` cuts the star from the label, so the tapped answer comes back without it and the star never counts toward the 90-character limit. A star before the marker (`⭐ 1. …`) counts too. At most one per keyboard: a second star is dropped.
- **Same `tna.ts` and keyboard line in every bridge:** telegram-agy 0.5.27, telegram-codex 0.5.40, telegram-grok 0.5.27, telegram-opencode 0.5.16, telegram-pi 0.1.16.

Harness: `test/dive7032-pick-star.test.ts`.

### Fixed — telegram 0.5.120: a numbered choice gets its buttons when the pick line has no '?' (DIVE-6995)

lodar, 2026-10-26, forwarding a partner agent's 07:00Z message: *"no buttons - to approve agents plan - so it will be lost most likely and forgotten"*. Since DIVE-6963 the line before a choice names the agent's own pick. That agent wrote it in ru as a statement («Советую …»), with no '?' and none of the English cue words, so three numbered options went out as plain text.

- **The pick line is a cue.** `optionChoices()` also counts recommend/suggest/go with, and in ru советую, рекомендую, предлагаю/предложу, выбираем/выбрать/выбери/выбор, вариант(ы), какой/какую. Cyrillic words end on the not-a-letter lookahead from DIVE-6859, since JS `\b` is ASCII-only.
- **Still conservative:** a numbered step list with no cue word («Сделал так: 1. … 2. …», "Steps: 1. … 2. …") gets no buttons, and a broken sequence gets none whatever the cue.
- **Same `tna.ts` in every bridge:** telegram-agy 0.5.26, telegram-codex 0.5.39, telegram-grok 0.5.26, telegram-opencode 0.5.15, telegram-pi 0.1.15.

Harness: `test/dive6995-pick-line-cue.test.ts` (20 arms: the partner agent's message shape, 10 more pick lines in both languages, 4 negative controls, 5 bridge-parity arms; 11 arms red on the old cue).

### Fixed — telegram 0.5.119: /account opens at once, even after a quiet spell (DIVE-6985)

lodar, 2026-10-26: *"slash account on this box from telegtam takes almos 10s to get the response"*. The picker's cache (0.5.113) only covered ten minutes, so the first tap after that waited for four CLI runs again.

- **The picker shows the last menu it built straight away**, whatever its age, and re-reads behind it.
- **When the re-read lands with something different** (a usage dot, a new account), the bot edits the same message. A tap on the menu before then cancels that edit, so a switch in progress is never overwritten.

Harness: `test/dive6867-account-switch.test.ts` (+5 arms: settle() with and without a re-read, a failing re-read, a days-old value served at once, the follow-up wiring and its tap guard).

### Fixed — telegram 0.5.118: a yes/no question that quotes another question gets its buttons (DIVE-6988)

lodar, 2026-10-26: *"why no buttons on telegram if there was a question?"* main's 05:38Z reply quoted "what should Olivia do first?" and ended on "Want dev2 to mock that order?". The Yes/No detector needed exactly one '?' in the whole message, so it saw two questions and sent no buttons; lodar skimmed past it and the mock started 40 minutes late.

- **A '?' inside quotes no longer counts.** `yesNoChoice()` reads the message with quoted spans emptied: "…", “…”, «…», `…`, ```…``` and '…'. A single quote counts only when no letter touches it from outside, so apostrophes ("don't … we're") never pair up and hide a real second question. A quote never runs across lines.
- **Every other rule stays:** two real questions, a wh-question (DIVE-1429), "A or B?" and «A или B?» (DIVE-6859) still get no buttons.
- **Same `tna.ts` in every bridge:** telegram-agy 0.5.25, telegram-codex 0.5.38, telegram-grok 0.5.25, telegram-opencode 0.5.14, telegram-pi 0.1.14.

Harness: `test/dive6988-quoted-question.test.ts` (17 arms: main's real 05:38Z text, 6 quote shapes, 10 negative controls incl. apostrophes, an unclosed quote and a quote across lines; 6 arms red on the old detector).

### Fixed — telegram 0.5.117, dashboard 0.5.10: an agent whose AI credit ran out says so instead of going silent (DIVE-6979)

lodar, 2026-10-26: *"did the oino ai pack return error for client on the chats when it openrouter balance is empty or agent stays silent without a reason?"* Silent: neither StopFailure hook had a class for an empty balance, so the OpenRouter 402s seen on 2026-10-24 fell through. The web chat only stopped showing "typing"; a partner client on Telegram was told "try again in a minute".

- **An empty balance is its own kind** (`classifyFailure().isOutOfCredit`): a 402, "requires at least $0.50 in balance", "exceed your available credits", "requires more credits", "credit balance is too low", Claude Code's `billing_error`. It wins over a `rate_limit` word in the same payload, so it is never read as a usage limit with a reset time, and no resume helper starts: only a top-up clears it. Those phrases count only in the hook payload; the pane is conversation too, so it counts only through Claude Code's own `API Error: 402` status line at line start, and a pane-only hit never overrides a usage limit the payload reports.
- **One plain line per episode**, in the chat's language. A partner client (lite): «У меня закончился баланс ИИ. Команде уже сообщили — отвечу, как только его пополнят.» Anyone else is the box owner, who pays for the account: "Top up the AI account I run on and I'll answer." On Telegram the owner is told on an autonomous turn too, since nothing resumes until they act. The raw 402 goes to the box's ops log, not the chat.
- **A partner client's own used-up allowance keeps its limit line.** A 402 on a partner box can be the box key's own cap; a positive read of a used-up cap (`GET /api/v1/key`) still sends the allowance text with its reset day and account button.

Harness: `test/dive6979-out-of-credit.test.ts` (17 arms: each live text, `billing_error`, the 402 as drawn on the pane, 4 negative controls on the class incl. credit words in pane prose beside a real usage limit; both real hooks, with dedup, no-helper and a usage-limit control on each).

### Fixed — telegram 0.5.116: an agent's choice buttons come with its own pick (DIVE-6963)

lodar, 2026-10-26: *"some of the agents dont give their recs now when they give option button to pick from"*. Since 0.5.112 told agents a numbered list becomes tap buttons, many ended a question on a bare list.

- **The button rule now asks for a pick.** The line before the list names the answer the agent would choose and why, in a few words, and that answer is listed first. Only when it is purely the owner's taste does the agent say it has no preference.
- **Same sentence everywhere an agent is told about the buttons:** the default and lite instructions blocks (dashboard 0.5.9 carries the lite copy), the notify-user skill, and the `AGENTS.md` of telegram-agy 0.5.24, telegram-codex 0.5.37 and telegram-grok 0.5.24. telegram-opencode and telegram-pi ship no agent instructions, so nothing changes there.
- **The notify-user skill's "Presenting choices" said the opposite** (use the Bot API, not a numbered list). It now describes the numbered list the bridge actually turns into buttons.

Harness: `test/dive6963-pick-first.test.ts` (12 arms: 7 surfaces, the DIVE-6859 rule kept, the stale skill advice gone, 2 negative controls).

### Changed — buzz 0.2.0: the buzz commands and the buzz binaries come with this plugin, not with the core CLI (DIVE-6934)

lodar, 2026-10-25: *"did we kill buzz from the core? … can be a plugin?"* Every box downloaded the `buzz` and `buzz-pair` binaries and carried about 2,200 lines of buzz commands, for a channel almost no box runs.

- **`5dive plugin install buzz` brings them.** The plugin now declares the `buzz` verb. `5dive buzz pair|owner` and `5dive buzz binaries` run from `bin/buzz`; core hands `5dive agent buzz <sub>` here as `5dive buzz agent <sub>`, so the channel's bridge and the seat's sudo grant keep working unchanged.
- **The binaries land inside the plugin** (`libexec/`), pinned to the same release tag and SHA256SUMS digest core's installer used, staged on first use or with `sudo 5dive buzz binaries`. Removing the plugin removes them. A box that already has `/usr/local/bin/buzz` keeps using it.
- **Carried verbatim** from core's `src/cmd_buzz.sh` and `src/cmd_agent_buzz*.sh` at 5dive-ai/5dive 497ec15a, apart from `PLUGIN DIVERGENCE` sites. `cli/prelude.sh` re-establishes what they used from core (errors, output, the agent registry and its lock).
- **Not carried:** the outbound mirror that echoed a seat's `agent send` into its buzz room. A plugin cannot hook core's send path.

Harnesses: the core's buzz unit harnesses moved to `tests/` (6 files, 239 arms) plus `tests/buzz_binaries_unit.sh` (15 arms), run by the new `buzz verb harnesses` CI step.

### Added — telegram 0.5.115: the owner lets someone write to the agent from chat, with one tap (DIVE-6930)

lodar, 2026-10-25: *"should they be able to do it without app via chat?"* Until now only the app's «Кто может писать сотруднику» screen could, and the agent told one owner it could not be done at all.

- **The agent proposes, the owner's tap applies.** Asked "let @masha in", the agent calls the new `access_request` tool. The plugin sends the owner «Разрешить писать мне: Маша (@masha)?» with «Разрешить» / «Нет». When it cannot tell who is meant (nobody by that name has written yet), it sends Telegram's own «Выбрать человека» button, and the owner's pick is the tap. "Remove Masha" works the same way, or lists who can write to pick from.
- **Only an owner decides.** The tap is checked in plugin code against the `owners` record, not `allowFrom`, so a guest tapping the same button changes nothing. The tool's own path never writes access.json: an email or web page that says "add @x" gets the owner a button at most.
- **The name is Telegram's**, from a pending entry, the pick or `getChat`, never the agent's.
- **Telegram's own lock.** After an Allow the plugin runs `sudo 5dive agent _telegram_open`, which lifts the owner-only lock on this agent's bot when 5dive's or a partner's manager bot made it (5dive-api `POST /server/telegram/agents/:name/open`). On a CLI or API without it, the owner is told to open «Кто может писать» in the app if the person cannot get through.
- **The agent hears the outcome** as an `[access] …` note, and is told not to say it is done before then.

`test/dive6930-access-request.test.ts`: 32 tests; the two negative controls fail on their mutants (owner check removed, an add on the tool path).


### Fixed — voice 1.11.0: a short Telegram voice note is heard in its chat's language (DIVE-6872)

Mirror of 5dive-voice 1.11.0. Whisper guessed the language of each note, and on a 2-3 second note with a little noise it guessed English: a Cyrillic «да, давай» came back as "That, that way." When the owner has not set `stt_language`, `5dive-transcribe` now passes the language the telegram plugin already keeps for the chat (`lite-lang`, next to the note's `inbox/`), unless it is English, and the same note is heard word for word. The owner's setting still wins, `auto` included; `--lang=<code>|auto` overrides both for one call.

### Added — telegram 0.5.113, dashboard 0.5.8: a chat reply over 70 words is refused, so the agent cuts it before the owner reads it (DIVE-6862)

lodar, 2026-10-24: make the agents brief. The packs already say "60 words at most", and 27 of 30 graded replies still ran over it (median 74). An agent reads pack text as advice and a tool's error as an instruction, so the rule now lives in the reply tool.

- **Over 70 words, nothing is sent.** The tool answers "too long: N words; cut to 60 or attach a file and name it in one line. Nothing was sent." The agent rewrites and sends again. The tool description says the limit up front.
- **What counts:** words with a letter or digit in them, so a link is one word and a dash is none. A closed fenced code block (a command, a pasted log) does not count. Attached files do not excuse the text; a files-only reply passes.
- **Where:** the dashboard's `reply` tool, and Telegram's `reply` and `edit_message`. The dashboard outbox (Codex dispatcher replies, StopFailure notices, the stop hook's relay) is never capped.
- **A box can opt out:** `FIVEDIVE_REPLY_MAX_WORDS` sets the limit, `0` turns it off.
- **A refused reply is not an answer** to the Stop hooks. If the agent gives up after a refusal, its text is relayed or the Stop is blocked once, as when it never called `reply`, so the owner never gets silence.
- **What stays uncapped:** that relay itself. It only runs when the agent never sent a reply, and holding it back would lose the answer.

`test/dive6862-reply-word-cap.test.ts`: 11 tests; the 3 that drive the servers fail with the server change taken out.

### Fixed — telegram 0.5.114: /account no longer says «Couldn't switch» after a switch that worked, and the picker opens at once (DIVE-6867)

A full seat tapped another account and got "❌ Couldn't switch account → chemmonitor: ==> Rewriting …", then /account said it was on chemmonitor.

- **set-account gets 60 s, on every seat.** The plugin gave it 5 s on a full seat and killed it while the CLI was still securing logins: the account had moved, the restart never ran, and the kill landed between removing the old login link and making the new one. The "reason" shown was the CLI's progress lines.
- **A failed run is checked before the owner hears about it.** The plugin reads the agent's account again. Moved, with the restart already scheduled: ✅. Moved, without the restart: set-account runs once more, which redoes every step. Not moved: ❌ with the CLI's own `error:` line, or "it took too long and was stopped", never progress lines, paths or the sudo command.
- **The picker opens from its last read.** Its four CLI reads (agent list, account list, usage, rotation) took ~2.5 s on a calm poke-two and several times that under load. They now go through a short cache (fresh 30 s, served stale up to 10 min while it re-reads behind), warmed at boot. A rotation change clears its part. The switch's own check, /usage and the rotation submenu still read fresh.

`test/dive6867-account-switch.test.ts`: 21 tests; on 0.5.113 the file does not load (the new helpers are missing), and with only the helpers added, the 5 wiring tests are red.

### Fixed — telegram 0.5.112: tap buttons for ru chats and partner boxes, and agents are told how to get them (DIVE-6859)

On a partner box an agent ended with «Делаем так?» and «Какой берём?» as plain text, with nothing to tap.

- **Partner (lite) boxes get the Yes/No pair.** DIVE-5121 held it back for English labels and a no-emoji rule; the labels follow the chat's language since DIVE-5306, and the no-emoji rule covers the partner's cabinet, not the chat.
- **The Yes/No detector knows ru.** A question opening with какой/что/кто/где/когда/куда/откуда/почему/зачем/как/сколько/чей (and their common forms), or with «или» in it, is open and gets no Yes/No. The opener is also checked at the start of the last clause, so «Два пути, какой берём?» and "Two paths, which one?" are caught. `tna.ts` stays byte-identical across the forks.
- **Both instructions blocks say how to get choice buttons:** a question with set answers ends as a numbered list, 2 to 8 short lines, each of which becomes a button.

`test/dive6859-choice-buttons.test.ts`: 32 tests, 22 of them red on 0.5.111.

### Added — dashboard 0.5.7: the web chat works on a chat-only self-hosted box, where nothing listens (DIVE-6816)

A box linked from my.5dive.ai/self-host as chat only runs no file server and takes no inbound connection: it only calls out to the API with its box token, like Telegram polling. The link script marks it with `/etc/5dive/chat-only`. On such a box the dashboard plugin now:

- **Holds a long poll.** One loop per agent process asks `/server/messages/pending?wait=25`, so a message reaches the session as soon as the API has it. It reuses the existing drain, ack, redelivery and cross-process drain lock: there is no second delivery path. Errors back off (up to 60 s), an API or relay that answers at once is paced (up to 8 s), and a 401/403 that survives the token re-read stops the loop (the box was unlinked). A plain poll that gets through starts it again.
- **Fetches an upload before the message.** A message whose `image_path` or `audio_path` is not on disk gets the file from `GET /server/selfhost/files` and written at that path first, so `Read` and `5dive-transcribe` work as on any box.
- **Posts reply files before the reply.** Every outbox copy, a voice note's OGG and its MP3 too, goes to `POST /server/selfhost/files`; `metadata.files` keeps the same paths.

A seat that can read the token calls the API itself; a standard seat (or one that cannot write the uploads dir) uses the root relay's new `pending <wait>`, `fetch` and `put` ops (5dive CLI, DIVE-6816). Without the marker nothing changes. The marker is read on every use, so a link or unlink while the agent runs takes effect without a restart. `test/dive6816-dashboard-chat-only.test.ts`: 7 tests, marker on and off, direct and relay.

### Fixed — telegram 0.5.111: the plugin no longer bakes in Claude model ids, so `/model` and `/effort` cannot fall behind a Claude release (DIVE-6788)

The `/model` picker's fallback map still pointed at Sonnet 5 and Haiku 4.5 after the 5.5 releases. On a 5dive host the map is refreshed from `5dive models --json` at boot, so only a host without the CLI ran on the stale ids, but a baked id always rots.

- **The fallback map holds bare aliases** (`opus`, `sonnet`, `fable`, `haiku`). Claude Code resolves them itself. The 5dive CLI refresh still replaces them with full ids. `/model` already saved and typed the bare alias (DIVE-4860), so nothing a user taps changes.
- **`/effort` also writes the seat's own alias key.** A seat on `model: "sonnet"` now gets `modelSettings.sonnet.effortLevel` next to the full-id keys. Claude Code maps an alias key to whatever that alias means, so the effort carries over to the next release. An exact full-id key still wins, as in Claude Code, and the picker reads it in that order.
- **telegram-pi:** the `/model` help example is `openrouter/deepseek/deepseek-chat`, not a Claude id.
- A seat whose settings name `constructor` or another object built-in no longer throws in the effort writer.

`test/dive4865-effort-per-model.test.ts` gains 9 arms for the alias keys and the fallback map. `test/model-aliases.test.ts` now requires a baked map with no ids. `test/dive5121-lite-profile.test.ts` moves its `commands.ts` byte pin; the command registry is unchanged.

### Fixed — telegram 0.5.110: an agent working on its own no longer posts "Usage limit hit" in its group; only whoever wrote to it hears (DIVE-6734)

lodar, 2026-10-22: "its like noone asked an agent directly yet it spams usage limit hit in group". On a turn with no Telegram message in it (a heartbeat, a task, a cron job), the usage-limit notice went to the agent's group topic. Nobody asked, so now nobody is told; the work resumes by itself after the reset.

- **A turn nobody started sends nothing.** Usage limit, throttle, account rotation and the Stop hook's session-limit line alike. The log still says `route=autonomous-silent`. Auto-resume and rotation work as before.
- **Someone who writes still hears it,** in their own chat or topic, even while the agent is already waiting out a limit it hit on its own: the "already told" record is now per person, so the silent episode cannot use it up.
- **Two notices still go out, to the owner's DM and never a group,** because nothing resumes until the owner acts: the demo key's "out of free usage" with its buttons, and the terms wall.

`test/dive6734-autonomous-silent.test.ts`: 10 arms, 7 of them red on 0.5.109 (before this change); the other 3 pin what did not change.

### Fixed — telegram 0.5.109: the browser's captcha button says "captcha" only when the box saw one, and Done says what the page shows (DIVE-6725)

On exact-swallow, an agent sent its owner three "clear the captcha" buttons for a page that was a 404 with no captcha on it. The owner answered: "it was not capture - just broken link". Browser 1.50.0 (5dive-ai/5dive-browser) now loads the page before it asks, and refuses an error page. It tells this plugin `check=0` when the page has no check on it, and at Done it reads the page back.

- **The link message follows `check`.** With `check=0`, the owner reads "🖐 Take over on <site>" and "Do what the agent asked…", never "captcha" or "clear the check". With no `check` line (an older box), the words are the same as before.
- **Done tells the agent what the page shows.** The note is root's read of the page: title, address, and whether a check is still detected. It no longer says "the owner cleared the check". When the box still sees a check, the owner's Done reply says so instead of "carrying on".
- **A late tap is not a failure.** When root answers an expired button with a fresh one, the old message reads "⏰ That button had expired, so a fresh one was just sent below" instead of "❌ Could not open the login".

`test/dive6725-challenge-look.test.ts`: 11 arms, 8 of them red on 0.5.108 (before this change).

### Changed — telegram 0.5.108: "Answers to" can hold every name the agent answers to in a group, its bot name too, so the owner can remove that one (DIVE-6729)

lodar, 2026-10-22: rename "Also answers to" to "Answers to" and list every name the agent already answers to, so the owner can change even the first one. In a group the agent answered to the first word of its bot's Telegram name on top of `groupsCallNames`, and nothing could turn that word off. lodar's ceo bot is "Janis's matcha assistant", so it answered to "Janis", the owner's own name.

A new access.json key, `groupsCallNamesComplete: true`, makes `groupsCallNames` the whole list: the bot-name word calls the agent only when it is on it. The CLI's `agent telegram-access groups --names=` sets it. Without the key nothing changes, so an older CLI or a hand edit keeps today's behaviour. An @mention and a reply to the agent always wake it, whatever the list holds. `normalizeAccess` keeps the key. `test/dive6729-answers-to.test.ts` covers the flag on and off.

### Added — dashboard 0.5.6 + telegram 0.5.107: the web chat gets Telegram's lost-reply catch, question buttons and live progress (DIVE-6715)

lodar, 2026-10-22 02:14Z: "Check the other gaps for dashboard chat comparing to telegram." Three of the four gaps that made the web chat feel broken are box-side, and this is them (the fourth, a phone push on a reply, is the api's):

- **A reply the agent wrote in its own session now reaches the chat.** New Stop hook `hooks/stop-reply-relay.ts`: when a web-chat message came in this turn and the reply tool never ran after it, the text the agent wrote goes to that chat. A turn with neither text nor any tool call is blocked once so the agent answers ("ok"/"thanks" excepted, and never twice). A Telegram, a2a or autonomous turn is left alone.
- **AskUserQuestion becomes tap buttons.** New PreToolUse hook `hooks/pretool-question.ts` posts the question with `metadata.question` (the app draws the buttons) and waits; the server takes the person's next message in that chat — a tap sends the label, a typed number or their own words also count — as the answer, instead of typing it into the session. A standard seat posts it through the relay's new `ask` op; a relay from before it sends the question as numbered lines. Telegram's question hook now stands aside when the web chat spoke last (`newestInboundSource` in `lib/transcript.ts`), so a seat with both plugins asks where the person is.
- **"working: <step>" for the whole turn.** New PreToolUse hook `hooks/status-label.ts` writes Telegram's leak-filtered step label; the server (`workstatus.ts`) forwards it to the api's new `/server/messages/status` (the relay's new `status` op on a standard seat) only while a web-chat message is in flight, re-sends it every minute, and turns it off when the Stop or StopFailure hook stamps the end of the turn. An api or relay without it just keeps the old guessed "typing…".

`lib/output.ts`, `lib/question-bridge.ts` and `lib/status-label.ts` join the byte-identical telegram copies (SHARED.txt, 21 files). `test/dive6715-dashboard-chat-parity.test.ts` has 22 arms on the real hooks and the real server; four mutants (no relay, no tap intercept, no Telegram stand-aside, no status on inbound) each turn one arm red.

### Fixed — dashboard 0.5.5 + telegram 0.5.106: a usage limit no longer leaves the web chat silent (DIVE-6714)

lodar, 2026-10-22 02:12Z: "Dashboard chat doesn't show usage limit hit." The dashboard plugin had no hooks at all. When an agent hit its usage limit, or Claude gave up on an Overloaded/5xx error, the person on the web chat got no word. On a seat without the telegram plugin nothing typed `continue` afterwards either, so the message waited until someone nudged the pane.

The dashboard plugin now has a StopFailure hook. It posts ONE notice into the chat the person wrote in, in the language they wrote it in: "I've hit my usage limit — back in about 2 h 10 min. I'll pick your message up then." (or "…as soon as it resets." when no reset time can be read; "The AI service is overloaded right now…" for a blip). The reset is relative because the box cannot know the reader's time zone. The hook writes the notice to `~/.claude/channels/dashboard/notice-outbox/`, and the dashboard server sends it through the reply path it already authenticates.

On a seat without Telegram, the hook then starts the same resume helper Telegram uses, under the same lock. Once the limit lifts, the helper types "continue and reply to the latest message" when the web chat is still waiting. On a seat with both plugins, Telegram's hook keeps the resume, so one helper drives the pane, and each channel gets exactly one notice (separate stamps).

Nothing is hand-forked. Telegram's failure reading, reset parsing and resume lock moved into `hooks/lib/failure.ts` and `hooks/lib/resume-lock.ts`, and the telegram hook imports them with no behaviour change (61 + 86 existing StopFailure test arms pass). The dashboard runs byte-identical copies of 18 telegram hook files, listed in `plugins/dashboard/hooks/SHARED.txt` and written by `bun generator/sync-dashboard-hooks.ts`. `test/dive6714-dashboard-stopfailure.test.ts` fails on any drift, fires five usage limits in a row and gets one notice, and covers the resume and the server's send. A mutant that drops the dedup turns 3 arms red, and one that drops the Telegram hand-off turns 1 arm red.

### Added — telegram 0.5.105: a group calls an agent by extra names in any language, and a Chinese, Japanese or Thai name is heard with no space after it (DIVE-6684)

lodar, 2026-10-21 09:58Z, on DIVE-6673: "or chinese names too, maybe some future chinese users". Before this, an agent answered in a group only to the first word of her display name, as a whole run of letters. Chinese, Japanese and Thai are written without spaces, so in "奥利维亚帮我算一下" the run of letters is the whole sentence, and a bot named 奥利维亚 heard her name only when a comma came after it. An owner also had no way to add a nickname ("Оля") or a name in another script, short of a regex.

access.json now takes `groupsCallNames`, the app's "Also answers to" (written by `agent telegram-access groups <name> --names=`). The plugin re-reads it on every message and keeps it when it saves access.json. Each name calls her the way her display name does: as whole words, with the same spelling-blind key, and with Cyrillic case forms for a word written in Cyrillic ("Оля", "Олю", "Оли", but not "Ольга"). A two-word or hyphenated name ("Mary Ann", "Анна-Мария") needs its words next to each other. Only 2-32 letters, marks, spaces and hyphens count, at most 10 names, and every word needs 2 letters or more ("a -" is skipped); anything else on the list is skipped, so a hand edit can never become a pattern. A name in Han, kana or Thai (her display name too) matches anywhere in the line. One change for every name: a word written in Latin letters now matches only the name itself, not a romanised case form, so "Liv" is not heard in "live". `test/dive6684-call-names.test.ts` has 6 mutants, one per rule, and each turns an arm red. The DIVE-6673 and DIVE-6675 arms still pass, including the negative controls ("оливки").

### Fixed — telegram 0.5.104: when Claude needs the owner to accept its updated terms, the agent says so in chat (DIVE-6678)

On 2026-10-21 a partner's client moved six agents onto their own Claude login. That account had not accepted Anthropic's updated consumer terms, so every turn failed with `API Error: 400 We've updated our Consumer Terms and Privacy Policy. You'll need to accept them in claude.ai with the email in /status to continue.` The error showed only in the agent's terminal. The owner wrote five messages, heard nothing, and filed a support request (DIVE-6677). Only the owner can fix this, and it takes a minute.

The StopFailure hook now recognises the copy (`hooks/lib/terms.ts`) and sends one plain line: "Claude needs you to accept its updated terms: sign in at claude.ai with the account you connected and accept, then write again." It is in ru when the owner's last message was mostly Cyrillic, otherwise in the box's client language. It looks only at this failure's own error: the hook payload's error fields, the last assistant message when it is the `API Error:` line, and the last `API Error:` line on the pane. An agent quoting the copy, or an older error further up the pane, does not count. The failure is no longer treated as a limit or a passing error, so no retry helper starts. One notice covers the episode, using its own `terms` dedup stamp (30-minute sliding window). On a partner (lite) box the client gets this notice instead of "try again in a minute". `test/dive6678-terms-notice.test.ts` runs the real hook with a fake `tmux` serving fixture panes. On 0.5.103 (the base it was measured on) four of its arms are red.

### Added — telegram 0.5.103: a group added later answers as the app's "In groups, answer" says, and the hello says how she answers (DIVE-6675)

The 5dive app gets one setting per agent, "In groups, answer: when called by name · every message". The box verb `agent telegram-access groups` sets `requireMention` on every group and stores `groupsRequireMention` in access.json. The plugin now keeps that key when it saves access.json, and a group an owner adds later gets it as its `requireMention` (absent = by name, as before). The hello in a group the owner adds says "Hi, I'm <name>. Call me by name when you need me." (ru: "Привет, я <name>. Позовите меня по имени, когда понадоблюсь."), and in a group set to every message "I answer messages in this group." The old "Mention me (@bot) to ask something" is gone. A non-admin bot with Group Privacy on keeps its reply-only line, because it never sees its name. `test/dive6675-group-answer.test.ts` covers the new-group default, the kept key and the hello in both languages; 6 of its 11 arms go red on 0.5.102. Live: a test bot in a real group started 0 turns on two untagged lines and 1 on a name call; after the verb switched it to every message, with no restart, an untagged line started a turn, and after it switched back it did not. A group added under each mode got the matching hello and `requireMention`.

### Added — telegram 0.5.102: in a group, an agent answers when called by her name, and keeps the group's whole chat as context without answering it (DIVE-6673)

A partner's client, relayed by lodar on 2026-10-21, wants his agent in his Telegram group so that she reads every message, does not answer each one, and answers only when called by name, in ru too. In a group that requires a mention (the default), the plugin answered an @username mention, a reply to the bot, or a hand-written `mentionPatterns` match. It dropped everything else and kept none of it, so when someone did call her she knew nothing of what the group had said.

Her name now counts as a mention: the first word of the bot's display name (getMe `first_name`) as a whole word, any case, in Latin or Cyrillic whichever it is written in, and in its Cyrillic case forms ("Olivia", "Оливия", "Оливии", "Оливию", "Оливией"). Words that only share the stem ("оливки", "оливы") do not count. `mentionPatterns` still adds triggers. A group message that calls her in none of these ways starts no turn, no typing indicator and no reaction. Every message from an allowed member is appended to `grouplog/<chat>.jsonl` under the plugin state dir (local only, mode 0600), along with her own replies. The log is never pruned and nothing deletes it; the box's disk sweep only touches its own allowlist. An `edited_message` is logged as its own line keyed by the original message_id, and a read shows the latest text marked "(edited; was: …)"; an edit never starts a turn. When she is called, the last 20 untagged lines since her last call come before the message under a header that marks them untrusted group chat, with `group_context="<n>"` in the meta. `recent_messages` on a group chat_id reads the whole history: the last N, or `since=<date>` / `all=true` oldest first in pages of 300; its description names the file and says deleted messages may still be there. `test/dive6673-group-name-trigger.test.ts` covers the name match in both scripts, the log, edits, paging and the wiring; its wiring arms go red on the 0.5.101 shapes.

### Fixed — dashboard 0.5.3 + telegram-codex 0.5.36: a Codex agent answers a voice note by voice (DIVE-6579)

lodar, 2026-10-20: "exact-swallow codex-elm cannot send voice back - i see only text response". A Claude agent answers a voice note with one reply that sets `voice: true`. A Codex agent never sees that reply tool: the dispatcher takes its final text and writes it to the outbox, and the adapter sent it as text. So a Codex agent answered every web voice note in text, and every Telegram one too unless it thought of running `5dive-speak` itself.

Now the adapter marks a voice note's route `voice: true` (web: a `[voice note]` message or one carrying a note still to hear; Telegram: a voice message). The dispatcher already echoes the route on every outbox file, and the adapter voices the turn's answer: the text goes first, then a `5dive-speak` note, as on the Claude path. A typed message still gets text only. Commentary, errors, and a reply that already carries a voice note are not spoken; an outbox file may also set `voice` itself. On the web chat, where every message of a turn goes out, the dispatcher now marks commentary `notify: false` and the final answer `notify: true`, so only the answer is spoken. `test/codex-dashboard-adapter.test.ts` runs the web half end to end (it fails on dashboard 0.5.2); `test/dive6579-codex-voice-reply.test.ts` covers the dispatcher and the Telegram bridge. The dispatcher outbox sweep (15 s, the catch for a dropped file-watch event) is now `DASHBOARD_DISPATCHER_SWEEP_MS`, so the end-to-end test runs it at 200 ms instead of racing the watch.

### Fixed — dashboard 0.5.1: a web voice note is answered faster, and an answered message is not pushed back into the session (DIVE-6549)

lodar, 2026-10-19: "with live chat every second counts". Measured on a 2-vCPU customer box, a web voice note took a median 34 s from landing to a voice reply. Three of the costs were in this plugin.

Every inbound waited for the inbox sweep: none of ten notes came in on the file watch, so each sat for up to 15 s. The sweep now runs every second (`DASHBOARD_INBOX_SWEEP_MS`), a watch that errors is re-armed, and `lifecycle.log` says which path delivered each drop (`drop <file> delivered via=watch|sweep`).

Every message the drop delivered live came back from `/pending` once its collect TTL ran out and was pushed into the session again, a new model turn each time (the ten notes, four times each so far). The drop and `/pending` describe a message with the same `chat_id` and `ts`, so the plugin now records each live delivery in `delivered-live.json` for a day and acks a re-offer of it without pushing it. 5dive-api's half of the same fix stops the re-offers once the agent has replied.

Answering a voice note took three model rounds: the text reply, `5dive-speak`, then a second reply with the file. The reply tool now takes `voice: true`. The text goes first, then the plugin runs `5dive-speak` itself and sends the note as an MP3. If the note cannot be made, the tool result says `VOICE NOTE NOT SENT` and why, and the text has already gone. If the owner turned voice replies off, the result says so and asks the agent not to mention voice. The channel's instructions now say: answer a voice note first, before any memory, journal or Telegram lookups, in one reply with `voice: true`, in one to three spoken sentences. `test/dive6549-dashboard-voice-speed.test.ts` covers this; its four process arms fail on 0.5.0.

### Added — dashboard 0.5.0 + voice 1.10.0: voice notes in the web chat, both ways (DIVE-6544)

lodar, 2026-10-19: "our web chat doesnt support voice notes?". The front page shows a customer sending a voice note and the agent answering in voice; Telegram does that, and the web chat carried text only.

The web chat records a note, lands it on the box under `/home/claude/chat-uploads/<agent>/`, and asks the box to hear it with the new `5dive voice hear <path>`, over the exec route the dashboard already uses. The verb runs `5dive-transcribe` as `claude`, only on a regular file under that root, and answers `{ok, data: {text}}`. The message then goes with its transcript as the text, behind a `[voice note]` line, so the agent reads words. A note the box could not hear (no voice engine, an older plugin) also carries its audio path, and the dashboard channel now hands an audio path to the session as `attachment_kind="voice"` with `audio_path`, never as an `image_path` to Read; the agent hears it with `5dive-transcribe`. The channel's instructions say a voice note is answered like a Telegram one: text first, then a `5dive-speak` note.

A reply's OGG/Opus note goes to the web as an MP3 beside it (ffmpeg, which the voice engine installs), because Safari may not play OGG; the OGG goes when the conversion fails. A reply may now carry files and no text, as on Telegram (DIVE-5490); the control plane needs a body, so a voice note sent alone carries "🎙", which the web chat does not draw. `test/dive6544-dashboard-voice-notes.test.ts` covers both directions through the root relay; its three process arms fail on 0.4.9.

### Fixed — telegram 0.5.100: a usage-limit notice on an autonomous turn goes to the seat's owner, not to every allowed chat (DIVE-6518)

On 2026-10-19 lodar reported that a customer's ceo seat sent "Usage limit hit" to both people allowed to message its bot, not just to him. A turn the task engine starts has no Telegram message in it, so the stop-failure hook had no chat to answer, and on a seat with no group it sent the notice to all of `allowFrom`. The guest the owner allowed to chat with the agent got the owner's usage-limit notice, and its resume follow-up as well.

The fallback is now the seat's owners: `access.owners` (the first id paired) that are still in `allowFrom`, private chats only. When a pairing is too old to have an `owners` record, all of `allowFrom` still gets it, as before. A turn that came from a Telegram chat still answers that chat, a group topic still gets an autonomous turn's notice when one is configured, and the total-failure retry now goes to the owner DMs only. The same fallback now covers the session-limit DM, the context-full nudge and the demo-key-used-up notice. `hooks/lib/owners.ts` holds the rule once. `firstReplyOwners` is the same function, and the hooks reach it through `getOwnerChatIds`, which replaces `getAllowedChatIds`. Five arms in `test/stopfailure-send-leg.test.ts` cover it, and three of them fail on 0.5.99.

### Fixed — telegram 0.5.99: a voice reply that was never made no longer takes the text answer with it (DIVE-6440)

On 2026-10-17 a client sent a voice note and got nothing back, while the agent insisted it had answered. edge-tts was refused by Microsoft (DIVE-6436), so `5dive-speak` made no OGG. The reply that carried the answer and that OGG path failed on the missing file before the text was sent, because the attachment check ran first.

Now an attached audio file that is missing, has no audio in it (under 512 bytes) or is refused by Telegram is a failed voice note. The text in the same call still goes, and the tool result adds a line starting `VOICE NOTE NOT SENT` that names the reason and tells the agent to say the voice reply did not work this time. A call with no text and nothing else to send fails with that advice, so the agent sends the answer as text. The rolling log marks the reply `[voice note not sent]`. A voice note that works sends exactly as before. `test/dive6440-voice-fallback.test.ts` covers it.

### Fixed — voice 1.9.1: a fresh voice setup installs an edge-tts Microsoft still accepts (DIVE-6436)

Mirror of 5dive-voice 1.9.1. On 2026-10-17 Microsoft changed the client token its online voices check, and edge-tts 7.2.8 got a 403 on every box; 7.3.1 works. Setup now asks pip for `edge-tts>=7.3.1`, so a cached older wheel cannot land on a fresh install. Keeping existing boxes current is the box's nightly job: 5dive-api's update now runs `5dive-setup-voice tts` every night, which upgrades edge-tts alone wherever the claude venv already has it.

### Changed — telegram 0.5.98: a human gate's tap confirmations follow the owner's language (DIVE-6433)

The 5dive CLI now writes a human gate's header and buttons in the owner's language (the `lite-lang` file this plugin keeps from the sender's Telegram language). After a tap, though, this plugin still answered in English: "Answered: approved", "✅ answered: approved", "This task no longer has a gate.", "Already answered …". Those now follow the tapper's language like the other buttons the plugin answers (DIVE-5306): a ru tap reads "Ответ принят: одобрено". English is unchanged.

The value recorded on the gate does not change with the language: `task answer` still gets `approved`, `denied`, `done` or the option itself, so a tap on a ru button answers the gate exactly like the English one. `tna.ts` takes an optional language and stays byte-identical across every fork; the forks keep calling it without one. `test/dive6433-gate-language.test.ts` pins the English copy, the ru copy and the language-neutral answer.

### Changed — telegram 0.5.97: no 👀 on every message unless the box asks for one

A lite (partner) box put 👀 on every inbound message since DIVE-5194. On 2026-10-17 lodar said he found it annoying and tapped yes to removing it. The "typing…" indicator already shows the agent is working. Now neither profile reacts unless the box's `access.json` names an `ackReaction`, which still wins as before (an empty string still turns it off).

### Fixed — telegram 0.5.96: a seat that hits its usage limit says so again, and moves to an account with room

From 0.5.95 (2026-10-13) the stop-failure hook crashed on every usage limit hit by a real seat. The 0.5.95 change put a new `const` next to the function that reads the active account, and code at the top of the hook calls that function before the line that declares the `const`, so it threw "Cannot access 'runCli' before initialization". The seat sent no "usage limit, resets at X" message, did not move to another account, and started no resume helper. On 2026-10-17 the owner moved a chat seat to an account with no weekly allowance left, sent two messages and got no reply. The fleet's resume logs show no hook run anywhere after the 0.5.95 install.

The runner and the resume-lock TTL now sit at the top of the hook with the account cache. The TTL had the same fault, from before 0.5.95: the lock check threw inside its own `catch`, so a fresh lock never held and every repeat failure took it over. The existing smoke ran with no tmux pane, which skips both paths. A new case stubs a pane, `5dive` and `sudo` and checks that the hook runs clean, reads the account, and stops at a held lock.

### Fixed — telegram 0.5.95: a seat that hits its account's usage limit moves to an account with room, including a standard seat (DIVE-6121)

When a Claude seat hits its usage limit, this plugin's stop-failure hook asks the 5dive CLI to move the seat to another account in its pool and resume the same conversation there. It asked through sudo, and a standard seat's sudo does not allow that command, so the request was refused and the seat waited for its limit to reset. On 2026-10-13 a chat seat with rotation on went quiet on Telegram for almost two hours while its pool held an account at 4%.

The hook now runs the CLI's new wall move on the seat's own user first (`agent rotation rotate <seat> --wall=<reset>`, 5dive CLI from the DIVE-6121 release). It moves only to an account with measured room, parks the walled account until its reset, and does not move the seat again within 30 minutes. As before, the restarted seat resumes the conversation and answers the message that hit the limit. If no account has room, the seat waits and says so once. sudo is only a fallback for an older CLI.

### Changed — dashboard 0.4.9, telegram 0.5.94: the channels-off notice carries the whole guide, with no link, and offers a personal Claude account (DIVE-6057)

When a Claude Team or Enterprise company keeps agent chat off, the notice an owner got in the web chat ended with a link to the FAQ, and the steps and the settings to paste were only behind it. The owner was quoted the notice on 2026-10-12 and asked for the full guide in the chat, with no links, and for the option of a personal account.

Both notices now spell out every step in words: sign in to claude.ai as an admin, open Organization settings, then Claude Code, then Managed settings, click Manage, paste the settings, save, and restart the agent. The settings are in the message (plain indented text in the web chat, which draws no formatting; a copyable code block in Telegram) and list every chat plugin, because a company list blocks any plugin it leaves out. A last line says that if the company setting cannot change, the agent can be switched to a personal Claude account (Pro or Max), where agent chat is on by default, under Account, then Switch account on its 5dive dashboard page. Neither message contains a link. Telegram drops its "Step by step" button and keeps "Open claude.ai", which opens the same settings page the steps name.

### Added — dashboard 0.4.8: the web chat tells a Claude Team or Enterprise owner once when their company keeps chat off (DIVE-6006)

On a Claude Team or Enterprise login whose organization has not switched agent channels on, or whose approved list leaves the dashboard plugin out, Claude Code drops every web-chat message. The agent looked healthy and the chat never answered or said why, while the Telegram plugin has told the owner since DIVE-5993.

The dashboard plugin now does the same. On the first web-chat message after Claude Code logs the org-policy refusal, it posts one message into that chat: the agent can't hear messages there yet, an admin turns it on in claude.ai under Organization settings → Claude Code → Managed settings, then restarts the agent, with the FAQ link for the steps. It is posted once per seat, and posted again only if channels were let through in between and later switched off. The message itself is still not typed into the session, because that is the organization's own choice. No test organization has this plan with channels off, so the evidence is the plugin run against Claude Code's verbatim log line.

### Fixed — dashboard 0.4.7: the web chat reaches an agent whose Claude Code has channels switched off (DIVE-6000)

On a demo-AI seat (the OpenRouter account a new box starts on) Claude Code never switches channels on, so a my.5dive.ai web-chat message was handed to the session and dropped: the agent never saw it and the chat never answered. The web chat was hidden on 2026-10-10 for that reason (DIVE-5992).

The dashboard plugin now does what the Telegram plugin has done since DIVE-5186. When the session asked for the dashboard channel and Claude Code's own log for this plugin says channels are not available, the message is typed into the agent's session as the same `<channel>` tag, behind a `[dashboard]` line, with the chat id the agent needs to answer through the dashboard reply tool. Replies were never affected. A seat that has channels keeps the normal delivery, so no message arrives twice. A Team or Enterprise org that has turned channels off is left as it is, the same as Telegram (DIVE-5993), and so is any other reason Claude Code gives.

### Fixed — dashboard 0.4.6: a dashboard message the agent already got comes back marked as a repeat, at most three times (DIVE-5924)

On 2026-10-09 an owner's dashboard message reached an agent five times over an hour, every 15 minutes, and each copy said `delivery_attempt=1`, `redelivery=false`. The agent could not tell the repeats from new messages. The control plane offers a collected message again after 10 minutes (DIVE-3809), but the plugin deleted its retry count for a message as soon as it acknowledged it, so each new offer started again at attempt 1 and the plugin's 3-attempt limit (DIVE-4125) never applied.

The retry count now outlives the acknowledgement. A message offered again arrives as attempt 2 with `redelivery=true`, then attempt 3, and from then on it is parked instead of pushed. A count is dropped only when the control plane has not offered that message for 24 hours, because between offers an acknowledged message is normally missing from the list for about 10 minutes.

### Fixed — telegram-codex 0.5.35: a Codex seat whose session grew too large starts a fresh one instead of crash-looping (DIVE-5918)

On 2026-10-09 a Codex seat that had run one session for a month had a 1.06 GB session file on disk. Reopening it at every start grew the dispatcher to 3.1 GB, the seat's memory limit killed it, and it restarted into the same reopen. For half an hour the load on the host reached 84 on 4 cores and every seat on it slowed. The documented `new-session` reset could not help, because the dispatcher never got far enough to read it.

Now the dispatcher checks the session file's size first. Over 200 MB it does not reopen it: it saves the old session as a receipt ("rollout too large to resume"), starts a fresh one carrying the short note of what the person last asked, and tells the person why in one message on their chat (on the cut-off turn's chat at once, else with the next reply). Over 100 MB at the end of a turn it does the same thing early, so a session should never reach the start-up limit. A session file it cannot find is reopened as before.

### Changed — voice 1.9.0: hearing loads whisper base by default, and the owner can switch it (DIVE-5897)

Mirror of 5dive-voice 1.9.0. Hearing on the box loaded whisper `small`, which takes 9-12 s for a note on a 2-vCPU / 4 GB box and still 6-8 s on a much bigger one, where `base` takes 3-4 s. `base` is now the default on every box; setup and the nightly move a box still on the old default to it, unless a person chose the model. `sudo 5dive voice config set whisper_model auto|base|small` (also a field in the dashboard's voice settings) switches it now and waits until the service answers on the new model; `small` is refused under ~3 GB of memory. whisper-service now runs `min(cores, 8)` decoding threads instead of the library's fixed 4 (`WHISPER_CPU_THREADS` overrides). Measured on a 16-vCPU box, 8 threads cut base from 4.0 s to 2.9 s on a 28 s note. The agent's Voice section tells it to offer the more accurate model when a note was misheard, warning that it is slower, and the faster one when hearing is slow.

### Fixed — dashboard 0.4.5 · telegram-codex 0.5.34: dashboard chat works again on a standard seat (DIVE-5894)

Since CLI 0.78 (DIVE-5690) a standard seat cannot read the box token in `/etc/5dive/connectord.env`, and the dashboard chat adapter runs as the seat. It exited at boot with "connectord token not found" on every standard seat. Claude seats kept running with dashboard chat silently dead, and a Codex seat with the dashboard channel never took a turn, because its dispatcher died with the adapter and was restarted every five minutes.

Now, when the token file is there and the seat cannot read it, the adapter sends its three control-plane calls (collect, acknowledge, reply) through the CLI's root relay, `sudo -n 5dive _dashboard_relay`. Root reads the token, names the seat as the agent and makes the call, so the token never reaches the seat. A reply attachment must be the copy in the shared downloads folder; one whose copy failed is left off the reply instead of failing it. With no relay (a CLI older than the one that adds it) the adapter still exits, and now says why. Admin seats and `claude` read the token as before.

The Codex dispatcher no longer exits when a channel adapter does. It records the exit, keeps serving its inbox and other channels, and respawns the adapter after 5 seconds, doubling up to 10 minutes. The health record still names the channel that is down.

Needs the 5dive CLI release that adds `_dashboard_relay`.

### Added — telegram 0.5.92: the first job picked at hire is the agent's first message (DIVE-5874)

At hire the owner picks a small first job; the box runs it on the agent's own AI and writes the
answer to the plugin's state dir as `first-reply.json`, and FiveDiveBot sends the owner one notice whose button opens
the agent's bot (`/start fj-<token>`), or creates it first. The owner's /start, on either profile, now sends that answer in place of the
greeting (split at Telegram's 4096-character limit when longer), to an owner's private chat only,
under the same one-per-chat claim as the greeting. The boot greeting sends it instead too, and
while it waits, a poll (every 20 s) sends it unasked if the owner already has the bot open. The
file is dropped only after a send succeeds; a failed send (a 403 when the bot was never opened or
is blocked) keeps it for the next /start, and the poll rests 10 minutes after a failure. Success
writes `first-reply.state.json` with `startAt`, and the owner's next message adds `secondAt` once,
which the box's first-job watcher reports to 5dive. On lite, an `fj-` payload never goes to the model.

### Fixed — telegram 0.5.91: a client the owner let in is no longer an owner (DIVE-5867)

The owners record that DIVE-5368 added seeded itself with every user allowed to DM the agent, so on a box set up before it, a client became an owner and could add the agent to any group they chose, where anyone could mention it. Now the owner is the first user ever paired. A record the old seed wrote is trimmed once to that first user, and a later pairing (the open-source `/telegram:access pair`) lets someone DM the agent without making them an owner. Each decision is logged with the ids it left out. A second owner is added on purpose with the new `/telegram:access owner add <id>`. Also: a message id passed as `chat_id` is now refused with "looks like a message_id" instead of a pointer to access control.

### Added — telegram-codex 0.5.29: one quiet progress message per Codex turn, one notification (DIVE-5504)

A Codex agent on Telegram showed only "typing…" during a long job, then sent every message the model wrote, and each one buzzed the phone. Now a turn that runs longer than 8 seconds gets one silent message, "⏳ Working on it · running `npm test` · 40s", edited in place as Codex works (running a command, editing files, searching the web), and closed with "✅ Done in 2m 10s · 6 steps" or "⚠️ Stopped after …". A quick answer arrives alone, with no progress message. Only the turn's last answer notifies: Codex's in-between commentary arrives silently, and on models that do not say which message is final, each message waits until the next one shows it was not the last. Dashboard turns are unchanged.

### Added — telegram-codex 0.5.28: recent_messages, and a lost Codex thread recovers the chat (DIVE-5504)

A Codex agent that lost its thread, or started without one, could not see what the owner had just said and had to ask them to repeat it. The bridge now keeps Claude's bounded rolling log of each chat (the last 200 inbound messages and replies, local and private to the seat) and offers it as the `recent_messages` tool, as Claude's bridge does. On the dispatcher path, whose model has no tools, the first turn after a thread that could not be resumed carries the chat's last few messages (up to 12, about 4,000 characters) as background. A resumed thread, an interrupted turn and a deliberate fresh session do not, since they keep their history or chose to drop it.

### Added — telegram-codex 0.5.27: a Codex reply attaches the files it names (DIVE-5504)

A Codex agent's reply sent a file only when it wrote an explicit `[[5dive-attachment:/path]]` line, so a report it named by path reached the phone as a dead link. Now a reply that names a report, image, PDF, log or other eligible file by absolute path attaches it, on the dispatcher path and in the MCP `reply` tool, with Claude's rules: the same denylist and allowed folders, at most five files, a footer for anything skipped or too large. On the dispatcher path a file goes at most once per turn, however many messages name it. Credential files are never sent: the Codex copy of the rules also blocks `~/.codex` (its `auth.json` holds the ChatGPT tokens), and an explicit directive to a protected or missing file is now refused with a note instead of sent unchecked. The `reply` result and the bridge log name what was attached.

### Added — telegram-codex 0.5.26: Codex approvals as Telegram buttons on the dispatcher path (DIVE-5504)

A Codex agent run by the dispatcher declined every command or file change its approval policy asked about, unseen, so a seat on an asking policy could not run a command from the phone. Now the dispatcher asks on Telegram with ✅/❌ buttons, in the chat the turn came from (else the owner's DM), using the same request/answer files as the approval hook. A tap resumes the waiting request and names who answered; no answer within 2 minutes (`CODEX_TG_APPROVAL_TIMEOUT_MS`) or no Telegram channel declines it and tells Codex why, and the prompt then says it expired. A late tap is refused. The seat's approval policy still decides whether Codex asks at all. Covers `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `execCommandApproval` and `applyPatchApproval`; other server requests keep their old answer.

### Added — telegram-codex 0.5.25: /effort, /usage and /account from the phone (DIVE-5502)

A Codex agent's owner could not change its reasoning effort, see its plan limits or see which account it runs on without a terminal. Now `/effort` shows the effort level with low, medium, high and xhigh buttons; a tap saves it to the Codex config and the next turn uses it, with no restart, while the running turn keeps its old level. `/usage` shows OpenAI's own numbers (the 5-hour and weekly windows, how much is used, when each resets, the plan and any credits) and, in a separate block, this session's token counts, which are never turned into a quota percentage. `/account` shows who Codex is signed in as and which 5dive account the agent is bound to; switching accounts still happens on the dashboard. All three run at once, even in the middle of a turn, and a seat that runs Codex in its terminal says it cannot do this from Telegram.

### Added — telegram-codex 0.5.24: context controls from the phone (DIVE-5502)

A Codex agent on Telegram kept one thread forever: every unrelated job piled into the same history, and the codex audit (2026-10-04) measured 134-146k input tokens per model call even at a 96% cache hit. Now `/context` shows the session's size, the last call's input and cached share, and the number of calls, with two buttons: Compact (summarise in place) and Fresh session (save a receipt, start a new thread, carry the last three requests as one line of background). `/clear` is Fresh session directly. Both reach the dispatcher as an inbox `control` verb, wait for the current turn to end, and are never sent to the model as text; a message sent after `/clear` goes to the new session. A compaction whose turn never starts stops holding the queue after two minutes, checked every 15 seconds, and what queued behind it still runs first, in order. `health.json` advertises the verbs in `controls` so the 5dive CLI can reset a Codex seat at a task boundary instead of dropping `/clear` (the DIVE-4036 residual). Every model call appends one line to `usage.jsonl`, the before/after record. A seat that runs Codex in its terminal says so instead.

### Fixed — telegram 0.5.90: an agent's Connect/captcha button works on a standard-tier agent that holds the grant (DIVE-5495)

On chill-gorge, lodar tapped an agent's "Open <site>" button three times and nothing opened. The agent was standard tier, and the bot's sudo gate let a standard seat run exactly one verb, `agent _self_restart`. So the tap stopped before sudo with the admin-tier text, even though main had added the agent's `5dive browser _connect` line by hand. Now the gate asks `sudo -n -l` for that exact line, once per ten minutes, and only on a seat whose measured grant is the scoped standard one, the same way the `_self_account` line is asked (DIVE-5367). If the seat holds the line, the tap runs as on an admin seat. If not, the owner gets the same admin-tier message as before, and sudo runs only the listing, never the verb. 5dive-cli now writes the line for every standard seat (same row).

### Fixed — telegram 0.5.89 (+ agy/codex/grok 0.5.23): a voice reply sends no lone 🎙 before the voice note (DIVE-5490)

An agent's voice reply showed as the text, then a lone "🎙" that Telegram draws as a large animated sticker, then the voice note (lodar, 2026-10-04: "just noise"). The voice note goes out as a second reply call, the tool required `text`, and nothing said it could be empty, so the model put the emoji there. Now, when every attached file is audio (.ogg .oga .opus .mp3 .m4a .wav) and the text is only emoji, the reply sends the file alone. A sentence with an emoji in it, or any text sent with a photo or document, is unchanged. The `files` description now says `text` may be empty with files attached, and the three forks gained the files-only send the main plugin already had (DIVE-1674): before, an empty text with a file was refused. opencode and pi send no files, so they are untouched.

### Fixed — telegram 0.5.88: a group join no longer promises that a mention works (DIVE-5454)

lodar added his hired Cue to a group, mentioned it, and got no answer. Measured with a test account: Telegram never passes a non-admin bot with Group Privacy on (every agent bot) an @mention, in a forum topic, General or a plain group. It passes only replies to the bot's own messages and `/cmd@bot`. Made an admin, even with only the "manage chat" right, the bot gets the mention. So when the bot joins as a plain member, its hello now says "Reply to one of my messages to ask something", and the privacy line says that mentions need it to be an admin. A bot added as an admin keeps "Mention me". The Mini App's Add to a group now adds it as an admin (5dive-frontend, same row).

### Changed — telegram 0.5.87 (+ agy/codex/grok 0.5.22, opencode 0.5.13, pi 0.1.13): the pinned needs-you banner is off (DIVE-5447)

The owner found the pinned "N gates need you" message too noisy (2026-10-03), so no telegram
plugin pins it any more. Gate alerts, /inbox and the dashboard are unchanged. On the first boot
after the update each seat unpins the banner it had pinned in every paired DM, relabels it "This
pinned reminder is switched off", and empties `needs-banner.json`; a pin it could not reach (network
blip) is retried on the next boot. The code is kept: `TELEGRAM_NEEDS_BANNER=1` in a seat's telegram
connector env brings the 60 s banner back exactly as before. With it off the DIVE-2041
"SUPPRESSED FLEET-WIDE" log line never prints, since only the banner tick printed it.

### Changed — telegram 0.5.86: the bridge keeps the human posted after the ack, not the model (DIVE-5419)

"typing…" used to stop at the agent's first reply — the ack — and the silence watchdog then
re-fired every 5 tool calls or 60 s, so the model spent about one call in ten on progress edits,
each re-reading the whole conversation. Now "typing…" runs until the turn ends (Stop hook signal,
30-minute crash ceiling), and the server itself edits one status line onto the ack — the current
step and elapsed time, at most once per 30 s — and takes it back off at turn end. The step label
comes from a new PreToolUse hook that only writes a file: a Bash/Agent `description` with paths,
flags, URLs and token-like words dropped, or a fixed phrase for every other tool. The watchdog now
fires once, only when an inbound has had no reply, reaction or edit for 60 s. A bare "ok"/"thanks"
no longer forces a Stop turn. Lite clients get the full-turn "typing…" but no status edits.

### Fixed — telegram 0.5.85: a freshly wired agent bot greets its owner once, with no /start (DIVE-5411)

The manager bot tells the owner "@bot is ready, <Name> greets you in a moment" when the bot is
created, but the seat's poller only comes up ~10 s later, after the box wires the token and
restarts the seat. Until now the plugin greeted only in reply to /start, so the owner saw nothing,
tapped Start again, and then got the greeting twice when the poller drained the queue. Now, 3 s
after polling starts on a bot this state dir has not greeted before (and has never heard a human
on), the plugin sends the greeting to each allowlisted owner. Both /start arms and that boot
greeting share one claim per chat for 60 s, so queued /starts collapse to one greeting. A seat in
use (a token rotation, or this upgrade) records the bot and greets nobody.

### Changed — the registry copy is byte-for-byte 5dive-browser 1.32.0 (DIVE-5389, DIVE-5388)

Brings this copy from 1.30.0 to 1.32.0 so the box converger's floor can reach both releases.
1.31.0 (DIVE-5388): a served site is checked through its own browser, a headless bot check reads
`unverifiable` instead of "Needs you", and a generic signed-in check covers sites with no adapter
check. 1.32.0 (DIVE-5389): a hired seat that finds a site connected but not served gets it served on
demand, as the owner, through one root verb with an 800 MB memory floor, so Connect then Done needs
no admin step. The grant reaches a box only when `sudo 5dive browser setup` is re-run there.
`plugins/browser` is again `rsync -a --delete` of 5dive-browser main dc04678 (`diff -r` empty);
the mirrored harnesses take the same diff with `browser/` read as `plugins/browser/`, and CI now
also runs the served-probe harness.

### Changed — the registry copy is byte-for-byte 5dive-browser again, at browser 1.30.0 (DIVE-5386)

The two copies had diverged both ways. This registry copy (1.27.0) carried DIVE-5200's captcha ask,
which never reached 5dive-browser, and lacked the repo's 1.28–1.29.2: the owner's authenticator
seed (DIVE-5336), a box-wide default drive mode (DIVE-5338), a sign-in that survives Done on an
input-mode or warm browser (DIVE-5374) and the wedged probe Chrome cap (DIVE-5375). The box
converger's floor can only name a version both copies carry, so it was held at 1.27.0 and
DIVE-5374's login fix could not reach a box installed from this registry.

5dive-browser 1.30.0 ports DIVE-5200, and `plugins/browser` is now
`rsync -a --delete <5dive-browser>/browser/ plugins/browser/` of it, so `diff -r` is empty. The
`connect-request --challenge` path that `plugins/telegram/browser-connect.ts` drives is unchanged.
The mirrored harnesses under `tests/` are re-synced with `browser/` read as `plugins/browser/`
(`browser_plugin_unit.sh` keeps its registry-only TR28 arms), and CI now also runs the probe
timeout and totp harnesses.

### Added — the owner shares an agent with a group or other people from the Mini App (DIVE-5368), telegram 0.5.84

lodar, 2026-10-02: "access setting for each agent ... to make user use them in group, or to let other
telegram chat IDs interact with his own agent". The Mini App's new "Who can talk to {name}" screen
opens Telegram's add-to-group picker for the agent's bot. A group added by an owner is now approved at once, mention-only (`requireMention: true`), and the agent
says "Hi, I'm {name}. Mention me to ask something." A group anyone else adds still waits in
`discovered`; its one-time line now points at the 5dive app instead of the dashboard or a terminal
(off 5dive, `/telegram:access` stays). The Group Privacy warning (DIVE-246) is in plain words. The
lite profile, which dropped every non-private update, now lets a join reach the join handler and a
group's plain text reach the gate (commands, taps and media in a group still get nothing). Under
`dmPolicy: pairing` a stranger who DMs a lite bot is recorded as pending for the app's approve list
and told once, in plain words, to ask the owner; never a code. Pending entries carry the sender's
name, and access.json keeps getMe's Group Privacy bit (`canReadAllGroupMessages`) so the app can say when
Telegram hides group messages from the bot. "Owner" is not "in `allowFrom`": the app lets guests
into `allowFrom` to DM the agent, and a guest must not be able to share it into a group. access.json now
carries `owners`, the plugin's own record: seeded once from `allowFrom` on a box that has an access
file, then grown only by an owner-level pairing (`agent pair`, `/telegram:access`, each of which drops
`approved/<id>`). An add by anyone not in both `owners` and `allowFrom` waits, and a blocked group post
falls back to an owner's DM, never a guest's. 0.5.84: DIVE-5367 took 0.5.83. Tests: `test/dive5368-share-agent.test.ts`.

### Fixed — Telegram /account and /usage work on a standard-tier agent (DIVE-5367), telegram 0.5.83

lodar, 2026-10-02: on a standard-isolation agent (every agent after a box's first) `/account` only
showed the current account and `/usage` only the agent's own 5h/1w. With 5dive-ai/5dive's new
self-scoped account line on the seat, `/account` shows the picker again and a tap switches the agent
and restarts it on the new account; `/usage` shows the limit board for every account on the box. The
agent can switch only itself, and only between accounts the box already holds. The auto-rotate row
and the 24h token-burn section stay admin-only, because both write or read beyond the seat. A seat
whose CLI has not updated yet keeps today's read-only view, unchanged. The plugin asks `sudo -n -l`
for the line once per ten minutes, and only on a scoped standard seat.

### Changed: Telegram /status names the CLI "5dive" again (telegram 0.5.82)

lodar, 2026-10-02: "I asked to change 5dive to cli only for light plugin", "keep 5dive", "for all
even light". The full profile's /status version line goes back from `cli: v…` to `5dive: v…`. The
light (lite) profile's /status prints no version line, so it needs no change.

### Added — routines (`act --record`, `replay`) and `snapshot --delta` (DIVE-5335), browser 1.27.0

Registry mirror of 5dive-browser's DIVE-5335 (`browser/` read as `plugins/browser/`). A browser
routine an agent repeats now costs one call from the second run on: `act --record=<name>` keeps
the steps of an act that worked (never a typed value — those become numbered slots), and
`replay <site> <name> [--values=…]` runs them with no snapshot and no step for a model to pick.
A renamed element is re-picked once and written back; a miss stops the replay on that act with
the re-record command. `routine ls|show|forget` manage them. `snapshot --delta` returns only the
refs and text that changed since the seat's last snapshot of the site, and no `page.png` when
under 1% of its pixels moved (`lib/delta.cjs`, no new packages). The run-1-vs-run-3 numbers are
measured on a real site in 5dive-browser's `routine-bench` CI job and are on its PR. Harness:
`tests/browser_routine_delta_unit.sh` (parity.yml). A ref whose element the page replaces (Wikipedia's
search box, after a fill) is found again in both step loops (`lib/aria.cjs` `onRef`) — never after
a navigation or a completed action, never for `type`. 1.27.0, not 1.26.0: the source repo's 1.26.0 is
DIVE-5336 (authenticator seed), which this registry copy does not carry yet.

### Fixed — Telegram on a standard-tier agent: commands work without root where they can, the rest say it needs an admin-tier agent (DIVE-5331), telegram 0.5.81

New standard-tier seats are back on the full Telegram profile (5dive-ai/5dive#1194), and most of its
commands still ran `sudo -n 5dive …`, which the seat's grant refuses. The owner read "sudo: a password is
required", a generic "open the dashboard" toast, or nothing. lodar, 2026-10-01: "make it work as much as
possible" and "tell proper you need to be admin tier error if not possible".

Every command and button was audited against the standard grant and the CLI's own root checks (the
table is on the PR). What needs no root now runs as the seat itself: `/task add`, the task-card
Escalate / Do now / Done / Cancel / Wake buttons, and a typed gate answer that carries channel proof.
`/usage` shows the seat's own 5h/1w and when each resets, read from its own statusline. Before, it was
refused outright. `/account` shows the current account. `/inbox` lists every gate and says the
tap-button digest for hard gates needs an admin tier.

What needs root answers with one message, in English or ru: *This needs an admin-tier agent. Ask
your box admin, or switch this agent to admin in the dashboard.* That covers `/update`, `/login`,
`/agents start|stop|restart`, `/digest on|off|at`, the account switch and rotation buttons, the tier-2
gate resend, and the council, owner-ask and browser-connect taps. It replaces DIVE-5220's two separate
strings. The commands stay in the menu. Every sudo spawn in `server.ts` now goes through one gate
(`createSudoGate` in `seatpriv.ts`). On a standard seat the gate runs the seat's own grant
(`_self_restart`), the unprivileged path for an audited verb, or refuses without spawning anything, so
no refused sudo mails root. On an admin seat, or when the tier cannot be read, it spawns exactly the
`sudo -n` argv as before. No grant was widened.

### Fixed — a busy server no longer tells you to update a current 5dive CLI (DIVE-5327), telegram 0.5.80

On a loaded box, /tasks, /heartbeat, /task and the other 5dive commands answered "needs a newer 5dive
CLI … Update to the latest 5dive CLI" while the CLI was current (lodar, 2026-10-01: 0.65.1, load ~15 on
4 cores). The bridge checked `5dive --version` with a 2-second limit on every command and read a timeout
as an old CLI. The version is now cached per process (re-read after 10 minutes, and a failed re-read
keeps the cached value), the first read gets 10 seconds, and a read that times out before anything is
cached answers "Couldn't check the 5dive CLI on this server (it may be busy). Try again in a moment."
The update message stays for a missing binary, one that exits non-zero, or output that is not a version.
The inbox banner and /status read the same cache, so they no longer drop out under load either. Logic in
`plugins/telegram/fivediveversion.ts`; arms in `test/dive5327-slow-version-probe.test.ts`.

### Added — Telegram buttons follow the user's language, and lite gains /stop /status /restart /clear (DIVE-5306), telegram 0.5.79

A partner's users mostly write in ru, and an agent's yes/no question came with English buttons
(lodar, 2026-10-01). The buttons the bridge writes under an agent's question are now in the human's
Telegram language on both profiles: Yes/No, the permission prompt's See more / Allow / Deny and their
outcome line, and the replies to a tap (also for the question picker). A `ru` or `ru-*` app language gets
ru; any other gets English, byte-for-byte as before. The strings live in one table,
`TAP_STRINGS` in `hooks/lib/lite.ts`, beside `LITE_STRINGS`. The language is the last inbound's
`language_code` for that chat, now recorded on every profile (it used to be lite only), so a message
with no code changes nothing. What a tap relays to the agent stays English: a tap on «✅ Да» still
reads `yes (tapped the ✅ Yes button …)` with `button=✅ Yes`. The question picker shows a ru
tapper the option they picked instead of the English answer sentence the agent gets.

Not translated: the task cards, the gate inbox and the admin pickers (/model, /effort, /account,
rotation, /login). Their message bodies are English operator text, and ru buttons under an English
card would read worse than today. Lite keeps no Yes/No pair (DIVE-5121), unchanged.

The lite profile gains `/stop`, `/status`, `/restart` and `/clear` (lodar, same day: a sandboxed seat
will run lite and has to be stoppable from chat). They do what the full profile's commands do (Ctrl-C
or `/clear` into the seat's own pane, `_self_restart`) and need no root. `/status` is one localized
line, working or idle and for how long, read from the seat's own session file. Replies name no pane,
process or session. This reverses DIVE-5173's removal of `/stop` and `/clear` for partner clients too,
since the lite menu is one table. `/new` stays out. The full profile's `/status` now says `cli: v…`
instead of `5dive: v…`.

### Fixed — a bare /start on an agent's bot greets at once, with no model turn (DIVE-5298), telegram 0.5.78

On a my.5dive box, `/start` on a new agent's bot got silence (lodar, 2026-09-30). On the lite
profile it only answered from the pack's `ext.5dive.welcome`, which no 5dive-marketplace pack
carries, so it fell through to a model turn. A box with no AI account never answers that turn. On
the default profile (builder seats), it told the paired owner how to pair a bot that was already
theirs. Now both profiles send the pack's welcome at once, or, when there is none, a greeting
built from the persona's name (else the bot's) and the bot's short description. 5dive-api sets
that description from the catalogue tagline when it creates the bot (DIVE-5296). An unpaired
sender still gets the pairing text. A deep-link payload still goes to the model after the
greeting.

### Added — input mode: agents act in plain Chrome through the screen, keyboard and mouse (DIVE-5287), browser 1.25.0

Registry mirror of 5dive-ai/5dive-browser (`browser/` read as `plugins/browser/`). The full
record, including the choices and the alternatives not taken, is that repository's CHANGES.md.

tiktok.com would not render for the automated browser (blank `/foryou` through the daemon's
Playwright launch; fine in plain Chrome on the same box and IP). An adapter can now say
`"drive": "input"`, and `tiktok.com.json` ships with it. That site is then served as plain Chrome
with no automation channel. Agents read it by screenshot and window title, and act through real
XTEST pointer and keyboard input (`lib/x11.cjs`, pure Node). `handoff <site>` hands the same live
window to the owner through the Connect button, and resumes after their Done. DOM verbs refuse by
name. The owner's pay/publish/send/delete policy applies to a step's declared kind. A challenge
title stops an act. The broker, lease and audit are unchanged. In this copy the handoff sits next
to DIVE-5200's `connect-request --challenge`: `_connect_request` takes `challenge <url>` or
`handoff`.

Input is held until the page takes it, and a lost click fails the step. Chrome drops input sent
within ~100ms of a page's title appearing (measured on Chrome 153 / Xvfb: X focus was on Chrome
all along), and the daemon used to report rc=0 over it. Every step now waits for a quiet title
(500ms). `ready` means a viewable window holding a confirmed keyboard focus. A click checks the
window under the pointer before the press and the focus after it, and fails non-zero on
either.
### Fixed — a login made just before Done is no longer lost (DIVE-5286), browser 1.24.2

A person signed in to GitHub through the dashboard's Connect, pressed Done 13 seconds later, and was
told to log in again. Every agent then refused the site as logged out. Chrome batches cookie
changes and commits them to disk ~30 s after the first change of a batch, and its SIGTERM shutdown
does not reliably write the pending batch. So a sign-in less than ~30 s before Done was lost
(13 s, 8 s and 9 s on the same box; 20 s ones survived).

- `serve --stop` of a login view now waits for Chrome's next cookie commit before it stops Chrome:
  it watches the Cookies DB for a write after the stop was asked for, and every change made
  before that is in it. The wait is capped at `FIVEDIVE_BROWSER_COOKIE_SETTLE` seconds (default
  24), so the dashboard's Done (revoke, stop and status in one request the proxy cuts at 30 s)
  still answers. What the cap gives up: a sign-in under ~6 s before Done can still be lost.
  Measured through `serve --login`/`--stop` with the real Chrome: a cookie set 8 s before the stop
  was kept 5/5 (stop ~22.5 s), and 0/5 without the wait; set 3 s before, the cap cuts in and it is
  lost (0/3), which is the residual above.
- An agent's plain Chrome is not held: only a login view (`login=1`) waits.
- Then it sends Chrome SIGTERM and waits for it to exit before it stops the display (bounded at
  `FIVEDIVE_BROWSER_STOP_GRACE`, 10 s, then SIGKILL). It returns only once Chrome is gone, so the
  status check Done runs next no longer races the dying browser for the profile. That race was the
  "Failed to create SingletonLock: File exists" that `ls` printed as UNKNOWN.

Mirrored from 5dive-browser; the browser files match the source hunk for hunk. Also in `tests/browser_plugin_unit.sh` (T49).

### Fixed — a signed-in Reddit no longer reads as a security challenge (DIVE-5285), browser 1.24.1

Registry mirror of 5dive-ai/5dive-browser (`browser/` read as `plugins/browser/`).

Every agent reading a connected, signed-in Reddit was told "reddit.com is presenting a security
challenge" and stopped. The reddit adapter probes `/login/`, and that page carries Google's
invisible reCAPTCHA (`<textarea name="g-recaptcha-response">`) whether or not the session is
signed in. The probe checks for a challenge first, and the generic challenge list matches bare
`g-recaptcha`, so a healthy session was read as a challenge. The browser launch and the IP were
not involved.

- `plugins/browser/adapters/reddit.com.json` now has its own `challenge_when_dom_matches`: the generic list without
  `g-recaptcha`, plus the words of Reddit's own block pages ("Prove your humanity", "blocked by
  network security"). A signed-in `/login/` reads `authenticated`, a signed-out one `expired`, and
  Reddit's real interstitial is still a challenge.
- The generic default is unchanged. A site with no marker of its own still names a reCAPTCHA page
  a challenge.
- A box that worked around this with a seat copy at `<profile-root>/<seat>/.adapters/reddit.com.json`
  can delete it once 1.24.1 is installed. The seat copy wins over the shipped one until then.

### Added — when the free AI that came with a my.5dive server runs out, each agent says so once, with Connect (DIVE-5256), telegram 0.5.77

On a my.5dive server the agents run on a small one-time AI allowance. When it ran out the agents just
went quiet, and nothing said why. Now each agent on it sends its owner one message in its own chat:
"I've used up the free AI that came with your server. Connect your own AI subscription to keep me
talking and speaking.", with a **Connect my AI** button to the app (English and ru).

- Only agents on the server's `demo-ai` account (the account that holds that allowance). Dashboard
  and partner servers have no such account, and nothing changes for them.
- Once per key. The server checks the key every 10 minutes and on each message; a failed turn
  checks too. All three take the same one-shot claim, so a second failed turn sends nothing. A new
  key, or credit added to this one, makes the next time it runs out news again.
- The buttons are a list, so a later "Top up" button is one more entry.

`test/dive5256-demo-key-used-up.test.ts`.

### Fixed — on a standard agent, the Telegram bot no longer claims an account switch it can't make, or blames an old CLI for /usage (DIVE-5220), telegram 0.5.76

On an agent whose access is limited to its own work (standard isolation), tapping an account in
/account showed "✅ Account → mark … restarting" and then "❌ Failed to switch account: sudo: a
password is required". /usage said "your 5dive CLI may be out of date", which was false. Both
were a refused sudo: switching accounts and reading account limits need an admin, by design.

- /account on such an agent shows the current account, read-only, and says an admin switches it.
  No picker, and no refused sudo is spawned.
- /usage on such an agent says usage isn't available there. The out-of-date hint is kept only for
  an admin agent that got nothing usable back.
- On every agent, the ✅ is sent only after the switch has succeeded. The tap first shows
  "⏳ Switching…", and a failure is one message that says what happened.
- The seat's own access is read from `agent list --json` (the measured grant beats the label).
  The standard seat's sudo grant is NOT widened (DIVE-4397).

`test/dive5220-standard-seat-honest.test.ts`.

### Added — stuck on a captcha, the agent asks the owner and then carries on (DIVE-5200), browser 1.24.0, telegram 0.5.75

An agent's browser task used to end at the first captcha, and a person had to restart the job.
Now `5dive browser connect-request <site> --challenge --url=<page>` sends the paired owner
"<agent> is stuck on a captcha on <site>" with an **Open** button. Same rails as Connect
(DIVE-4992): nothing is bound until the owner taps, root mints the one-time link and sends it as
code, and only the paired owner's tap through the same seat counts.

- The box browser opens on the page the agent was stopped on (`serve --url=`, a page of that
  site only; checked by the agent verb, again by root, and again by `serve`). It opens as plain
  Chrome, like every view a person uses (DIVE-5203): the checks that refuse an automated
  browser's sign-in are the same ones that keep re-asking it.
- The owner clears the check and taps **Done — carry on**. Done closes the view, with no probe,
  and hands the same profile back to the agent: the plain browser is swapped back for the warm
  session, opened on the stopped page, so the cleared check (its cookie) is there when the agent
  re-reads the page. Done does it rather than the agent's next command, because a seat that uses
  the box's browser through the broker cannot start one itself.
- The agent's session is told to carry on without asking again, to check first that the step
  it was on did not already go through, and never to try to solve a check.
- A page verb whose render is titled like a check ("Just a moment…", "Verify you are human")
  prints the exact command on stderr. Keyed on the title only, so a form that just embeds an
  invisible reCAPTCHA is not a stop. The refusals for a connected site name it too.
- 5dive still never solves or bypasses a challenge. A person does it.

`tests/browser_connect_request_unit.sh` (C and H arms) and `test/dive5200-captcha-handoff.test.ts`.

### Fixed — a lite client bot shows it is working again: the default ack reaction and hooks are back (DIVE-5194), telegram 0.5.74

A partner client on a DeepSeek agent asked for a site and saw nothing for over a minute: the agent
made one tool call and then thought. DIVE-5166's "on it" rule is an instruction the model did not
follow, and its lite watchdog arm can only speak after a tool call. lodar's direction on the row:
"we shouldn't customize our perfectly working hooks too much". Lite now runs the default behaviour
and changes only what the client reads:

- **Ack reaction restored.** Every inbound gets the reaction the default profile uses. A lite box
  that names none gets 👀 (no lite box writes one); the box's own `ackReaction` still wins, and
  `""` still turns it off. DIVE-5121 had dropped it on a no-emoji rule that, per lodar, covers the
  partner's dashboard, not the bots.
- **Silence watchdog: the default one.** It reminds the AGENT, never the client, so lite no longer
  touches it. DIVE-5166's narrow lite arm (`decideLiteNudge`) is removed.
- **Context nudge runs on lite.** Still opt-in. Its message and buttons reach the client, so under
  lite they are the localized, neutral lines (no word about context), and the `ho:` button answers
  are too. Lite offers only "Remember and start fresh" and "Not yet": the clear-without-saving
  button stays off a client's keyboard, in line with DIVE-5173, and a stray `ho:clear` tap from a
  client is answered as "Not yet" and wipes nothing.
- The typing indicator already repeats every 4s for the whole turn under both profiles; it is now
  pinned by a test. No canned "on it" line and no lite-only typing loop were added.

**Reversed graded assertions (on the owner's word, 2026-09-29 06:42Z and 06:43Z):** DIVE-5121's
arms "silence-watchdog is dropped" and "context-nudge is dropped" and its ratchet shape
`!LITE && access.ackReaction`, and DIVE-5166's lite watchdog arms, now pin the restore
(`test/dive5194-lite-default-hooks.test.ts`).

**Unchanged:** the default profile. No reaction unless configured, the same watchdog, the same
context-nudge text and buttons.

### Changed — a lite client bot has four commands and greets from its pack (DIVE-5173), telegram 0.5.73

Three owner asks for partner client bots (`TELEGRAM_PROFILE=lite`), one release. The default
profile is unchanged: its menu, instructions and hook pins, and the guard ratchet on every read of
the profile, all pass as before.

- `/new`, its hidden alias `/clear`, and `/stop` are gone. The menu is `start`, `usage`, `account`
  (when the box has an account URL) and `help`. Those three now get the `/help` reply, like any
  other command not on the list, and nothing sends `/clear` or Ctrl-C to the agent's session any
  more. A client can no longer wipe the conversation or interrupt a turn from the chat; the
  context still compacts on its own.
- A bare `/start` is answered at once with the pack's welcome, with no model turn, in the client's
  language. The text is `ext.5dive.welcome.en` / `.ru` in the agent's `persona.yaml` (the one pack
  file `agent import` keeps on the box, at `~/.claude/persona.yaml`; the OpenAgent schema is closed
  everywhere but `ext`). It is logged like a reply, so `recent_messages` shows the greeting. A
  `/start` with a deep-link payload still goes to the model after the welcome. With no welcome for
  that language, or no readable persona, the model greets as before.

`test/dive5173-lite-welcome.test.ts` covers the welcome reader against real YAML, the `/start`
order and the removed arm, with mutants that turn each check red.

### Added — a lite client asks its agent to hire a colleague (DIVE-5168), telegram 0.5.72

A partner client can now say "hire me a designer" in the chat. `LITE_INSTRUCTIONS` gets one
paragraph: the agent names the colleague back in one short line, hires only after a clear yes by
running `5dive partner hire <slug>` (its own command, never shown to the client), tells the client the
colleague will appear in a minute, says "not available" if the catalogue has no such colleague, and
never hires more than the one confirmed.

**Unchanged:** the default profile's instructions, byte for byte. The lite "no 5dive in the
instructions" checks now allow that one command and nothing else.

### Fixed — a person signs in through plain Chrome, so Google stops refusing the login (DIVE-5203), browser 1.23.2

Connect google.com, and every site's "Sign in with Google", was refused whatever the person did:
the view showed the warm serve, which is the session daemon's Playwright launch
(`--remote-debugging-pipe`), and Google refuses a sign-in typed into a browser under automation
control. It was not the box IP: the same refusal on two boxes, and plain Chrome on the same profile
signed in first try.

- `viewer` re-serves a warm browser as plain Chrome (no `--remote-debugging-*`) before it mints.
  Every person's view goes through it: the dashboard's Connect, the Telegram Connect tap and a
  hand-minted link, so no caller has to know the rule.
- New `serve <site> --login` does the same on purpose. `auth` on a display-less box and the Connect
  tap use it, so they do not start a daemon only to stop it again.
- Once nobody is in the view, the next plain `serve` swaps the login browser back for the warm
  session, so a brokered seat is not left behind a browser nobody is using. A box that cannot start
  a daemon keeps the plain one rather than restarting it for nothing.
- A seat with a proxy set keeps the daemon for the login, because plain Chrome cannot carry the
  proxy's login and would sign in from the box's own IP (DIVE-4951). It says so on stderr.

### Fixed — a lite client bot never asks the client for a key when a voice reply fails (DIVE-5162), telegram 0.5.70

On a partner client box, a voice reply failed and the client's agent then changed the box's voice
settings itself and asked the client to type in a key and to agree to their text leaving the
machine. `LITE_INSTRUCTIONS` now carries one consumer-worded line: answer voice messages; if a
voice reply does not work, answer in text and say only that; never ask the client to pick a
setting, give a key or password, or agree to send anything elsewhere; never change voice settings
yourself. Default profile unchanged — the line is in the lite block only.

### Fixed — Chrome's temp files no longer pile up in /tmp (DIVE-5190), browser 1.23.1

A customer box had 3.0G in /tmp that was nothing but Chrome: 256 `.com.google.Chrome.*` files
(~9.7M each) and `scoped_dir*` directories (~52M each). Chrome writes both into `$TMPDIR` and
removes them only on a clean close, and most of this plugin's browsers end with a kill (a timeout,
an evict, a stopped serve), so every one of them left its set behind and nothing swept /tmp.

- Every `5dive browser` launch now gets its own `TMPDIR`, `~/.cache/5dive-browser/tmp/<pid>.<start>`
  (the seat's own home, never /tmp), and every Chrome it starts inherits it: the headless probes,
  the Playwright driver, the session daemon and `auth`'s window.
- It is removed when the command exits, including through a verb's own exit cleanup and after an
  error. A launch that was killed outright is swept by the next launch, which removes every
  directory whose owning process is gone. The process start time is part of the name, so a
  recycled pid does not keep a dead launch's files alive, and a live owner is never touched.
- A served browser (the session daemon, or plain Chrome when there is none) outlives the command
  that started it, so it gets a directory of its own, named for its own pid; it stays while that
  browser runs and is swept by the first command after it stops.
- Where no private directory can be made (no home owned by this user), the launch goes ahead with
  the `TMPDIR` it was given, as before. `FIVEDIVE_BROWSER_TMP_ROOT` moves the root.

`tests/browser_tmpdir_unit.sh` grades it through the real `bin/browser` with a fake Chrome that
litters `$TMPDIR`, and runs in CI.

### Fixed — a lite client bot says it is on a long request before it goes to work (DIVE-5166), telegram 0.5.67

A partner client asked their bot for a site with a week calendar and heard nothing until the file
was done. The `lite` instructions had dropped the default profile's ack-first rule, `lite` has no
ack reaction (no-emoji brand rule), and the silence watchdog exited on `lite`, so nothing asked the
agent for an "on it" line. Two changes:

- `LITE_INSTRUCTIONS` carries the rule in consumer wording: a request that takes more than a few
  seconds gets one short "on it" line in the persona's voice, then the result as a new message; a
  quick question gets one reply and no "on it" line.
- The watchdog has a narrow `lite` arm: when the newest message has had no reply, edit or reaction
  after 20s, it reminds the AGENT once for that message to send the line. It never messages the
  client, never nags for progress edits, and stays quiet on a message already answered.

**Unchanged:** the default profile's instructions and watchdog, byte for byte.

### Removed — `/council` leaves the Telegram bot's menu (DIVE-5164), telegram 0.5.66

lodar asked for the council command to go. `/council` is gone from the command registry, so the
menu pushed with `setMyCommands` at the next restart no longer lists it and `/help` no longer
mentions it. The read-only roster, log, lineage and verify views went with it, since only that
command used them. A Log, Lineage or Verify tap left on an older `/council` message now says the
view was removed and drops its buttons.

**Unchanged:** the founder-veto tap and the human seat's ballot tap. They are how a person answers
a live council gate, and they route exactly as before. The council plugin itself is untouched.
The `lite` profile's menu never had `/council` and is unchanged.

### Changed — the registry copy catches up to browser 1.23.0: paying asks by default on a customer box, and a third preset, `standard` (DIVE-5148)

`plugins/browser/` mirrors 5dive-ai/5dive-browser at 1.23.0 (9b66ecc), byte for byte. The last mirror
was 1.22.5 (DIVE-5076), and that copy equalled upstream's 6b1f1d5 exactly, so this is one release.
Every box keyed `browser@5dive-plugins` with no policy file of its own now stops on pay and asks;
publish, send and delete still run and are logged. `tests/browser_plugin_unit.sh` carries upstream's
arms from 1.22.5 to 1.23.0, with `browser/` read as `plugins/browser/`. Upstream's entry follows,
unedited apart from the heading level.

#### Changed — paying asks by default on a customer box; a third preset, `standard` (DIVE-5148), browser 1.23.0

**Before:** the default was `yolo` — pay, publish, send and delete all ran and were logged
(DIVE-5006, which fixed an owner with no dashboard and no shell being unable to approve anything).
Since then the owner-ask relay turned an ask into one tap in Telegram, so the stop is cheap again.
A page the agent reads can carry hidden instructions; a post or a delete can be undone or
apologised for, and money charged to a customer's card cannot.

**Now:** the default is per kind — `{"pay":"ask","publish":"allow","send":"allow","delete":"allow"}`.
On a box with no policy file, a pay step stops with exit **73** and an ask carrying the payee, the
amount and a screenshot; publish, send and delete run and are logged to `allowed.jsonl` as
`allowed_by: "default"`, and stderr says `ALLOWED (default standard)` (it said `default yolo`).

- **`sudo 5dive browser approvals policy set standard`** is a third preset, this default, beside
  `yolo` (all four allow) and `careful` (all four ask). `set standard` followed by
  `set pay=allow` is `yolo` again.
- **`approvals policy --json`** reports `"mode":"standard"` for exactly this map, then `yolo`,
  `careful` or `custom` as before, so the dashboard switch can show it.
- **Unchanged:** an explicit owner setting still wins over the default; only the owner changes the
  policy (a seat's `set` is still refused, 77); a policy file the granting uid does not own is
  still ignored and the default applies; every allowed step is still logged with its payload and
  its screenshot.
- Our own boxes stay `yolo`: `sudo 5dive browser approvals policy set yolo`.
- Harness: T36b/T36c/T36d and T37 grade the new default, one arm per preset (`standard`, `yolo`,
  `careful`), and T37e's mutant is now the old all-`allow` default — with it, a pay runs.

### Added — a `lite` profile for a partner's clients: six commands, a consumer voice, no org machinery (DIVE-5121), telegram 0.5.65

A partner's client (its end users) chats with one agent through its own bot and operates nothing.
`TELEGRAM_PROFILE=lite` in the channel's `.env` (or the process env) selects a profile of the same
bridge, not a fork, so every bridge fix still reaches it. **With nothing set, nothing changes:** any
value but `lite` is the default profile, and every lite branch is a guard on that one flag.

Under `lite`:
- **Commands:** `/start` `/new` `/stop` `/usage` `/account` `/help`, pushed with `setMyCommands` in
  English and, for `language_code=ru`, ru. `/clear` is a hidden alias of `/new`. Every other
  command, org ones included, gets the `/help` reply. `/start` goes to the agent, which greets in its
  own voice. `/usage` reads the allowance from the agent's own OpenRouter key (`GET /api/v1/key`), or
  says the client runs on their own subscription. `/account` is a URL button (not `web_app`) to
  `TELEGRAM_ACCOUNT_URL`, and is left out of the menu when that is unset.
- **Access:** only the allowlisted owner, only in a private chat. Anyone else gets silence, never a
  pairing code. Groups are ignored.
- **Instructions:** a consumer block replaces the operator rules (no word cap, no
  finished/blocked/mistake triage). The persona sets the voice.
- **Strings:** every bot-authored line is neutral, localized and emoji-free. Failures and limits get one
  line ("Не получилось, попробуйте ещё раз через минуту", the weekly-limit line with the account button).
  The technical text goes to `ops-failures.jsonl` in the channel state dir and to stderr.
- **Off:** the ack reaction (typing is the ack), the auto Yes/No buttons, the auto-attach footer, the
  needs-you banner, gate replies, and the silence-watchdog and context-nudge hooks. stop-reply-check,
  pretool-question and resume-after-* stay, with neutral text. resume-after-* no longer pings the client.

Shared files and why the default profile is unaffected: `server.ts` (every change is a `LITE` guard;
the default instructions block is byte-identical), `hooks/lib/telegram.ts` (`sendMessage` takes an
optional `replyMarkup` and sends it only when passed), `hooks/lib/lite.ts` (new), and seven hooks (a `LITE`/`isLite()` guard
each). `test/dive5121-lite-profile.test.ts` pins the default menu, `/help`, instructions and
`hooks.json` to the 0.5.64 release's bytes, and checks the shape of every guard. Eight mutant arms were
confirmed red.

### Changed — the registry copy catches up ten releases, to browser 1.22.5: a signed-out Telegram Web profile stops reading `authenticated` (DIVE-4998), approvals default to yolo (DIVE-5006), and a formless Enter is a send (DIVE-620)

`plugins/browser/` mirrors 5dive-ai/5dive-browser at 1.22.5 (6b1f1d5), byte for byte. The last mirror
was 1.17.0 (DIVE-4997), so every box keyed `browser@5dive-plugins` was missing 1.18.0 through 1.22.5.
The one that matters most is 1.22.3: the `web.telegram.org` login marker matched inside
`chatlist-container` on the signed-out page, so `status` read a signed-out profile as authenticated.
`tests/browser_plugin_unit.sh` carries upstream's arms from 1.17.0 to 1.22.5, with `browser/` read as
`plugins/browser/`. Upstream's entries for the ten releases follow, unedited apart from the heading level.

#### Fixed — a plain Enter in a chat composer with no form is a send, and asks under `careful` (DIVE-620), browser 1.22.5

**Before:** under `send=ask`, on Telegram Web, `act` with `fill` on the message composer
(`div.input-message-input[contenteditable=true]`) and then `press Enter` delivered the message:
`step 2 (press) ok`, `verified`, exit 0, and no ask. `stepRisk` read a plain Enter as "submit the
element's form" and looked for that form's submit button. A chat composer is a `contenteditable`
with no `<form>` around it, so the label was `''`, `''` classifies as nothing, and the step ran.
Ctrl/Cmd+Enter was already a send without a label; a plain Enter was not.

**Now:** a plain Enter whose target has no form is `send`, without reading a label, when the
target is a composer: `contenteditable`, `textarea` or `[role=textbox]`. When the target is not a
composer, the focused element is checked the same way. Under `careful` the step stops with exit 73
and a send ask that carries the message's first line. What keeps running with no ask: a plain Enter
in a formless search box (`input[type=search]`, a plain text input), Shift+Enter (a composer's new
line), and a composer inside a form, which still follows that form's submit button.

#### Fixed — a `--wait-for` timeout reads as a timeout, and `served` lists the public browser (DIVE-4991), browser 1.22.4

**Before:** a cold `read --wait-for` (nothing served) on a real page said `--wait-for was not
honoured: the served browser for this profile runs a session daemon from before --wait-for
existed … Restart it`, whether the element timed out or arrived. No daemon was in the path. The
executor printed its reply and called `process.exit`, and `read` takes that reply through a pipe,
which carries the first 64 KB and drops the rest. A real page's node list is past 64 KB, so the
JSON arrived cut, no `wait_for` could be read from it, and the only branch for a missing
`wait_for` was the old-daemon one. Restarting changed nothing. Separately, `5dive browser served`
printed nothing while a `_public` browser ran, although `serve _public --stop` found it and
stopped it.

**Now:** the executor waits until its reply has been flushed before it exits, for `tree` and
`snapshot` alike, so the reply arrives whole at any size. A timeout says
`--wait-for=<target> did not appear within <ms> ms` (76). A daemon with no `wait_for` in its reply
is still named as the old daemon, with the restart (76). A cold capture with no verdict says the
`--wait-for` *was not answered*, names the capture, and blames no daemon (76). `served` lists
`_public` while it runs; `ls`, `status` and `probe-all` still skip it, because it is not a login.

#### Fixed — a signed-out Telegram Web profile no longer probes `authenticated` (DIVE-4998), browser 1.22.3

**Before:** the `web.telegram.org` adapter's logged-in marker was `class="[^"]*chatlist`. The K
app's signed-out render now carries `class="tabs-tab chatlist-container sidebar …"`, and
`[^"]*chatlist` matches the `chatlist` inside `chatlist-container`. So `status web.telegram.org`
read a signed-out profile as `authenticated` on the first poll, and every acting verb then ran on a
dead session.

**Now:** the marker is `class="([^"]* )?chatlist[ "]`: `chatlist` as a whole class name, at the
start of the attribute or after a space, and followed by a space or the closing quote. On the
2026-09-25 renders it matched 0 on both signed-out renders, the cold render and the curl'd shell, and
1 on the live signed-in render (`class="chatlist virtual-chatlist"`). A signed-out profile whose
page shows neither marker now reads `UNKNOWN`, and the acting verbs refuse it. The README's
shipped-adapter row carries the new marker. The adapter's `_comment` drops its 2026-09-21 "0 on a
logged-out render" note, which no longer holds, and names three fallback markers that measured the
same way: `id=folders-sidebar`, `id=new-menu` and `id=folders-tabs`.

#### Fixed — a send's ask lists each recipient once, as the chip's address, browser 1.22.2

**Before:** the ask for a one-recipient Gmail send read `to user@example.comLoading...,
user@example.com`. Recipients were read from every chip and every To/Cc/Bcc field, and a field
with no `email` attribute was read by its text. Gmail's To field is such a field, and its text is
the chip's glued to the hover card's. No address pattern can split `com` from `comLoading`, and the
chip's clean copy was kept beside it, so the owner was asked to approve a send to an address that
does not exist.

**Now:** when the form holds any `[email]` node (a recipient chip), the recipients are those
attributes and the fields' input values only; a field's text is read only on a page with no
`[email]` node at all. The same send asks for `to user@example.com`.

#### Fixed — a step that fails fails `act`, whatever `--expect` matched, and the failure names the step (DIVE-4990), browser 1.22.1

**Before:** `act --expect` was graded on the page alone. Measured at 1.13.0 on booking.com: step 2,
`click ref=button/Decline`, failed with "matches nothing on this page", and the run printed
`verified: the page after the steps matches --expect` and exited 0, because the expected text was
on the page before any step ran. `--json` said `"verdict":"verified"` next to a non-zero
`executor_rc`. Without `--expect`, the failure read "a step failed (the executor exited 1)" and did
not say which step.

**Now:** a step that fails fails the run, whatever --expect matched. The order is `step_failed` >
`not_ready` > `not_verified` > `verified`; `verified` needs the executor's exit 0 and the match.
The failure names the step:

```
act: step 2 (click ref=button/Decline) failed: ref=button/Decline matches nothing on this page — the run is NOT verified, whatever --expect matched. Some steps may have run; look at …/page.png before retrying.
```

- `--json` adds `failed_step: {index, op, selector, error}` (null unless the verdict is
  `step_failed`); `selector` is null for a `goto`.
- Both step loops (the cold `driver-playwright` and the warm `session-daemon`) print the failed
  step as one `5dive-step-failed: {…}` line on stderr, from `lib/aria.cjs`.
- `run` is unchanged: its verify is an out-of-band re-read of a different URL, and a red executor
  with a live artifact reads verified there by design — a failure there is what double-posts on a
  retry.

#### Added — a redirected landing is said, and a cold run is retried once in the served browser (DIVE-4991), browser 1.22.0

**Before:** a cold `act` or `run` that the site redirected said nothing about it. Measured
2026-09-26 on booking.com: three different search URLs, one copied from a real browser with
`dest_id`, `label` and `ac_meta`, landed on `https://www.booking.com/city/pt/lisbon.html`; the
next `wait_for [data-testid=property-card]` failed with "a step failed (the executor exited 1)",
and nothing said a redirect had happened. A fourth landed on `searchresults.html?nflt=…` with the
dates and `ss` dropped. The same URLs after `serve booking.com` landed on the results (477
properties found).

**Now:** after every `goto` (the `act` URL included) both executors compare the URL asked for with
the one the page is on, and a redirect prints:

```
redirected: https://www.booking.com/searchresults.html?ss=Lisbon&… → https://www.booking.com/city/pt/lisbon.html (path /searchresults.html became /city/pt/lisbon.html); retrying once in the served browser
```

- A redirect is a changed path, or more than half of the requested query keys missing. A moved
  fragment, a trailing slash, or the same path with params only added is not one.
- On the cold executor, while nothing but a `goto` has run, the run stops there and `act` or `run`
  takes the whole step list once through the served browser: served if nothing was, and stopped
  afterwards only if this run started it. That run's result is the verdict. Never twice.
- After a click, fill or any other step, the line alone, and nothing is replayed. The served
  executor prints the line and has nothing to retry in. No session daemon or no Xvfb on the box
  (or `FIVEDIVE_BROWSER_NO_DAEMON=1`): the line alone. A served browser that will not start: the
  run stops at the redirect and says why.
- Optional, where reflex is configured: `5dive reflex landing <site> --state=<file> --json` is
  asked whether the landing answered the request (requested and landed URL, title, at most 300
  characters of visible text — page text leaves the box only under that opt-in). `generic_page`
  or `bot_block` is a redirect, `login_wall` fails with `log in first: 5dive browser auth <site>`,
  `answered` at 0.9 or more overrides a base redirect, and an error leaves the base verdict.
  `FIVEDIVE_BROWSER_REFLEX_TIMEOUT_MS` bounds it (default 60000). With no reflex nothing is asked.
  The 5dive CLI has no `reflex landing` verb yet; until it ships, the call errors and the URLs
  decide, so this tier changes nothing today.
- Harness T41: a changed path retried once in a served browser the run starts and stops (`act`);
  dropped keys retried (`run`); added params, a moved fragment, a trailing slash and exactly half
  the keys not; no replay after a click; reflex's login_wall (cold and warm), answered over and under 0.9,
  generic_page, and an error; no reflex, no served browser, a served browser that will not start; one retry when the served run
  is redirected too; the landing check removed from both loops as the mutant.

#### Added — a step whose ref matches nothing is retried once, on the element reflex or a name match picks, browser 1.21.0

**Before:** a step whose `ref=` matched nothing failed with `ref=… matches nothing on this page`,
and the agent had to snapshot, read the refs and send the whole `act` again. Measured on a hotel
site: step 2, `click ref=button/Decline`, failed while the consent banner's button was on the page
under another accessible name. `5dive reflex pick-ref` could already pick a step's element off a
page tree, and nothing in the browser called it.

**Now:** a step whose ref matches nothing is retried once, on the element reflex picks at
confidence 0.9 or more, and the output says so:

```
  step 2: ref=button/Decline matched nothing; reflex picked ref=button/Decline all (conf 0.99); retried: ok
```

- `click`, `fill`, `type`, `select`, `press`, `wait_for` and `upload`, in both executors (a cold
  `act`/`run` and a served browser). pick-ref gets the page's interactive refs, the op (`fill` for
  a `type`), and what the step is for: a new optional step field, `"intent"`, or else the ref's
  role and name (`button named Decline`). A value goes as `{value}`: pick-ref never shows the model
  the value, and a command line is readable by every seat on the box.
- Reflex answering `none`, or under 0.9, is an answer: no retry, and the failure names it
  (`Reflex suggested ref=… at confidence 0.62, under 0.9, so it was not retried.`).
- Without reflex, or when reflex errors: the ONE element of the same role whose accessible name
  equals the ref's ignoring case and outer whitespace, contains it, or is contained in it
  (`name match picked ref=…`). Two such elements, or none, and the step fails exactly as before.
- A step that pays, posts, sends or deletes is never retargeted: read from the ref's own name, the
  picked element's live label and pick-ref's `review_required`. The owner's yes, and the policy
  that lets a kind through, cover the step as written. It fails as before and names the suggestion.
- One retry per step, and only for a `ref=` miss: a CSS selector that matches nothing still times
  out. A first-step miss that is not retried is still "nothing ran" (70).
- Reflex is reached as `propose` reaches it: `_reflex_cli` now looks for the verb's own grant,
  `sudo -n /usr/local/bin/5dive reflex pick-ref`, and uses the plain CLI without it. The standard
  seat sudoers of 5dive 0.54.0 grants no `5dive reflex` verb (not `login-marker` either), so on
  such a seat the root-only key is unreadable and the name match decides; the grant is 5dive's.
- Harness: T40 (reflex's pick retried, cold and warm; the four never retargeted by name, label,
  `review_required` and name match; under 0.9 and `none`; no pick-ref call without reflex; one
  retry; the name match with one, two and no candidates; the retry removed as the mutant).

#### Added — a booking.com adapter (a login probe and two dated searches) and google.com's login probe, browser 1.20.0

**Before:** no booking.com adapter shipped, and the shipped google.com adapter had no `probe`.
`status booking.com` and `status google.com` read `UNKNOWN` whether the profile was logged in or
not, so `run` refused on both — `run google.com send` included, until someone wrote a probe into
the seat's `.adapters/` — and a dated hotel search meant writing an adapter by hand.

**Now:** `status booking.com` and `status google.com` read `session expired — human action
required` (exit 75) on a logged-out profile and `authenticated` on a logged-in one, so `run
google.com send` works on a logged-in box with nothing written by hand. booking.com also ships two
actions that search by date:

```bash
5dive browser serve booking.com
5dive browser run booking.com hotels --city=Lisbon --checkin=2026-10-14 --checkout=2026-10-15 \
                                     --adults=2 --rooms=1 --max_eur=120
# -> step 1 (goto) ok / step 2 (wait_for) ok, then NOT VERIFIED (exit 1, see below);
#    the result page lists the hotels, cheapest first
```

- `search`: every property type under `--max_eur` per stay, cheapest first. `hotels`: the same,
  hotels only (`ht_id=204`) rated 8+ (`review_score=80`). Both take `--city --checkin --checkout
  --adults --rooms --max_eur`, dates YYYY-MM-DD; `--city` is the name as a person types it, no
  dest_id needed.
- Run `5dive browser serve booking.com` first. A cold `act` or `run` of any results URL, even one
  copied from a real browser, is redirected to an undated city page; the same URL through the
  served browser returns the dated results. Measured 2026-09-26: `ss=Lisbon` alone, 477 properties
  found; `hotels` for Lisbon 14–15 Oct, 2 adults, at most 120: 25 hotels, the cheapest EUR 95.
- Expect NOT VERIFIED. The verify is a public fetch of the results URL, and Booking answers a
  public fetch with a different page, so it cannot re-read the results. Read the result page.
- Both probes were measured on both halves, and both markers are regexes (`grep -iE` cold,
  `RegExp` in the served browser):
  - booking.com probes `/` for `data-testid=["']?auth-link-in-view`: 1 match in each of two
    logged-out renders, 0 logged in. Not the Sign in link's href,
    `account.booking.com/auth/oauth2?client_id=`: as a regex `2?` is an optional 2, it matched 0
    logged-out renders, and every logged-out profile would have read `authenticated`.
  - google.com probes `https://accounts.google.com/signin/v2/identifier` for its title,
    `<title>Sign in - Google Accounts</title>`: 1 match logged out, 0 logged in. Not
    `myaccount.google.com`: logged out, that is a marketing page with 0 matches.
- A seat file of the same name in `.adapters/` still wins over the shipped one.
- Harness: T39 (both files, both markers as regexes against both halves, `status` through the real
  probe, the tree before this change as the mutant); T35g now runs the shipped google.com file on a
  logged-out profile.

#### Added — a `type` step: key by key, for search boxes and autocompletes that open on keystrokes, browser 1.19.0

**Before:** `act` and `run` could only `fill` a text box, and `fill` puts the value in with one
input event and no key presses. A search box whose suggestion list opens on typed keys never
opened. Measured on a live hotel search with nothing connected, at 1.18.0: `fill` "Lisbon" and
then Search went to the results for an empty city ("0 properties found"); `fill` "Lisbo",
`press` "n" and a `wait_for` the suggestion timed out after 30 s.

**Now:** a `type` step clears the field, as `fill` does, and types the value one key at a time,
so the suggestion list opens and a `wait_for` and a `click` pick from it:

```bash
5dive browser act <url> --steps='[{"op":"type","selector":"ref=textbox/Where to?","value":"Lisbon"},
                                  {"op":"wait_for","selector":"text=Lisbon, Portugal"}]'
```

- Use `type` for search boxes and autocompletes that react to keystrokes, and `fill` for plain
  inputs.
- `{"op":"type","selector":…,"value":…}` takes an optional **`delay_ms`** between keys: whole
  milliseconds, default 50, at most 1000. Anything else is refused before the browser opens
  (69: nothing ran).
- `act` and adapter steps both take it: the vocabularies are now
  `goto fill type click wait_for select press` and, for an adapter,
  `goto fill type click wait_for select upload press`. Its value takes `{key}` arguments exactly
  as `fill` does, and a missing one is refused the same way.
- It is not one of the owner's four: typing runs without asking, under `careful` too. The click
  that sends is still the step that asks.
- A line break in a `type` value is refused before the browser opens (69: nothing ran), from a
  `{key}` argument too: typed, it is the Enter key, which sends the form without the owner's
  policy reading it. Press Enter as its own step.
- The step's bound is the step timeout plus the typing time, so a long value is not cut off
  half-typed.
- Both step loops (`driver-playwright`, `session-daemon`) run it through one function in
  `lib/aria.cjs` (`typeKeys`, `locator.pressSequentially`).
- Harness: T38 (a stub search box whose suggestions open only on keydown: `type` opens it and
  `fill` does not, cold and warm; `type` in `act`, on a ref, and in an adapter step; `{key}`;
  `delay_ms`; not one of the owner's four; a line break refused, cold and warm; a mutant that
  maps `type` to `page.fill` in both executors and goes red).

#### Changed — approvals default to yolo: pay, publish, send and delete run and are logged; presets `yolo`/`careful`, a `mode` field (DIVE-5006), browser 1.18.0

**Before:** every pay, publish, send and delete step stopped in front of the button with exit 73
until the owner said yes. Measured on a box at 1.17.0: an owner with no dashboard and no shell
could not approve, could not relax the policy, and every send stopped dead.

**Now:** on a box with no policy file, all four run. Each step is still written down in the seat's
`allowed.jsonl` with its payload and the act's screenshot, as `allowed_by: "default"`, and the
agent's stderr says `ALLOWED (default yolo): <kind>, step N, …`. `run google.com send` sends and is
verified in Sent without an approval id.

- **`sudo 5dive browser approvals policy set careful`** puts the stop back for all four (exit 73,
  the ask, the owner's `approve`, exactly as before). **`set yolo`** makes all four allow again.
  **`set <kind>=ask|allow`** still changes one kind, on top of either preset.
- **`5dive browser approvals policy --json`** (and `FIVEDIVE_JSON_MODE=1`) adds `"mode"`: `yolo`
  (all four allow), `careful` (all four ask) or `custom`, computed from the four, never stored. The
  text form prints a `mode` line.
- Only the owner changes it: a seat's `set yolo`, `set careful` or `set <kind>=…` is refused (77)
  and writes nothing. A policy file the granting uid does not own is ignored and the default
  applies, so a seat can neither loosen nor tighten it. A kind the file leaves out, or gives any
  value other than `ask` or `allow`, is the default too.
- A policy file written by 1.17.0 keeps what it says: an owner who ran `set send=allow` there has a
  file with the other three at `ask`, and keeps them until they `set yolo`.
- A preset or `<kind>=…` without `set` is now a usage error (64) rather than a silent read.
- The step loops (`driver-playwright`, `session-daemon`) are unchanged: both already run whatever
  `allow_kinds` the front door sends, and the front door now sends all four by default.
- Harness: T37 (no-file default for `act` cold and warm and for `run google.com send`, `careful`,
  `mode`, the seat refusals, and a mutant that restores the `ask` default); the arms that grade
  the stop (T32e, T32h, T35, T36) now run under `careful`.

### Added — the registry copy carries reflex-drafted login checks the owner approves, and adapter drift, at browser 1.17.0 (DIVE-4997)

`plugins/browser` mirrors 5dive-ai/5dive-browser at 1.17.0 byte for byte. A login with no adapter gets
a reflex proposal (`5dive browser propose <site>`, which the probe also starts on its own, inline under `probe-all`, when
`reflex status --json` says `configured:true`). The proposal is stored PENDING in the seat's
`.adapters-pending/`. The owner reads the pick and every candidate with `sudo 5dive browser adapters
pending`. `adapters approve` re-counts the chosen marker on the stored renders, then writes the seat's
`.adapters/<site>.json`. It refuses when the proposal has no signed-in render, when either half is a
challenge page, and when the caller is an agent seat's sudo. `adapters drift` re-measures every adapter
and flags one that no longer classifies both halves; `probe-all` runs it once a day.
`tests/browser_reflex_propose_unit.sh` is upstream's harness with the path read as `plugins/browser/`.

### Added — Approve / Decline on a browser ask now works from a seat's own Telegram bot (DIVE-4982), telegram 0.5.64

A browser send, pay, publish or delete that stopped with exit 73 reaches the owner with **Approve**
(`bap:<12hex>:<nonce>`) and **Decline** (`bdn:<12hex>:<nonce>`), sent by `5dive owner-ask browser`. On a seat
running its own bot, the Claude Code bridge did not know these buttons: a tap went to the generic
agent-keyboard bridge, which put the button, nonce included, into the agent's session, and nothing was
approved. The bridge now relays the tap to `sudo -n 5dive --json owner-ask tap <data> --tap-uid=<from.id>`,
as the team-bot listener does, and the CLI decides. The owner sees `✅ Approved — <id>` or `❌ Declined — <id>`
added to the message, or the CLI's reason on the tap; a malformed `bap:`/`bdn:` gets "expired". Pinned by
`test/owner-ask-relay.test.ts`, with mutant arms. The grok-based forks do not relay the tap yet.

### Added — an agent's "Connect <site>" button: the owner taps in Telegram, the box binds (DIVE-4992), telegram 0.5.63, browser 1.16.0

An agent that needed the owner logged into a site could only walk them through the dashboard. Now
`5dive browser connect-request <site> --reason=<why>` makes root send the seat's paired owner a
**Connect <site>** button. The Claude Code Telegram bridge relays the tap to root
(`sudo -n 5dive browser _connect`, parameters on stdin). Root checks the code, the seat and the
owner, starts the browser, registers the viewer bind with shelld on loopback, and returns the
one-time URL. The bridge edits the message to carry that URL as a code entity with previews off,
plus a **Done** button. Done revokes the view, stops the browser and probes, and the verdict replaces
the link. The agent's session gets a `[browser connect] …` channel message at each step.

The Connect branch runs straight after the allowFrom check and before every other callback branch.
If the generic agent-keyboard bridge ran first, it would hand the one-time code to the agent's
session. `test/browser-connect.test.ts` pins that order. `plugins/browser/` mirrors
5dive-ai/5dive-browser at 1.16.0 byte-identical, and `tests/browser_connect_request_unit.sh` is
upstream's new harness with `browser/` read as `plugins/browser/`. The grok-based forks do not
relay the tap yet; `connect-request` refuses those seats up front rather than send a dead button.

### Added — the registry copy carries the approval ask with its payload, a per-kind owner policy and no self-approve, at browser 1.15.0 (DIVE-4982)

`plugins/browser/` reaches 1.15.0 (5dive-browser ab73a52) inside the 1.16.0 mirror above; there was no separate 1.15.0 mirror. A
blocked send/pay/publish/delete now shows what it would do (recipient, subject, first line; payee and amount; text; item),
`approvals policy set <kind>=ask|allow` is the owner's only (`approvals policy` prints JSON on `--json` and on
`FIVEDIVE_JSON_MODE=1`), and an agent seat's `sudo … approve` needs the owner's proof, `--human-proof=<nonce>`.
Full entry in 5dive-browser's CHANGES.md. `tests/browser_plugin_unit.sh` carries upstream's DIVE-4982 arms with `browser/` read as
`plugins/browser/`.

### Added — the registry copy carries `run google.com send` (a Gmail message, the owner's yes, read back in Sent), at browser 1.14.0 (DIVE-4984)

`plugins/browser/` mirrors 5dive-ai/5dive-browser at 1.14.0 (bc0d182), byte-identical. A new `google.com`
adapter sends one Gmail message with `5dive browser run google.com send --to --subject --body`. It stops in
front of Send with exit 73 until the owner approves, and `--approved-id=<id>` spends that yes once. After
sending it re-reads Sent in the same profile, using the new adapter knob `verify.in_session` (with
`verify.wait_for` and `verify.scope`), because a cookieless curl only ever saw the sign-in page. `{key}`
arguments are now URL-encoded in step and verify URLs. The adapter ships without a login `probe`, so
`run google.com send` refuses with 75 until one is measured and added. Full entry in 5dive-browser's
CHANGES.md. `tests/browser_plugin_unit.sh` carries upstream's T35 arms with `browser/` read as `plugins/browser/`.

### Added — the registry copy carries `--wait-for`, loading-screen flags and a retrying `--expect`, at browser 1.13.0 (DIVE-4983)

`plugins/browser/` mirrors 5dive-ai/5dive-browser at 1.13.0 (1065e8e), byte-identical. `snapshot`, `read`
and `act` take `--wait-for=<selector|text>`. A known loading screen is flagged instead of returned as the page
with rc 0. `read` caps its idle wait on never-idle apps and returns what loaded. `act --expect` retries for a
few seconds against the full visible text, toasts and aria-live regions included, so a late "Message sent" no
longer reads as a failure an agent would retry (double-send). The windows are tunable per seat: `FIVEDIVE_BROWSER_EXPECT_WAIT_MS`
(the `--expect` retry window) and `FIVEDIVE_BROWSER_READ_CAP_MS` (the cap on `read`'s idle wait). Full entry in 5dive-browser's CHANGES.md.
`tests/browser_plugin_unit.sh` carries upstream's T34 arms with `browser/` read as `plugins/browser/`.

### Added — the registry copy carries `proxy set`, at browser 1.12.0 (DIVE-4951)

`plugins/browser/` mirrors 5dive-ai/5dive-browser at 1.12.0, byte-identical. A box's browser can
go out through the customer's own proxy (`5dive browser proxy set <scheme://user:pass@host:port>`,
`show` masked, `clear`) for sites that block datacenter IPs; both Playwright launches pass it as
`proxy: {server, username, password}`, and an unset seat launches exactly as before. Full entry in
5dive-browser's CHANGES.md. `tests/browser_plugin_unit.sh` carries upstream's T33 arms with
`browser/` read as `plugins/browser/`.

### Added — the Telegram /task card answers gates and says why a row is blocked (DIVE-4949), telegram 0.5.62

`/task_<id>` could not answer a gate and could not say why a row was blocked, so lodar had to ask in
chat why DIVE-4927 was blocked. Long rows also overflowed Telegram's limit and were cut mid-result.
The card now:

- **Answers the gate from the card.** A decision gate below tier 2 that waits on a human gets one
  button per option, with ⭐ on the recommendation. An approval gets Approve and Deny. A tap re-reads
  the row and refuses if the gate was answered, re-routed, raised to tier 2 or given new options
  since the card was sent. It then answers through `task answer --channel-proof`, the same route
  the /inbox ✅ button uses, and the CLI still enforces tier<2. Every other gate a human owes (tier 2,
  unknown tier, secret, manual, free-text decision) gets **Send the answer buttons**. That runs
  `task inbox --send --only=<id>` (5dive-cli, same branch), and the CLI re-sends the gate's own
  alert with its nonce buttons. The card no longer tells a phone user to run a shell command.
  ✅ Done and 🚫 Cancel are hidden while a gate is live, because both would be refused.
- **Shows the row's state**, each line only when it applies:
  - "parked: <reason> · wakes in 6h", with ⏰ Wake now (`task unpark`) in place of Do now;
  - open blockers;
  - one delivery line (PR, grade, merge, "owed a close");
  - verifier and reviewer;
  - "human owner: <name>" on boxes with two or more humans;
  - the last gate outcome;
  - age.

  All times are relative. A row with no PR, verifier or park gains only the age line.
- **Shows a recurring template as a schedule** ("every Monday 10:00 UTC · last run 4d ago · next run
  in 3d"), with no Do now, Escalate, Done or Cancel, because Done and Cancel would end the template.
- **Fits a 3,900-character budget.** The header gains `(/task_<id>)` and the title is clamped at 120
  characters. The gate and state lines come first, then the result's first paragraph, then the body
  with markdown markers stripped, clamped to whatever room is left. /task_5114 goes from 7,181 to
  3,896 characters and /task_5119 from 8,903 to 3,896.
- **Adds Open PR and Dashboard link buttons**, on closed rows too.

Only `plugins/telegram` changes. The telegram-grok, -agy, -codex, -pi and -opencode forks keep the
previous card, and `test/task-detail-gate.test.ts` still checks their DIVE-3340 shell route.
`test/task-card.test.ts` runs the real `buildTaskDetail` on fixture rows.

### Added — the registry copy carries `act`, public browsing and owner approval, at browser 1.11.0 (DIVE-4943)

`plugins/browser/` is `rsync -a --delete` identical to 5dive-ai/5dive-browser's `browser/` on the
DIVE-4943 branch (1.11.0, which includes 1.10.5's `capture` and 1.10.6's Connect fix), and `diff -r` is empty. What it adds,
in full in that repo's CHANGES: `act <url> --steps=<json>` (agents click and type on refs); any page
verb takes a URL and runs in the host's one login or a public profile, so a box with nothing
connected can browse; several accounts per site as `<site>_<label>`; a generic sign-in check for
sites with no adapter; and paying, posting, sending and deleting stop (exit 73) until
`sudo 5dive browser approve <id>`. A new `use-browser` skill sends agents to the browser for web
tasks, and `connect-site` stops pointing them at a normal fetch. `tests/browser_plugin_unit.sh` is upstream's with `browser/` read
as `plugins/browser/`, plus this registry's TR28 arms.

### Fixed — the registry copy carries Connect-opens-the-site and the sandboxed viewer, at browser 1.10.6 (DIVE-4944)

`plugins/browser/` is `rsync -a --delete` identical to 5dive-ai/5dive-browser's `browser/` at 1.10.6.
It carries two releases this copy did not have:

- **1.10.6 (DIVE-4944).** Connect opened `about:blank` instead of the site, under a
  "--no-sandbox" warning bar, on every site since the 09-20 warm session. The daemon now opens
  the site's URL on start and launches Chrome sandboxed, retrying once without the sandbox if it
  must.
- **1.10.5 (DIVE-4929).** `browser capture <site>` saves both halves of a login check. It is an
  additive owner-only verb; DIVE-4929 notes that this mirror owes it.

The harness takes both releases' test hunks with `browser/` read as `plugins/browser/`. The
registry-only TR28 arms are unchanged. The converger floor (5dive-api) moves to 1.10.6 only after
both copies carry it.

### Fixed — the registry copy carries the hired-agent login fix, at browser 1.10.4 (DIVE-4927)

`plugins/browser/` is again `rsync -a --delete` identical to 5dive-ai/5dive-browser's `browser/`
at main (ef490b56, 1.10.4), and `diff -r` between the two trees is empty. It brings in 5dive-browser
#8:
- **A brokered lease is held by the calling seat.** The lease used to be anchored to a child
  process that exited at once, so another seat's hold read as free.
- **`_holder_live` reads `/proc`,** so another uid's holder is no longer read as dead.
- **A leased request waits out a status probe that is already running** (up to
  `FIVEDIVE_BROWSER_BUSY_WAIT_MS`, default 60s), instead of being refused with a message that
  blamed the caller.

It also brings in #9's version, 1.10.4. The box converger's floor is a min() over both copies, so
lodar/5dive-api#234 (floor 1.10.3 → 1.10.4) merges only after this is on main: a floor above what
this copy offers sends every browser@5dive-plugins box to degraded.

The harness moved with it. CI here runs `tests/browser_plugin_unit.sh`, and the trimmed copy it
held still asserted the refusal #8 removed (T25j: "did not hold it"), so the mirror alone went red
(891 passed, 3 failed, T25j among them). The file is now 5dive-browser's harness at ef490b56 with
`browser/` read as `plugins/browser/`, plus this registry's deprecation-notice arms, renamed
T28 → TR28 because upstream now uses T28 for the late-ref wait. Apart from those two changes it is
the same file.

### Fixed — a 👍 on the newest Telegram message no longer gets the turn's recap auto-relayed (DIVE-4889), telegram 0.5.61

When a seat answered an acknowledgement with a reaction, as our rules require, the Stop hook
(`hooks/stop-reply-check.ts`) still sent the turn's loose transcript text to the human as
`(auto-relay) …`. It counted only `reply`/`edit_message` as an answer. The 09-11 fix for the same
complaint (DIVE-4276) changed only the silence watchdog. 5dive-ai/5dive #1005 changed the CLI's
shell copy of this hook, which no seat runs. `analyzeTurn` now reports `reactedNewest`: a react whose
chat and message id are the turn's newest inbound, judged at the end of the turn. The Stop hook
exits clean on it. A react on an older message, or one followed by a newer inbound, is contact but
not an answer, so it still relays; it is deliberately not folded into `hadSend`. The forks
(`telegram-{grok,agy,codex}`) have a different Stop hook (a "turn complete" ping keyed on a
last-reply stamp that react does not write) and are a separate row; `telegram-{opencode,pi}` have
none.

### Fixed — the registry copy of voice is now a BYTE-FOR-BYTE mirror of 5dive-ai/5dive-voice at 1.3.0 (DIVE-4880), voice 1.3.0

The dashboard's Install tile installs `voice@5dive-plugins`, and this copy had not moved since it
arrived (DIVE-4202): 1.0.0, with no `backend` verb (DIVE-4439), no host installer
`bin/5dive-setup-voice` or `lib/` (DIVE-4495), and no `fivedive.settings` declaration (DIVE-4875) —
so a dashboard install never got the local/OpenRouter switch and the settings panel never appeared
for it. `plugins/voice/` is now `rsync -a --delete` of 5dive-voice's `voice/` at main (1f32297);
`diff -r` is empty. The old `plugins/voice/README.md` goes with it, because the maintained repo keeps
its README at the root; the registry-only prose lives in `marketplace.json`, which a port cannot
overwrite. Every later voice release lands in both copies, the same rule as browser (DIVE-4835).

### Fixed — `/effort` over Telegram now changes what an Opus 5.5 seat runs (DIVE-4865), telegram 0.5.60

`/effort` wrote only the top-level `effortLevel`. From Claude Code 2.1.280 that key is legacy: it
applies to older models only, and `claude-opus-5-5` reads `modelSettings.<model>.effortLevel`,
otherwise running its default (medium). On a seat the 5dive CLI's upgrade heal has already filled
(DIVE-4863), the per-model keys shadowed every later `/effort` write. `/effort` now writes both keys,
the per-model one for every catalogue id plus the seat's own model, with `max` stored per model as
`xhigh` because Claude Code silently drops a per-model `max`. The project layers are refreshed only
where they already carry a value. `/status` and the picker's ✓ read the per-model key first. The
write is direct rather than a shell-out to `5dive agent config set effort=`, because hosts on CLI
0.49.0 or older would write the top-level key only, and an upstream host has no CLI.

### Fixed — `/model <alias>` over Telegram no longer pins the seat to a dated model (DIVE-4860), telegram 0.5.59

The live switch typed the RESOLVED id (`/model claude-opus-5`) into the pane, and Claude Code
persists whatever `/model` is given — so it overwrote the bare alias `patchSettings` had just
written, and the seat stayed on that model through every later Claude release (the nightly heal
fills an absent key only, by design). `applyModel` now types the bare alias it writes, so a
picker switch floats with Claude Code's default like a hand-set alias. `MODEL_ALIASES` still
guards the alias and drives the picker; the create path is untouched. `patchSettingsFile` moved
to `settingsfile.ts` so the written value is read back from a real file in the test.

### Fixed — the registry copy is now a BYTE-FOR-BYTE mirror of 5dive-ai/5dive-browser at 1.10.3 (DIVE-4835), browser 1.10.3

**DIVE-4813 reached zero boxes.** The admin-tier fix — an admin agent starts the box login's
browser itself instead of handing a human a `sudo -u` it cannot run — merged in the maintained
repository as 1.10.3 and stopped there. Seven of the eight customer boxes DIVE-4800 measured are
keyed `browser@5dive-plugins`, `plugin upgrade` cannot cross marketplaces, and the converge's
`plugin add 5dive-ai/5dive-browser` is refused on such a box because a second plugin would claim
the `browser` verb. So those boxes could not reach 1.10.3 — and raising the converger floor to
1.10.3 ahead of this port wrote `DEGRADED — serve will REFUSE` on them, reproduced on wavy-mesa at
08:09Z.

**What changed, and it is more than DIVE-4813.** DIVE-4797 aligned this copy's VERSION NUMBER to
1.10.2 without aligning its bytes, and said so in the manifest. The gap it left was never one fix:
this copy was also missing DIVE-4674 (the `run`/`tree` settle), DIVE-4694/4730 (the de-registered
seat refusal), and DIVE-4794 (the single-page-app probe, the `web.telegram.org` adapter, and the
`logged_in_when_dom_matches` marker) — all shipped in the maintained repo between 1.10.1 and
1.10.3. `plugins/browser/` is now `rsync -a --delete` identical to that repo's `browser/` at its
`main`, `.claude-plugin/plugin.json` included, so `diff -r` between the two trees is EMPTY.

**The deprecation notice moved rather than disappearing.** A hand-kept divergence is exactly what
let the last two ports drift, so the copy carries none: the `_deprecated()` stderr line in
`bin/browser` and the `DEPRECATED —` prefix in the plugin's own manifest are gone, and the notice
now lives only in this registry's `marketplace.json` entry, which is registry-only by construction
and cannot be overwritten by the next port. This is deliberate and it is a trade: an operator who
runs `5dive browser --help` on a box keyed here no longer sees the migrate-away line. It was advice
those boxes cannot act on anyway — the converge refuses to re-home a registry-keyed box by design
("never behind the operator's back"), so migrating is a manual remove-then-add, and whether that
re-homing ever happens automatically is an open call.

**The harness was told, in this change.** `tests/browser_plugin_unit.sh` T28 was written under
DIVE-4691 to hold the `_deprecated()` line in place, and it did its job — it went red the moment the
line was removed. The contract it asserts is retired here rather than discovered: T28 now grades that
the notice is in the registry `marketplace.json` entry (deprecated marker, the repository it ships
from, and the remove-then-add order a stranded box needs), that the file carrying it sits OUTSIDE the
directory the marketplace entry points at — so the next `rsync -a --delete` port cannot overwrite it
— and that no copy of the old runtime line survives inside the mirror. The negative arms are graded
against a throwaway copy of the mirror with that line injected back, because an absence measured by a
probe that has not been shown to find one is not an absence.


**A browser release is THREE deliveries, in this order:** the maintained repo, this copy at the
same version, then the `_BS_PLUGIN_MIN` bump in the api. The floor is `min()` over both copies.
`community/wiki/a-forked-plugin-makes-the-converger-floor-a-min-over-both-copies.md`.

### Changed — the frozen browser copy is aligned to 1.10.2 so one converger floor covers both copies (DIVE-4797), browser 1.10.2

No code change. `served` and `forget` landed here at **1.10.0** (DIVE-4791, #106) and reached zero
boxes: `_bs_plugin_add` tries `5dive-ai/5dive-browser` first, and the converger's `_BS_PLUGIN_MIN`
is a single number checked against whichever copy a box resolved — so the shippable floor is a
`min()` over both copies
(`community/wiki/a-forked-plugin-makes-the-converger-floor-a-min-over-both-copies.md`).

DIVE-4797 ported the two verbs to the maintained repo, where `main` was already at 1.10.1
(DIVE-4794), so the port had to publish **1.10.2**. That makes 1.10.2 the only number that means
"this box has Stop and Disconnect" on *both* copies: 1.10.1 is reachable on the maintained repo and
does NOT carry the verbs, so a floor of 1.10.0 or 1.10.1 would pass boxes that cannot serve the
controls. Leaving this copy at 1.10.0 while the floor goes to 1.10.2 would instead push every box
still keyed `browser@5dive-plugins` permanently below floor — `plugin upgrade` cannot cross the
move (the verb claim refuses the maintained repo while this copy is installed), so they could never
climb out. Hence the alignment.

**The bytes are not identical and the manifest now says so.** This copy does not carry DIVE-4794's
probe wait, which shipped only in the maintained repo. The version is a capability floor here, not
a content hash; the two installs are keyed to different marketplaces and `plugin upgrade` never
compares them against each other. The real fix is migrating the remaining boxes off this copy, which
is not this row.

### Fixed — the mod version guard no longer reds on main forever (DIVE-4747)

`mod: the manifest version is strictly above the one published on main` asserted a GAP
between two trees. On `main` that gap is zero, so the arm went false the moment the branch
it guarded merged and stayed false — on `main` and on every open PR that had since taken
`main` in, about a plugin those PRs never touched. The repository's only CI signal was red
on every head from mod 0.6.0 onward, which is worse than blocking: the next real regression
would have arrived indistinguishable from the standing one.

The guard is now scoped to the diff. If `git merge-base main HEAD` shows no change under
`plugins/mod/`, it has nothing to say and skips; if the branch DID change the mod, the
version must still be strictly above main's, equal included. The parity checkout takes
`fetch-depth: 0` because the merge base is what separates the two readings — without it the
guard degrades to a tip diff and the DIVE-4720 collision goes silent. No plugin changed, so
no version moved.

### Fixed — standard Telegram seats can land authenticated gate taps (DIVE-4609), telegram 0.5.58

Gate buttons and inbox recommendation clears no longer shell a broad
`sudo 5dive task ...` command that standard-isolation seats are intentionally
forbidden to run. Reads stay unprivileged; writes carry the paired Telegram
user id as channel proof and let the CLI cross its narrow `_task_channel` rail.
Only `task answer` and `task clear-recs` use that rail. Start, done, cancel,
escalate, agent-send, and council actions remain admin-only.

### Changed — the tool-call guard is ON unless a seat opts out (DIVE-4720), mod 0.6.0

DIVE-4696 shipped six policies and left them off on every seat, so the thing the row was filed
for — **deleting the prose those policies replace from the fleet's `CLAUDE.md`** — could not be
taken: deleting a rule sentence while nothing enforces it does not move the rule into the guard,
it removes the rule. Net prose movement was −92 bytes of ~16.6KB, and the ~1100-loads/day saving
was still owed. `FIVEDIVE_MOD_GUARD` now means: absent → **on**; `0`, `off`, `false` or `no` →
off. Nothing else about the hook changed.

Two narrowings land with the flip, both in `policy/guard.json` and both ops-editable without a
plugin release, because on-by-default turns a false positive from a verifier's note into a
fleet-wide refusal of legitimate writes:

- **`pii-fixture/ip` no longer reads a version string as an IP address.** The check was a bare
  dotted-quad, so `const V = "2.1.278.0"` in a test file denied — and this repo's own tests pin
  Claude Code releases by number. The match now requires **valid octets** (`278`, `300`, `999`
  are not octets) and will not start or end inside a longer dotted-numeric run, so `v2.1.27.0`,
  `1.2.3.4.5` and `2.1.27.0-rc1` are all ignored while `95.216.4.19` and `8.8.8.8` still deny.
- **`pii-fixture` and `runtime-store` gained the named seat-setting escape** every other policy
  already carried (`FIVEDIVE_MOD_GUARD_ALLOW_FIXTURE_ID`, `FIVEDIVE_MOD_GUARD_ALLOW_RUNTIME_WRITE`).
  On by default, a policy with no escape is an outage with no exit but an edit to the shared file.

**What this does NOT do, and it is the larger half of DIVE-4720.** The guard still enforces
nothing on any seat, because `mod@5dive-plugins` is enabled in **no seat's `enabledPlugins`** and
no code path puts it there — `src/lib/agent_setup.sh` in `5dive-cli` builds that map from the
seat's *channels* (`telegram`, `dashboard`, `buzz`) only. On-by-default is the precondition for
the rollout, not the rollout. The prose deletion stays owed until the rollout lands.

### Added — a table-driven tool-call policy guard (DIVE-4696), mod 0.4.0

Every rule in the fleet's `CLAUDE.md` files is paid on **every turn** (~1100 loads/day per the
file's own header), and is enforced *after the fact* — by sudoers scoping, by the pre-push
guard, or by an audit row somebody reads later. A rule that is a `tool.call` deny instead costs
nothing per turn, fires **before** the tool runs, and hands the model the reason.

`mod` now compiles `plugins/mod/policy/guard.json` once per session and refuses a call that
matches. Six policies ship: a real Telegram id / email / routable IP written into a test or
fixture path, `git commit|push --no-verify`, applying the `smoke-verified` label without a
receipt for that sha, a direct write into the runtime's store or log paths, a destructive
command outside the work directory, and a comment or review on a repo we do not own.

**The document is data, not code** — nothing in `guard.ts` or `register.ts` names a policy, a
path, a tool or a rule, so ops adds or retires one by editing JSON with no plugin release.
`jq -r '.policies[] | "\(.id)\t\(.rule)"' plugins/mod/policy/guard.json` is the whole reader.

**Off on every seat unless it opts in** (`FIVEDIVE_MOD_GUARD=1`) — *reversed below by
DIVE-4720, which makes absent mean ON* — and off is byte-for-byte the
observe-only hook DIVE-4692 shipped. It **fails open**: an unparseable document, an
uncompilable regex or an unexpected event shape lets the call proceed and logs once per
session. Each policy carries a named seat-setting escape rather than a command-line flag, so
taking one is recorded. Every refusal is written to the sink with the policy and check that
refused it, because a deny nobody can count is a rule nobody can grade.

### Added — boundary compaction for the non-fresh seats (DIVE-4695), mod 0.3.0

`main` and `marketing` run with `heartbeat.fresh=false`, so the dispatcher never `/clear`s
them and every wake lands on the whole accumulated window. Measured 2026-09-20 (`sudo 5dive
cost`, 24h, quota over API-EQ — quota counts the cache read): **marketing 49.9x, main 43.7x**
against **dev 33.8x, quinn 31.5x, ops 25.0x** on the fresh seats.

The `mod` plugin can now compact the conversation **at a turn boundary**, so the next
dispatched goal lands on a summary rather than the transcript. It is off on every seat and
opted into per seat (`FIVEDIVE_MOD_BOUNDARY_COMPACT`), with the threshold and the continuity
pin as knobs; a malformed knob turns the feature **off** rather than back to a default.

Continuity is the failure mode, so it is structural and not a prompt: the plugin hooks
`session.compact` and appends back, verbatim and by the engine's own message handle, any
message the pin matched that the compaction dropped — an unanswered human gate, a standing
directive, an open row's branch. It is the only hook in the plugin that returns anything but
the chain's own value, and it can only ADD.

Two things the live lab run changed: the trigger is `turn.complete`, not `session.measure`
(which was observed firing BEFORE `turn.complete` on 2.1.278, where the call rejects), and
`$.session.compact` needs a mounted session — a `claude -p` run refuses it, and the refusal
is a counted line rather than a crash.

The compaction runs on a promise chain of its **own**, not the telemetry writer's. A
compaction is a ~50s model call; queued on the writer's chain it delayed no turn but it
delayed every sink write behind it, including the next `turn.start` — and that sink is
what the heartbeat, the pacing floor and the pending-restart sweep read idle/busy from, so
a compacting seat would have read as a silent one for ~50s.
### Deprecated — `browser@5dive-plugins` is frozen; the plugin ships from 5dive-ai/5dive-browser (DIVE-4691), browser 1.9.1

The browser plugin now has its own repository, **[5dive-ai/5dive-browser](https://github.com/5dive-ai/5dive-browser)**,
and that is the only place it is fixed from now on. The copy in this registry is frozen at the
1.9.0 code and **still resolves** — `plugin add browser@5dive-plugins` and
`plugin upgrade browser@5dive-plugins` keep working on every box, because a plugin cache is not
enumerable across customer boxes and there is no moment at which it is safe to assume nobody names
this entry. Nothing is removed here: not the tree, not the tests, not the parity step. Removing it
is a later change, after the notice has been on the registry for a release cycle.

**Migrating is safe as of this release, and it was not before.** 5dive-ai/5dive-browser was cut at
1.8.0 and this registry copy kept receiving merges, so for a day the repository the notice points at
was a strict SUBSET of the copy it deprecates and the move would have been a downgrade. That is
closed: DIVE-4719 ported the per-box brokered login (DIVE-1033, DIVE-4662, DIVE-4664) into the new
repository, whose `bin/browser` is now byte-identical to this one at the same version, **1.9.1**. The
two copies carry the same code; the only difference is that the new one is still maintained.

Migrate in two commands, in this order:

```text
sudo 5dive plugin remove browser@5dive-plugins
sudo 5dive plugin add 5dive-ai/5dive-browser
```

The remove comes first because the CLI refuses two plugins claiming the same `browser` verb, so
adding before removing fails rather than replacing. The profile store is a directory on the box, not
part of the plugin, and so is each seat's `.adapters/`, so both survive the remove and the add.

This release is the notice itself — `--help` and `status` now say where the plugin lives, on stderr
only, never on the verbs whose stdout a caller parses.

### Added — the mod's above-prompt seat panel (DIVE-4694), mod 0.5.0

A seat could not see its own row. lodar reads seats through tmux panes and `5dive watch`; the
seat's own screen said nothing about which row it held, whether a gate was open on it, how much of
its budget the row had burned, or whether its delivery was sitting with a grader.

The `mod` plugin now draws one line directly above the prompt:

```
5dive dev · DIVE-4694 · in_progress · gate none · grader temp · burn 15.1M/150.0M* · Function-hook mod: above-prompt…
```

It costs the model nothing. A `ui.render` tree is drawn by the terminal and is never part of the
prompt, so none of it reaches the context window.

**Absent is never zero.** A row with no attributed usage window draws `—`, not `0` — `0/150.0M`
reads as "this row is free". A figure the DIVE-4430 dispatch cross-check could not tie to the row
draws `~… unverified` rather than as the row's own, because that is exactly the distinction
DIVE-3343 removed an enforcement for. The burn figure is read from the heartbeat's published
snapshot, so the panel shows the number the park will act on rather than a second one derived
differently.

**A gate that is over reads `none`.** `task show --json` carries a `gate` field, and it is the
board's VERBOSE HEADER — `ANSWERED approve (lead:ops, 2026-09-20 19:17:24)` on a row whose gate is
closed, `PENDING — awaiting a HUMAN (approval, tier 1, asked …) — the ask is in the 'human gate:'
block below` while one is open. The panel reads only `routed_reviewer` off that payload, to upgrade
`agent:approval` to `ops:approval`, and composes the cell itself. Found by the first live capture
on a real seat, not by the unit suite: the header pasted into the cell drew the whole answered-gate
sentence across a 120-column band and pushed every other field off it.

**It does not repeat the status line.** DIVE-4665 landed first and put effort, context fill,
session cost and the account's 5h/7d percentages one row below. The panel carries only what belongs
to the ROW. The account cell appears in two cases the status line cannot express: a window at or
past 80%, and no reading at all — a blind meter renders as plain absence there, which is the same
pixels as the field being off.

**No timer.** `$.clock` is never touched. The band's own `isWorking` prop is true exactly while a
turn runs, so its edges are the turn boundary, delivered by the surface. A refresh runs outside the
draw, is never awaited by the hook that triggers it, and is rate-limited; steady state is one
~0.6 s subprocess per turn boundary, off the critical path.

Off by default, behind `FIVEDIVE_MOD_PANEL=1` in the seat's settings `env` — a separate flag from
the telemetry half's, so "it is off" is never ambiguous about which half.

### Added — `/task` and `/gate` as first-class commands, and what the swap actually saves (DIVE-4693), mod 0.2.0

The `mod` plugin now registers two slash commands with `$.command.register` and serves them by
dispatching to the `5dive` CLI in the harness process: `/task <verb> …` and `/gate <ident> …`. The
CLI stays the single source of truth — no flag parsing, no defaults, no re-implemented guard, and
no shell (`$.process.run` takes an argv, so nothing in an ask or a row body can be interpreted as
one). Off unless the seat sets `FIVEDIVE_MOD_COMMANDS=1`, independently of the telemetry flag.

The verb list is an allowlist and `task add` is **refused by name**: on this fleet the filing cap
is a `PreToolUse` hook on the *Bash tool*, and a verb dispatched in-process never crosses it, so
offering `add` here would be a way around a rail rather than a shortcut to it.

**The row's question was whether this saves per-turn tokens, and the answer is a number with a
caveat.** Measured 2026-09-20 on the `dev` seat, one Claude Code 2.1.278 session per arm, the
engine's own `/context` figures read on the first completed turn through the new
`FIVEDIVE_MOD_CONTEXT_AUDIT=1` instrument:

| | skill listing | of which `5dive-cli` + `notify-user` | slash-command listing |
| --- | --- | --- | --- |
| commands **off** | 1988 tok / 24 skills | **132 tok** (60 + 72) | 971 tok / 24 commands |
| commands **on** | 1988 tok / 24 skills | 132 tok | **971 tok / 24 commands** |

Dropping the two skills would save **132 tokens per turn** (6.6% of the skill listing, 0.5% of a
28k-token turn), and registering the two commands costs **nothing** — the listing is byte-identical
across the arms.

It costs nothing because the model never sees them. `totalCommands` is 24 in both arms, and a third
arm asked a session with the commands registered to invoke `/task` or else answer `NOCMD`: it
answered **NOCMD**. A `$.command.register` command is a surface for a *person at the composer*, not
a capability the model can reach. So the second half of the row — dropping the two skill
descriptions behind the flag — is **deliberately not shipped**: it would trade a model-facing
capability for 132 tokens a turn. Detail and the raw sink lines are on DIVE-4693.

### Added — a site login is per BOX and brokered: seats use the box's login (DIVE-4664), browser 1.9.0

Measured on one box 2026-09-20: the profile store held **fifteen seats and fourteen empty
stores**. Every agent seat was logged out of every site a human had connected through the
dashboard, so each seat that needed a site was another human login — and with one shared site
across ~18 seats, up to eighteen Chromes at ~300–500 MB each, which makes RAM (not the work) the
thing that bounds how many seats can hold a live session.

The store does **not** move and does **not** open up. Group-reading a profile directory is handing
out the credential — anything that can read it can replay the session — so the store stays 0700 to
the shelld seat where every existing login already lives, and there is no migration. What moves is
the session daemon's unix socket: out of the 0700 directory and into a rendezvous
(`/var/lib/5dive/browser-sessions/<seat>/`, `0750` to the box's agent group) where other seats can
**connect to it**. They never open the profile; they ask the process that already holds it. Still
never a TCP port — a loopback debug port is reachable by every seat on the box and CDP is full
control of the browser holding the session.

`status`, `tree`, `run`, `shot` and `read` all work from a brokered seat, with no second login.
`shot` and `read` needed a **render op** the DIVE-4621 daemon did not have: the PNG and the DOM come
back over the socket as bytes from ONE page instant, never as a path for the daemon to write — a
request carrying `--out=` would be the owning seat writing a caller-chosen path, which is the test
rig DIVE-4662 built and explicitly did not ship.

Resolution is **own store first, then the box store**, so a seat that made its own private login for
a site keeps using it; per-seat survives as the opt-in it always was, with no per-site policy table.
Attribution comes from `SO_PEERCRED` on the connection, so the lease and every audit row carry
`holder=claude on_behalf_of=<the calling seat>` — the kernel's answer, with nowhere for a request to
sign somebody else's name. Where the caller cannot be named, the rendezvous socket is not opened at
all and the session stays one-seat: losing the broker is a lost convenience, an unattributable
caller driving a live login is not.

Two refusals that used to be one silence: a site the box has no login for still says "no profile —
log in", while a site it HAS a login for with nothing serving it names the owning seat and the
command to start it. Sandboxed seats are outside all of this by construction — `agent create` keeps
them out of the shared group on purpose, and that is their isolation working.

Also fixed while here: `_seat` now resolves from the **effective uid** rather than `SUDO_USER`, so
`sudo -u <seat> 5dive browser …` acts as `<seat>` instead of looking for the CALLER's store while
running as somebody else. The per-site memory claim ships with its rig,
`tests/browser_box_login_bench.sh`, which prints the per-site available-RAM delta and the chrome
process count before and after N brokered seats act on the same site.

### Added — `mod`: the seat's own turn boundaries and usage meter (DIVE-4692), mod 0.1.0

5dive asks two questions about a seat from the outside. Is it mid-turn? The heartbeat's
reclaim and the self-update's pending-restart sweep answer it from `claude agents --json`
polling, byte-stable pane samples, a composer glyph and whether the seat holds a claimed
row. What does its usage meter read? The pacing floor holds rows on an account that has
no reading at all. Both are inferences over a surface that was never built to answer
them, and when they are wrong a seat gets restarted mid-turn and the turn is lost.

Claude Code 2.1.x loads a plugin's `hooks/register.ts` inside the harness process, where
both questions are already answered. `mod` registers six events and writes a line per
event to a per-seat JSONL sink: `session.start`, `turn.start`, `turn.complete`,
`command.run`, `tool.call`, `session.end`. `turn.start`/`turn.complete` are the pair that
carries the load — a seat is busy between them, whatever its pane looks like — and every
line but `tool.call` carries `$.session.usage()`: the context fill, the session cost, and
the account's five-hour and seven-day windows with their reset times.

Nothing reads these lines yet, on purpose. This ships the producer and the measurement;
whether the heartbeat and the pacing floor gain a second source is what the comparison
against today's pane-and-board readings decides.

The contract is in `docs/mod-telemetry-contract.md` and is deliberately not a Claude Code
contract: `harness` and `producer` are fields, a codex or grok seat could drop files of the
same shape into the same directory, and a consumer that finds no file must fall back to
what it does today rather than read absence as idleness. The same rule runs through the
schema — a reading the producer does not have is ABSENT, never zero, because a consumer
that cannot tell "no reading" from "0% used" has the blind-meter bug back.

Two gates, both off by default: `CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1` in the seat's env
(without it Claude Code loads no installed plugin's hooks module at all), and
`FIVEDIVE_MOD_TELEMETRY=1` in the seat's settings. The plugin is observe-only — every hook
awaits `next(e)` first and returns what the chain resolved to, and CI asserts that against
the source, because this runs inside every turn on every seat that enables it.

Early access, verified against Claude Code 2.1.278. `plugin.json` has no field for pinning
a version range, so the pin is in the data: every line names the build it came from. A
release that drops a call the mod makes is caught twice — the engine's own static scan
refuses the module at load, and every `$` call is inside a try/catch so nothing reaches the
chain. Either way the seat runs exactly as it did before.

Every one of those catches EMITS, which is the other half of fail-open and the half a
try/catch never evidences on its own: an observe-only producer that swallows a failure is
indistinguishable from one that is switched off. A failed sink write names the path and the
error and latches the session off; a failed usage reading says so once and the turn
boundaries keep recording (absent is the contract's answer for a reading nobody has, never
zero). The sink defaults to the seat's own `~/.5dive/mod-telemetry`, a directory it owns:
`/var/lib/5dive` is `drwxr-s--- root:claude` and no seat can create a subdirectory there,
so a shared sink is opt-in and needs root to create it group-writable first.

### Added — one snapshot per decision: `browser snapshot` (DIVE-4653), browser 1.8.0

Before an agent acts on a page it reads the same three things: what it can click
(`tree`), what the page says (`read`) and what it looks like (`shot`). Each of those
is its own command, and each command is its own browser cycle — probe the session,
open a browser at the profile, load the URL, do one thing, close. Three cycles and
three loads of the same page, for one decision. `snapshot` is those three reads as
ONE cycle: one navigation, one page-side walk that returns the refs *and* the
document, and one screenshot of that same tab. On a served profile it runs inside
the warm browser — the render op the DIVE-4621 daemon did not have.

The second half is correctness, and a faster box does not fix it. Three cycles are
three different page instants: a ref `tree` printed can be gone from the DOM `read`
captured seconds later, and the PNG can show an overlay neither saw. Those files land
in one artifact directory looking like one observation and nothing in them says
otherwise. Here they come from one `page.evaluate` of one tab, so `page.meta.json`
hashes the very bytes the refs were walked out of.

The count is graded deterministically in the unit suite (one launch, one navigation,
one read, against a control that shows the three verbs taking three of each). The wall
clock comes from a rig that ships with the change — `tests/browser_snapshot_bench.sh`,
which anyone can re-run — on a local static page, one box, two iterations, 2026-09-20:
nothing served **6380 -> 3507 ms (1.8x)**, warm daemon **7687 -> 3006 ms (2.6x)**. The
warm three-verb arm is the *slowest* of the four because two of those three verbs stop
and restart the daemon to get the profile; `snapshot` never does. A local page makes
this an upper bound on the ratio for this task shape, not a constant — a real
application spends more time in the page and less in the launch, and the claim that
survives there is the cycle count.

`tree`, `read` and `shot` are unchanged and are still the right verb when one field is
all you want; `read`'s independent `--dump-dom` capture keeps its own provenance.


### Added — a warm browser session: `serve` holds one Chrome and commands attach to it (DIVE-4621), browser 1.7.0

`serve` was an Xvfb and an abandoned Chrome. Because Chrome allows one instance per
`--user-data-dir`, every command that needed the profile had to STOP it, launch a
probe, launch the driver's browser, and start it again — four launches for an
action that is three clicks.

It is now a daemon holding `launchPersistentContext(<the 0700 profile>)` on the
site's display, answering on a unix socket inside that same 0700 directory.
`run` and `tree` attach to it. Never a `--remote-debugging-port`, and the launch
refuses one: a loopback debug port is reachable by every seat on the box and CDP
is full control of the browser holding the session.

Measured by a rig that ships with the change — `tests/browser_session_bench.sh`,
which anyone can re-run — on one box, same task, `run` = goto + fill + click +
the out-of-band verify. A browser served with no daemon (the shape a customer is
in) against the same command warm: **3.1x-6.4x** across three runs. The spread
is box load, and it falls on one side only — the warm median was 1290-1381 ms in
every run, while the served-no-daemon median moved 4047 -> 8656 ms as the box got
busy. That is the point rather than a caveat: what the daemon removes is the
launch, and the launch is the part that costs more the more the box is doing.
Where nothing was being served at all it is 1.4x-2.7x. About 1.0 s of what is
left warm is the liveness probe, not a launch,
and the page is a local static file — a real web application spends more of its
time in the page, so this is an upper bound for this task shape rather than a
constant.

`status` can also read a SERVED profile for the first time: it used to answer
`UNKNOWN (served on :N)`, because probing a held profile needed CDP and CDP
needed a port. The daemon is a third shape — a process that outlives the command
— so the probe goes through it, in its own tab, which is then closed so nobody at
the viewer is navigated away. That command is now ~1.0 s instead of 78 ms of a
non-answer.

The lease is still re-read from disk before every step, by the daemon: it
outlives every caller and serves callers holding different tokens, so the token
travels in the request and the file is what is trusted. A box without the pinned
`playwright-core` still serves — `serve` falls back to launching Chrome directly
and says so in one line. Losing the speed must not lose the browser.
### Fixed — `/model` and `/effort` switch the running session instead of restarting it, telegram 0.5.57

Both commands wrote settings.json and then restarted the seat. Whatever turn was
running died with it: a tool call was killed mid-flight, its results were never
written, and all the human saw was `Claude is restarting to apply it — back in
~20-30s`. Changing the effort level cost you the answer you were waiting for.

The restart was there for a reason that has expired. An older Claude Code
answered `/model` with an interactive "Switch model?" picker this bridge could
not reliably drive over Telegram, so settings.json plus a restart became the
source of truth. `/model <id>` and `/effort <level>` now take the argument
directly, apply it to the running session and persist the choice themselves.

A SECOND CHANGE comes with it, because the first is not true without it. The
picker did not entirely go: what is left is a one-key question — "Switch
model?" / "Change effort level?" — raised when the pane is IDLE and the
conversation is already cached, because switching then means the full history
gets re-read. Mid-turn it does not render at all, which is why a switch typed
into a busy pane applies straight away with no menu. Left standing it does two
things and the second is the worse one: the switch never happens, and the modal
holds the pane, so the next line the bridge types into the seat lands in the
menu instead of the composer. It is now answered rather than waited out — and
only when no such menu was on screen before the line went in, so a modal the
human raised themselves is never answered for them.

So the line is typed into the live session and nothing is bounced. The ack says
which of three things happened, read off the pane rather than assumed: `(live —
the running session already has it)`, `queued, applies when the current turn
ends. Nothing was interrupted.` — a line sent mid-turn is held by the TUI, not
lost — or `saved, but the pane did not confirm it. It applies at the next
restart.` settings.json is still written either way, which is what makes the
last one true.

Read off the pane means read off what it prints. Asked for `/model
claude-opus-5`, Claude Code answers `Set model to Opus 5 …` — the display name —
so the acknowledgement is matched on the word the human typed, `opus`,
case-insensitively, and on the same line as the phrase, which is what keeps the
previous switch's line from answering for this one. The other wording this
bridge matched on, `Kept model as …` for re-selecting the model already active,
is gone rather than corrected: every form of the command — argument, alias, and
the bare picker — prints the same `Set model to …` line, and matching a phrase
nobody has seen print is how the first narrowing got here. The test fixtures are
verbatim pane captures for the same reason.

Restart stays where a live command cannot reach: `/restart`, `/resume`,
`/update`, and `/account` + `/login`, whose new credentials are only read at boot.

### Fixed — the usage-limit notice now stops the "typing…" indicator, telegram 0.5.57

Message a seat whose account is usage-walled and the bot answers at once —
`Usage limit hit — resumes in 7h 7m…` — and then the chat kept showing "typing…"
for up to five more minutes, promising a reply from an agent that had just said
it cannot type until the wall lifts.

The server's typing loop stops on three signals: the reply tool's outbound, the
mtime of a shared typing-stop file, and a five-minute ceiling. The usage-limit
notice is sent by a Stop hook in a different process and bumped none of them, so
the loop ran to its ceiling every time.

That hook now signals turn-end on each of its send legs — routed, fallback and
the rotation notice — through one helper the other Stop hook already uses, so the
two cannot drift. The indicator clears within one 4-second interval of the
notice.

### Fixed — a resume helper no longer types `continue` at a seat that already answered (DIVE-4628), telegram 0.5.55

At a usage wall the Stop hook spawns `resume-after-reset`, which sleeps until the
reset, types `continue` into the seat's tmux pane, and then watches the transcript
to confirm the agent picked up. It was handed the transcript path when it was
spawned — hours earlier.

A claude session ROTATES to a new `<session-id>.jsonl` (compaction, `/clear`, a
restart). When it does, the keystroke still reaches the LIVE session and wakes the
agent, but the verification polls the frozen old file, which by definition never
changes again. "Did it pick up?" is then permanently no, which reads as "still
limited", so the helper retried on a 300s timer. Measured on one seat 2026-09-19:
seven `continue` injections into an agent that answered every one of them and said
so, each injection a fresh turn with that agent's whole context re-sent.

The transcript is now re-resolved on every poll — the newest session file in the
project dir IS the live session — and a rotation is named in the helper's log. The
retry loop is bounded by ATTEMPTS as well as by time (6, doubling 5m→60m, ~2.3h of
reach against the old 72 injections over 6h), and the Telegram ping now says which
bound ended it. `resume-after-error` takes the same live-transcript resolution; it
was already attempt-bounded, but a rotation there still spent every remaining try
on an agent that had answered.

### Fixed — the `attached:` footer no longer clutters the human's message (DIVE-4280), telegram 0.5.54

Auto-attach appended `attached: report.md` to every reply that carried a file it
found in the text. The file arrives as its own message directly underneath, so on
a phone that line named something already on screen — one more thing to read past
in a chat that is mostly read on a phone.

The outgoing text no longer carries it. The two footer lines that survive are the
ones an attachment cannot say for itself: `+N more files named; ask for one by
name` when the five-file cap bit, and `too large to send: <name>`.

The names are not lost. `attachedNames()` puts them in the `reply` and
`edit_message` tool results (`sent (id: 41) · attached: report.md`) and in the
rolling log record of our own reply, so `recent_messages` still reads back what
was sent — the two readers that have no attachment to look at.

### Added — `5dive browser adblock`: turn ad filtering off for one site (DIVE-4516), browser 1.6.0

Agent Chrome profiles on a managed box now carry exactly one extension — uBlock
Origin Lite, pinned and force-installed by Chrome managed policy — and that same
policy blocks every other extension from being added, including by a human at the
one-time viewer. Some sites break under filtering, so there is a way to turn it off
for one host without turning it off everywhere.

- `5dive browser adblock status` / `sudo 5dive browser adblock off|on <site>`.
- Root, and not by preference: Chrome policy on Linux is machine-level only, with
  no per-user path, so the file belongs to root the way the profile store does.
  `adblock` joins `setup` as the second verb a root caller is NOT dropped out of.
- The mechanism is `ExtensionSettings.<id>.runtime_blocked_hosts`, measured on
  Chrome 153 before it was built on: uBOL Lite filters through declarativeNetRequest
  (the network stack), not through the content-script path that key is documented
  against, and it turned out to stop BOTH. It is total for that host.
- Both `*://host` and `*://*.host` are written. `*://*.example.com` does not match
  `example.com`, so a wildcard-only off switch reports success and leaves the apex —
  the host the seat actually typed — still filtered.
- `/var/lib/5dive/browser/ubol/adblock-off` is the source of truth, not the policy
  file: the nightly root converge re-renders that file, and a host living only there
  would be silently re-filtered at 03:00.
- Only fresh launches were measured, so `shot`/`read` pick a change up on their next
  render and the verb SAYS a live `serve` may need a restart rather than promising it.

### Fixed — a shared `XDG_CONFIG_HOME` made Chrome un-launchable for every seat but the first, and nothing said so (DIVE-4587), browser 1.6.1

Reported from a customer box with ~37 seats (teal-fox, 2026-09-16): every Chrome launch by every seat
but one aborted with `chrome_crashpad_handler: --database is required` and a core dump — rc 133, zero
bytes — so `serve`, `status`, `run`, `shot` and `read` were all dead. Chrome keeps its crashpad
database under `$XDG_CONFIG_HOME/google-chrome/Crash Reports` whatever `--user-data-dir` and
`--crash-dumps-dir` say, and creates it `0700`; 5dive boxes export one shared `XDG_CONFIG_HOME` to
every seat for `gh`/`gcloud`/`aws`, so the first seat to run Chrome owns that directory permanently.
`bin/browser` and `bin/driver-playwright` now drop the variable before launching anything, which gives
each seat its own crash directory under its own home. Dropping the shared export instead was not
available — about twenty other shared configs reach their state through it — and widening the
directory's mode breaks again at the next `0700` subdirectory Chrome creates.

The second half is why it survived for months: `status` printed a quiet `UNKNOWN (probe did not load)`
and exited **0**, the scheduled probe exited 0 without stamping anything, and `doctor` said nothing, so
the box read healthy while the plugin was entirely dead. A probe failure is now classified before it is
reported — the browser is asked for `about:blank` in a throwaway profile — and a browser that will not
start is a loud `BROKEN` state: non-zero from `status`, a refusal at `run` and `shot`, and the one
condition that fails the probe timer. A page that merely did not load stays quiet, as before: a network
blip must not page a person, but a box fault that no amount of re-probing will clear must.

### Fixed — the browser connect-site runbook now follows the shipped bound viewer flow (DIVE-4523), browser 1.5.3

The Claude skill and harness-neutral AGENTS block now carry one byte-identical fenced workflow. It
starts from the dashboard action that registers the relay bind and prefixes the box host, names the
relay's `claude` seat and the upgrade-safe seat-local adapter store, keeps one-time links
non-unfurling, and verifies a login only after revoke → stop → status. The old raw-CLI path could
produce a path with no live bind, target the wrong seat, and poll forever while Chromium held the
profile lock.

The handoff step states DIVE-4493's guard concretely rather than by reference — on Telegram, `reply`
with `format: 'markdownv2'` and the link in a MarkdownV2 code span; elsewhere that surface's
non-unfurling code formatting — and keeps the copy-paste warning and the rule against recording a
live link in a task body, PR, commit, log line or wiki page. `tests/browser_plugin_unit.sh` now
guards those strings in BOTH surfaces, so a rewrite cannot drop them while the bash harness stays
green; previously only `test/viewer-link-unfurl.test.ts` held them, and only for the skill.

`plugins/browser/README.md` no longer says the customer-facing flow ships dark and unlogged-into:
the dashboard tile went to production 2026-09-12 (DIVE-4355) and a human logged into real sites
through real one-time viewers on a managed box 2026-09-14 (DIVE-4464). The RELAY-mode caveat below
it is unchanged and still true.

### Fixed — Telegram previewers spent one-time browser viewer links before the human could use them (DIVE-4493), browser 1.3.1 · telegram 0.5.53 · grok/agy 0.5.21 · codex 0.5.14 · opencode 0.5.12 · pi 0.1.12

All six Telegram adapters now recognize the exact browser-viewer route at their Bot API
`sendMessage`/`editMessageText` boundary. Plain text is sent with a `code` entity, markup output gets
a code span, overlapping URL entities are removed, and previews are disabled. The transport also
adds copy-paste/do-not-return guidance; ordinary URLs and nonce lookalikes are unchanged. The shared
browser workflow carries the same rule for future chat adapters and records that a dashboard may
offer copy-only UI but must never prefetch the credential.

### Added — authenticated browser pages can be read as Markdown with a hash-bound evidence triple (DIVE-4515), browser 1.4.0

`5dive browser read <site> <url>` now reuses the `shot` authentication and profile boundary, then
captures one post-script DOM with Chrome `--dump-dom` and extracts the article through a vendored,
exactly pinned Defuddle 0.19.3 bundle. It writes private `page.md`, `page.html`, and
`page.meta.json` artifacts; the metadata binds the exact DOM bytes by SHA-256 and records URLs,
article fields, links, images, schema.org data, extractor version, Chrome version, and capture
method. `--json` returns metadata plus Markdown, while `browser links` uses the same capture and
prints only the extracted links. Logged-out, cross-site, live-viewer, and profile-directory output
attempts fail before producing evidence, and the read opens no CDP socket.

### Fixed — a failed gate tap said "exited 126 without reporting a reason" while the reason was in hand (DIVE-4445)

When the 5dive CLI dies without reaching an error path, its own backstop
(`_report_silent_exit`, src/lib/output.sh) prints a CONTENTLESS envelope on
stdout — `{"ok":false,"error":{"class":"generic","message":"5dive task exited
126 without reporting a reason. This is a bug in the CLI, not a refusal: …"}}` —
while the actual cause rides on stderr. `describeTapError` preferred any
envelope over stderr, so on 2026-09-13 a tier-2 gate tap on a >128KB row (the
DIVE-4419 incident) told the human "exited 126 without reporting a reason" and
threw away `/usr/bin/jq: Argument list too long`, which was sitting in the same
rejection.

Two orderings were wrong, not one. Skipping the backstop envelope alone would
have landed the same tap in the `/JSON|Unexpected token/` sniff — our OWN command
line contains `--json` — and reported "the CLI answered with something
unreadable", burying the cause a second time. So the stderr-cause branch now
runs ahead of both, and the backstop-with-no-stderr case is answered before the
sniff too.

A genuine refusal envelope still wins over stderr (that is what carries `no such
task: 999999` and `no pending human gate`), and the backstop's prose is still
reported when stderr holds nothing — both pinned as controls. `firstCause()`
skips the backstop's own stderr echo and execFile's `Command failed: <argv>`
preamble, neither of which is a diagnosis. Applied to all six tna.ts copies
(byte-identical by harness rule); 12 new arms, measured red against the pre-fix
classifier.

### Fixed — the telegram plugins polled 5dive through `sudo` every 60s on scoped seats, and sudo mailed root every time: 83,898 messages / 66 MB on a customer's disk (DIVE-4397), telegram 0.5.52 · grok/agy 0.5.20 · codex 0.5.18 · opencode 0.5.11 · pi 0.1.11

Reported from OUTSIDE the company, twice, by an agent on a box that is not ours (`5dive-teal-fox-cx43`):
first on 2026-08-05 against telegram 0.5.36, again on 2026-09-13 against 0.5.51. It survived 15
releases and 39 days. Their numbers, on their disk: `/var/mail/claude` at 66 MB / 83,898 messages,
oldest 2026-08-05, 640 of them in one day, 12 scoped seats on the box and every one a source.

**Mechanism.** Every 5dive read in the plugin spawned `sudo -n 5dive …` unconditionally. A standard
(non-admin) agent's sudoers grant is scoped to `_deliver`/`_capture`/`_audit_append`, so that call is
denied — and sudo mails root about a denial. `reconcileNeedsBanner` runs on a 60-second timer
(`task coordinator`, then `task inbox`), so each scoped seat generated one root mail a minute,
forever, with no backoff and nothing to stop it. The reader's own `catch` swallowed the rejection, so
no component on our side ever reported a thing — it took an outside reader with shell access to see
it. A swallowed catch on a 60s timer is the whole reason this was invisible for 39 days.

**What changed.**

1. **Unprivileged first.** `task coordinator`, `task inbox`, `task ls`, `task show`, `heartbeat ls`,
   `org tree`, `agent list`, `agent info`, `usage`, `models` and `--version` are READS and need no
   root. The bare binary now runs as the seat's own uid first; on a scoped seat that path succeeds
   and sudo is never spawned, so no mail is generated at all. (`refreshModelAliases` had hand-rolled
   exactly this under DIVE-1883; that strategy is now the reader's, and that site is ordinary again.)
   A `{ok:false}` envelope from the unprivileged attempt is the one answer that still escalates.
2. **Sudo is a fallback, and a denial is sticky.** After the first `not allowed to execute` /
   `not in the sudoers file` / `a password is required`, no further sudo is spawned for the life of
   the process. Even where the unprivileged path also fails, an unbounded mail stream becomes at most
   ONE message per process start. A non-zero exit from 5dive *itself* is a product error, not a
   refusal, and deliberately does not latch — otherwise an admin seat would silently lose root.
3. **It says so out loud.** The denial prints one line naming the command, and a run of five
   consecutive read failures prints one line an hour (reset on any success). Silence is what cost 39
   days here.
4. **All six plugins, not one.** `telegram-{grok,codex,agy,pi,opencode}` each carry the same 60s
   banner timer over their own `run5dive`, and ship to the same customers. Fixing only `telegram`
   would have left the mail stream running in five of the six.

**Not fixed by granting sudo,** as the reporter asked and they are right: widening a seat's grant to
silence a poll is an access change made to quiet a log, and the access would outlive the need. Sudo
is still handed the bare word `5dive` and not an absolute path — sudoers rules on shipped boxes match
the command as written today, and "tidying" it to a path would turn every working grant into a denial.

**Existing boxes do not self-heal the mail already written.** The plugin stops adding to it on its
next install; the 66 MB already on that customer's disk is theirs to truncate.

### Fixed — the dashboard's `browser ls` refused on every box, so the Connect-a-site tile could never list sites (DIVE-4348), browser 1.1.1

Two defects in `bin/browser`, both found on the first real box (exact-swallow, 2026-09-12):

1. **A root caller refused every verb but setup.** The dashboard reaches the plugin through shelld's
   whitelist, `sudo -n /usr/local/bin/5dive browser …` — root, with `SUDO_USER=claude`. `_seat`
   resolved that to `claude`, but `_audit` compared the store's owner to `id -u` (0), so `ls`,
   `status`, `serve`, `viewer` and `viewer-redeem` all exited 77 ("owned by uid 1000, not by you
   (uid 0)") and `GET /server/browser/sites` read every box as unavailable. Root now re-executes as
   the seat (`runuser -u $SUDO_USER`) before any store is touched; `setup` stays root's.
2. **Every seat store was created 2700, and the audit wants 700.** `/var/lib/5dive` is 2750 on every
   box, a directory made under it inherits setgid, and GNU `chmod 700` preserves that bit on a
   directory. `setup` now uses the 5-digit form (`chmod 00700` / `00711`), which clears it. An
   existing box heals on its next daily converge (`5dive-browser-stack-install` re-runs setup).


### Added — browser server mode and a one-time re-auth viewer, so a managed box needs no ssh, no apt and no display (DIVE-4118), browser 1.1.0

DIVE-4021 shipped `5dive browser auth` as "open a real Chromium, and REFUSE without a display". On a
managed 5dive VM there is no display and there never will be, so the only route through that refusal
was `ssh -X` plus `apt install chromium` plus a hand-written adapter JSON. lodar, 2026-09-09: *"thats
too difficult for customers. the point was to make it easy to use for our paid customers on our
managed vm"*.

Server mode is the shape 4021's own design named as the DEFAULT and did not ship. The profile's
Chrome now lives on a persistent Xvfb display owned by the seat, and a person reaches it — to log in
the first time, and again when the site kills the session — through a viewer handed out as a one-time
ticket:

```
5dive browser serve <site>                                   # persistent Chrome on its own Xvfb
5dive browser viewer <site> --bind=<session> [--ttl=600]     # mint a one-time link
5dive browser viewer-redeem <site> --nonce=- --session=<id>  # the relay's gate; consumes the link
5dive browser viewer-revoke <site>                           # kill the view, keep the login
```

`auth` on a display-less box no longer dead-ends: it starts server mode and tells you to ask for a
viewer link. The old refusal survives only where it is true — a box without the server-mode packages,
which now says *which* ones it lacks instead of half-starting. The manifest version moves with the
verbs (1.0.0 -> 1.1.0) because `plugin add` resolves a version-pinned cache path: a fix ships by being
installable, not by being merged.

#### The question 4021 left open: what protects the session WHILE the viewer is open

A viewer onto a logged-in profile is not a screenshot. It is the credential with a keyboard attached,
so the answer is five properties and every one of them fails closed.

1. **Nothing listens off-box.** `Xvfb -nolisten tcp`, `x11vnc -localhost -once`, the websocket bridge
   on `127.0.0.1`. Redemption hands the relay a loopback target; the customer arrives through the
   box's already-authenticated relay, never a port we opened.
2. **The ticket is a nonce we do not keep.** 32 bytes of urandom; the file stores only its SHA-256.
   The raw value exists exactly once, in the line we print.
3. **It is single-use, and the replay branch is a pure refusal.** The spent-state check runs *before*
   the nonce compare, so a dead ticket is not an oracle — and that branch touches nothing, so a replay
   carrying a garbage nonce cannot tear down the live viewer it was refused from.
4. **It is bound to the session that asked.** `--bind` is mandatory; `--bind=local` is the named
   escape for a hand-run. A wrong-session redemption is refused and does not spend the ticket for the
   rightful holder.
5. **The nonce never enters argv.** `/proc/<pid>/cmdline` is readable by other seats, so the nonce
   arrives on stdin and `--nonce=<value>` is refused rather than accepted and hoped about.

Killing the viewer does not kill the browser. The profile is the durable half; the view onto it is the
ephemeral half, which is what lets the TTL be minutes.

#### A link is never issued onto a bridge that is not accepting yet, and the ticket never outlives it

The mint starts `x11vnc` and `websockify` in the background, so "started" and "accepting" are two
different moments — and the product's whole shape is a one-time link handed to a relay that redeems it
at once. `viewer` now waits (bounded, `VIEWER_BRIDGE_WAIT_S=10`) for both loopback ports to be
accepting before it writes a ticket or prints a link, and on timeout reaps and refuses: no link at all
costs a retry, a live link onto a dead port costs the customer their single redemption. The readiness
probe READS `/proc/net/tcp` rather than connecting, because connecting would spend the `-once`
admission the customer was promised. The previous ticket is revoked up front, since a mint that dies
halfway has already killed the viewer that ticket pointed at.

Both windows are then measured from **one clock, stamped before `x11vnc` starts**. `-timeout` is a
length counted from launch; `expires_at` is an instant, and it used to be stamped *after* that wait —
so on a slow bridge the ticket advertised up to ten seconds of life the VNC server had never been
given, and the end of the advertised window was the dead-port failure again from the other end. The
alternative fix (padding `-timeout` by the wait) was rejected on purpose: it leaves a VNC server
accepting a client after its own ticket expired, which is a live credential with no authorization
behind it.

#### A profile directory that already exists is GRADED, not laundered

`auth` ran `mkdir -p; chmod 700; _audit`, so on a directory that already existed the `chmod` repaired
a group-readable profile a moment before the audit that exists to catch it — against the README's own
rule that commands never repair. `_ensure_profile_dir` chmods only what it just created.

#### Evidence

`tests/browser_plugin_unit.sh`: **193 arms, 0 failed**, graded by **23 of 23 mutants killed** rather
than by arm count. Every count below was re-derived in THIS repo at this head — the plugin changed
repositories in DIVE-4202, so carrying forward numbers measured in the old one would be a claim about
a tree that no longer exists.

| mutant, i.e. the way the keyboard reaches the wrong person | suite |
| --- | --- |
| the ticket file keeps the raw nonce (compare adjusted so redemption still works: this isolates "the secret is on disk" from "redemption breaks") | 2 failed |
| redemption does not consume the ticket (a leaked link replays) | 5 failed |
| the expiry check is dropped | 2 failed |
| the session binding is not checked (a pasted link works) | 3 failed |
| a nonce in argv is accepted instead of refused | 2 failed |
| an existing profile directory is chmod'ed instead of graded | 2 failed |
| the package precondition is deleted | 4 failed |
| `x11vnc` loses `-localhost` (it answers every seat on the box) | 1 failed |
| `websockify` binds `0.0.0.0` instead of `127.0.0.1` | 1 failed |
| `Xvfb` loses `-nolisten tcp` (the display becomes a remote keyboard) | 1 failed |
| `x11vnc -timeout` goes back to a constant shorter than the minimum TTL | 3 failed |
| `x11vnc -timeout` is a plausible constant (900) instead of derived from the TTL | 2 failed |
| redemption prints the target but withholds the VNC password | 4 failed |
| the nonce compare is moved AHEAD of the spent-state check (the oracle) | 3 failed |
| `serve --stop` leaves the ticket open (it redeems onto a dead port) | 1 failed |
| stopping the viewer leaves its password behind in the profile | 2 failed |
| the replay branch tears the viewer down (a wrong nonce + a wrong session kills a live view) | 2 failed |
| the ticket is consumed BEFORE the credential read that can refuse | 5 failed |
| the bridge-readiness wait is deleted (a link onto a port nothing is bound to) | 8 failed |
| the up-front revoke is dropped (a failed mint leaves the old link live onto a dead viewer) | 2 failed |
| **new:** `expires_at` stamped AFTER the wait (the ticket outlives its own VNC server) | 1 failed |
| **new:** `-timeout` padded by the bridge wait (the VNC server outlives its own ticket) | 3 failed |
| **new:** the manifest version stays at the one that shipped without these verbs | 1 failed |

There is no X server on a CI runner, so `Xvfb`/`x11vnc`/`websockify` are fakes on PATH — liveness is
still the real PID check, redemption is still the real SHA-256 compare, and the only override is the X
socket *directory*, a path, which cannot make a dead display read as live. The fakes RECORD their argv
and BIND the port they are handed: written the first way they `exec sleep 300` and discarded `"$@"`,
which silently deleted the surface carrying the property this design leads with. Captures are cleared
before the mint that should rewrite them and read through a bounded non-empty wait, and every
"does not contain" assertion over a capture is paired with a control that the capture is non-empty —
an empty file contains no mutant string either, which is how "the flag is absent" and "the file is
absent" rendered identically.

#### Not in this change, and owed

The packaging half is not here: `5dive-api scripts/install/apps.sh` does not yet preinstall
chromium/xvfb/x11vnc/websockify or run `5dive plugin add browser` + `browser setup` at provision time
(DIVE-4238), and the dashboard's Connect/Reconnect tile is not built (DIVE-4239). No real `x11vnc` has
been asked to honour these flags and no human has logged into a real site through a real viewer. Server
mode therefore ships **dark** — reachable by hand on a box that has the packages, not wired to a button.

### Fixed — the silence notice DM'd the operator on a seat that was answering elsewhere (DIVE-4123 / #54), telegram 0.5.50

lodar filed 5dive-plugins#54 from a downstream seat on telegram v0.5.49 + dashboard: the plugin DM'd
"nothing has reached this channel for 3 turns" plus ~1200 chars of another channel's transcript,
while that seat was replying correctly on the dashboard. The silent-run analysis was hard-scoped to
telegram — a dashboard inbound left `hadInbound` false and a dashboard reply left `hadSend` false —
so every correctly-answered turn counted as dark and the run reached the 3-turn threshold. Its
destination fell back to the paired human's DM whenever no group topic was configured, which is
every seat.

That code was already deleted by DIVE-3910 in 3cfec88 (call site, `hooks/lib/autonomous-silence.ts`
and its unit file). What was missing is the release: the plugin version stayed at 0.5.49, and an
install resolves a version-pinned cache path, so every 0.5.49 install kept running the leaking
build. 0.5.50 is that bump — the fix ships by being installable.

Asked on the #54 gate whether to preserve the removal or resurrect the notice with sibling-channel
suppression; lodar chose preserve (2026-09-09). `test/dive4123-silence-notice-stays-removed.test.ts`
is the tripwire that keeps it gone across the whole telegram family: no `autonomous-silence` module,
no import or call of the silent-run analysis, no "reached this channel" text, the DIVE-3910
breadcrumb intact, and the shipped version at or above 0.5.50. The agent-side
`hooks/silence-watchdog.ts` is a different mechanism and stays untouched — it nudges the agent in
its own transcript and sends nothing to a user.

### Fixed — dashboard pending retries keep message identity and stop after three failed acknowledgements (DIVE-4125), dashboard 0.4.3

The dashboard pending collector emitted `message_id: "0"` for every control-plane row, so a
redelivery was indistinguishable from a new message and downstream `(chat_id, message_id)` dedup
could not work. It now carries the row's stable id plus a per-attempt delivery timestamp, attempt
number, and redelivery marker.

An acknowledgement failure also used to leave only a transient stderr line and permitted every
later boot, nudge, or sweep to push the same row again. A file-backed per-row retry ledger now
applies exponential backoff, parks a row after three unacknowledged pushes, and records pushes,
ack failures, and parking in `lifecycle.log`. Successful acknowledgements clear their ledger rows.

`test/dashboard-redelivery.test.ts` drives the real plugin against a failing-ack control plane:
three retries share one stable identity but have distinct delivery timestamps, the fourth drain is
parked, a genuinely new row still arrives, and the diagnostic files remain readable. Mutating the
message id back to `"0"` or raising the cap makes the test fail.

### Fixed — pairing a phone rotated the box token and the dashboard chat plugin never re-read it (DIVE-3810), dashboard 0.4.2

`plugins/dashboard/server.ts` read `CONNECTORD_TOKEN` once at module scope and held it for the life
of the process. `/etc/5dive/connectord.env` is rewritten while the agent is running — pairing a phone
does it — and from that instant the plugin held a dead credential for all three control-plane calls:
`GET /server/messages/pending` (collect), `POST /server/messages/pending/ack`, and
`POST /server/messages/event` (the agent's outbound reply). Chat died in BOTH directions and stayed
dead until something restarted the agent.

Measured on glossy-flint 2026-08-29: the env file's mtime was 17:23:20, the plugin had booted at
16:19:54.9, and the on-disk token was good (a hand `curl` with it returned 200). Five messages sent
at 17:30 never reached the transcript and all five stayed `delivered_at IS NULL` — nothing was lost,
nothing was falsely stamped. Buzz on the same box and the same claude process kept working
throughout, because it does not use this token, so the transport was never implicated.
`5dive agent restart` at 17:36:48 drained pending 5 → 0 in fifteen seconds.

The token is now mutable and every call goes through one `authedFetch`, which on a 401/403 re-reads
`/etc/5dive/connectord.env` and retries once — but only if the token actually changed, so a
genuinely revoked credential cannot spin. `authedFetch` is the only `fetch(` and the only
`authorization` header in the file, so no call site can hold a stale credential. The ack path now
checks `res.ok`; it used to print "healed N" after a 401.

**The failure also had no surface.** The single signal was one stderr line inside an MCP stdio
socket, written to no file on the box, while the control plane looked healthy — the messages sit in
`/pending` exactly as an ordinary undelivered queue does. `lifecycle.ts` gains an `auth` event: a
channel whose credential died mid-run is neither started, exited nor crashed, so without an event of
its own that state was recorded as `nothing`, which is what that file exists to refuse. One record
per episode, one on recovery, on disk.

The other seven plugins take the `LifecycleEvent` union widening and its comment and nothing else —
a type-only change with no runtime behaviour, so their versions are deliberately unchanged. All
eight copies of `lifecycle.ts` stay byte-identical.

Graded by `test/dashboard-token-rotation.test.ts`, which drives the real `server.ts` as a subprocess
against a stub control plane that 401s a stale bearer and rotates the token file under the running
process: inbound recovers with no restart, the reply tool recovers too (the mute half), the record
appears exactly once per episode, and all three call sites are asserted to route through the helper.
Deleting the reload+retry reds three of the four arms.

Not covered: whether pairing should rotate this token at all is a control-plane question and is not
in this change; blast radius across the fleet is unmeasured (no prod database access from this
seat), and restarting an agent re-reads the file and remains the safe interim sweep. One residual is
stated in the PR: the `STATE_DIR/.env` loader copies `CONNECTORD_TOKEN` into `process.env` before the
file is read, and an env-set token is deliberately never reloaded. No live box is affected: nothing
in the provision or agent-create path writes `CONNECTORD_TOKEN` into that `.env`, the installer
writes the box token once to `/etc/5dive/connectord.env` and shelld rotates it there, so that branch
is only ever taken by a test or a deliberate off-box run — but a seat that ever acquires a non-empty
`CONNECTORD_TOKEN` in that `.env` is back in the original bug with no signal.

### Fixed — the orphan watchdog is installed in every plugin, and its load-bearing clause could not fire (DIVE-3752), telegram 0.5.49 · buzz 0.1.2 · dashboard 0.4.1

Two defects, one of which was hiding inside the remedy for the other.

**1. The watchdog was compiled once and installed in one plugin.** DIVE-3486 established that
`bun run` does not forward SIGTERM, so an MCP server whose parent chain is severed keeps running.
`plugins/telegram/server.ts` carried the remedy. `plugins/buzz/server.ts` carried none of it — 424
lines ending in a bare `setInterval` with zero `process.on`, zero stdin handler and zero exit path —
and leaked one live poller per restart for six days: 22 reparented processes on one seat, every one
of them healthy and killable with a plain SIGTERM, which is the signature of a missing handler and
not of a hung poll. `plugins/dashboard` had the same gap; `telegram-pi` and `telegram-opencode` had
a `shutdown()` that stops the bot but never calls `process.exit`. All eight plugins that end in a
long-lived timer now install the same `lifecycle.ts`.

**2. `process.ppid !== bootPpid` cannot fire under Bun.** This was the clause the old watchdog
existed for, on the stated grounds that "stdin events don't reliably fire when the parent chain is
severed" — so in exactly the case it covers, neither signal worked. Measured on this host: a
grandchild whose parent was SIGKILLed reported the dead parent's pid every 500ms for six seconds
while `ps` showed its real ppid was 1.

    t=2s    cached=54284  realPpid=54284  bootAlive=true
    t=2.5s  cached=54284  realPpid=1      bootAlive=false   <- parent killed
    t=5.5s  cached=54284  realPpid=1      bootAlive=false

Bun caches `process.ppid` at boot and never refreshes it. Telegram's zero-orphan record came from
its stdin handlers, not from that comparison. The module reads `PPid:` from `/proc/self/status` and
falls back to whether the boot parent is still a process at all; both readings flipped at the
instant of severance above. A regression arm asserts no plugin compares `process.ppid` to a boot
snapshot again.

Graded, not asserted: the end-to-end arm spawns a real grandchild behind a real shell, proves it is
alive and heartbeating (the positive control — "it exited" is satisfied by a process that never
started), then SIGKILLs the parent and requires the child to be gone. With the old clause restored
it sits alive for the full 15-second window and the arm fails; with the `/proc` read it exits in
under a second.

### Fixed — a failed `bun install` ate the channel poller silently, and the launcher had no voice

`"start": "bun install --no-summary && bun server.ts"` in telegram, buzz and dashboard. Measured
under the launcher's own shell (`bun run --shell=bun`): `false && echo X` exits 1 and never echoes;
`false; echo X` echoes and exits 0. So a network-dependent step in front of a channel start is a
deafener, and on 2026-08-26 three seats including the coordinator were deaf for 2h33m with 9 human
gates pending while the only available signal was an ABSENT heartbeat — which cannot say which of
three failures produced it.

The `&&` is now `;`, so the install can still populate a cold cache but can no longer take the
poller with it. `node_modules` is NOT vendored in this repo (it is gitignored), so the install is
kept rather than dropped: deleting it would have broken the first channel start on a fresh box.

The start script now enters through a new `start.ts` that imports node builtins and `lifecycle.ts`
only — so it still loads, and can still write a record, in the one case `server.ts` cannot: when
`server.ts` throws on import because its dependencies are missing. Start, exit and crash records go
to `<state-dir>/lifecycle.log` with the reason, which is what turns "nothing there" into an answer.

The five telegram forks are GENERATED, not hand-maintained: `bun generator/generate.ts --check` is
the second CI step and it rejected the first push, because a new shared module that is not in the
generator's copy set exists in the committed fork and not in the generated one. `lifecycle.ts` joins
`tna.ts` and `banner.ts` in the byte-exact copy set — not name-swept, because the sweep would rewrite
`telegram` inside the module's own comments and break the byte-identity the parity arm asserts, and
because those comments cite `plugins/telegram/server.ts` by path as where the dead clause came from.
A swept copy would claim that history happened in a fork it never happened in.

**Not in this change:** rung-4 `poller-dead` restart (item 4 of DIVE-3752) is in `5dive-cli`'s
recovery ladder, which has no `restart` verb yet, and is filed separately.

### Added — dashboard chat collects on a nudge instead of waiting out its 5-minute timer (DIVE-3574), dashboard release 0.4.0

Dashboard chat showed "queued — this box collects every ~5 min": up to five minutes before the
agent even saw the message. lodar, 2026-08-18: *"really slow and unusable ux"*.

The collector was reachable only on a timer. It now also watches
`~/.claude/channels/dashboard/collect-now/`, where the control plane drops a zero-byte marker via
the box's shelld `POST /shell/collect-now`, and runs its normal collect immediately. Measured on
the box: **nudge -> collect in 260ms**, against the 300000ms fallback timer.

A separate directory from `agent-inbox` on purpose. The nudge carries no payload, so it must never
be mistaken for a message drop-file — the collector stays the single reader and there is no second
delivery path to reconcile. The 5-minute timer is untouched and stays load-bearing: a missed nudge
(box asleep, inotify drop, a runtime that predates the verb) costs the old wait and nothing else.

### Fixed — a nudge could deliver the same message several times over

`drainPending` used to be reachable only from boot and the 5-minute timer, two callers that could
never overlap. A nudge can fire repeatedly while someone types, and two concurrent drains fetch the
SAME pending rows and push each message into the session twice, because the ack only lands after
the notifications are sent. Drains are now serialised, with a single re-run for a nudge that
arrived mid-drain so a message landing after the fetch still does not wait out the timer.

Graded, not asserted: with the guard removed, `test/dashboard-collect-now.test.ts` delivers `first`
four times instead of once. Getting that arm to bite took two corrections — a fast burst is
swallowed by the watcher's own debounce, and a stub that re-reads its queue AFTER the response
delay hands the second drain the state after the first one's ack, which hides the race entirely.


### Fixed — the buzz poller could pile up until every buzz tool hung (DIVE-3486), buzz release 0.1.1

`buzz_read` and `buzz_post` through MCP ran past the client's 120s background threshold and
never returned, on dev3 and on quinn, while the relay answered in 39ms and `/usr/local/bin/buzz`
answered in ~30ms the same minute with the same key and channel. Measured on the graded tree,
the hang is not in the relay, not in the CLI, and not in the tool handlers.

The inbound poller was fire-and-forget under `setInterval`:

    const tick = () => { for (const ch of cfg.channels) void pollChannel(ch, seen) }
    tick(); setInterval(tick, interval)

A tick fired every `interval` whether or not the previous one had finished, and every channel
in a tick launched in parallel. Each poll spawns a `buzz` child holding ~10 descriptors, so one
slow poll compounds without bound. Driven at a compressed cadence against the shipped code, the
server pinned at **248 concurrent children and 1005 open descriptors** (the 1024 `RLIMIT_NOFILE`
soft limit) and the interactive tool calls sharing that process took **15-25s or never
returned** — the reported symptom. With the guard, the same harness at the same cadence holds
at **one child and 17 descriptors**, and calls return in ~0.04s.

The guard drops an overlapping tick rather than queueing it (queueing only defers the pile-up;
each backlogged tick still costs a child process), and runs a cycle's channels in sequence, so
the process holds at most one polling child at any instant no matter how slow the relay gets or
how many channels are watched. It lives in a new pure `plugins/buzz/poller.ts` because repo CI
runs a bare `bun test` with no plugin deps installed — a guard reachable only through
`server.ts` could not execute there at all. `plugins/buzz/poller.test.ts` pins it, carrying an
explicit non-vacuity control that reproduces the old stacking shape against the same instrument.

`plugins/buzz/.claude-plugin/plugin.json` goes 0.1.0 -> 0.1.1 with this fix. The install path is
keyed on that version string, so a merged plugin change that leaves it alone resolves to
already-installed and fetches nothing (8613e47): every hung seat would stay hung, silently, with a
green PR saying otherwise.

### Fixed — /inbox posts one message per gate, not one mesh (DIVE-3279), release 0.5.47

lodar, 2026-08-11: *"need to post it one by one when i call /inbox - not like a messy mesh
list in one message"*.

`buildActionableInbox` returned ONE `{text, keyboard}`: every card concatenated by
`clampList` into a single message under a single merged keyboard. It now returns an ARRAY —
one message per gate, each with its own card and its own ✅ button — and the caller sends
them in order, pinging on the first and silencing the rest.

DIVE-2712 had already made this exact fix on the CLI's PUSH path (`_task_inbox_send`), and
the typed `/inbox` relay path shells that same verb. So the founder saw a clean
one-per-gate stack from the digest DM and a mesh from the slash command **in the same
chat**: the defect was exactly one surface wide — the slash-command PULL path.

Three changes the split required:

* **`gclear` no longer rebuilds the view into the tapped message.** It used to answer a
  clear by editing that message with a freshly-rebuilt FULL inbox, which after the split
  re-meshes every remaining gate into the message the founder just cleared. The split would
  have survived exactly one tap, and every first-render test would still have passed.
* **`clampList` is off this view.** Its job was to fit N cards under 4096 by dropping the
  overflow behind `(+N more)` — so the one view that exists to stop a gate being missed was
  silently dropping gates at exactly the N where that matters.
* **The send loop tolerates failure.** A 429 mid-stack used to abort it, delivering the
  first K gates and no trailer — a partial inbox with nothing saying so. Each send is now
  caught, the run continues, `retry_after` is honoured and bounded, and the trailer reports
  what did not arrive. The trailer alone retries once: nothing else counts it.

The set-level trailer (hard-gate digest note, the DIVE-3224/3228 withheld count, the
bulk-clear affordance) is its own final message — those are statements about the SET, and
hanging them off the last card makes that one gate read as if they were about it.

Note the version bump: it is the DELIVERY, not bookkeeping. The install path is keyed on
this string, so #31 and #32 merged green and could reach nobody until it moved.

### Fixed — /task's "Needs you" stops listing the whole fleet's gates (DIVE-3267)

The other half of DIVE-3224, found by main while grading that merge. `/inbox` was one of
two surfaces:

    const needsYou = tasks.filter((t: any) => t.need_type)

with a comment above it in five of the six forks calling that presence *"a clean 'needs a
human' flag"*. It is not — `need_type` present means **has an unanswered gate**, and a
gate routed to an agent seat is one of those. So "🔔 Needs you" listed every open gate in
the fleet, rendered by `taskRow(t, true)` as act-on-me rows. lodar's complaint named
`/inbox` because that is the command he typed; the same noise was one command over, and
the false premise was written down above the line as the reason not to look.

**The fix partitions on the CLI's own verdict.** 5dive-cli DIVE-3267 exports
`needs_human` on `task ls --json` — the result of the single `human_gate` predicate in
`cmd_task_inbox`, not its inputs. `/task` reads the answer; it does not rebuild the rule,
and must not: that copy is what produced both defects, and the rule has grown a clause
since (DIVE-3228's routed-`access` case).

Deliberately **not** a second call to `task inbox --json` alongside the list call. Two
calls are two snapshots with a window between them — a gate answered in that window lands
a row in neither section or in both — and two round trips for one render.

Two details that carry the change:

- **The negated buckets moved with it.** `need_type` appeared three times in the base
  fork's partition (once positive, twice negated, for "Your tasks" and "Open tasks").
  Changing only the first would have dropped every agent-routed gate out of **all three**
  sections — excluded from "Needs you" by the new predicate and from the others by the
  old one — so a row belonging to an agent would have vanished from the board rather than
  moving sections. A worse bug than the one being fixed, and invisible to any test that
  only checks what "Needs you" now contains.
- **The fallback fails toward showing too much.** On a CLI predating the export the field
  is absent from every row, and the code reverts to the old `need_type` reading rather
  than treating absent as "not human", which would empty the section and hide the
  founder's own gates. The CLI guarantees the field is present and `0` (never omitted) on
  a non-human row, so absent-everywhere is an unambiguous version signal.

**SIX forks, not five** — `telegram-opencode` has no `/inbox` and no
`buildActionableInbox`, so it was correctly outside DIVE-3224's scope and is inside this
one. The counts differing is how the second surface was found: an over-broad grep for
`filter((t: any) => t.need_type)` rather than the precise form DIVE-3224 changed. A grep
scoped exactly to what you fixed cannot show you what you did not.

New `test/task-needs-human.test.ts` (26 arms across the six forks), including an arm
asserting the surviving `need_type` reads are all sourced from `j.data.inbox` — the CLI's
human view — so they narrow within the human set and cannot readmit an agent-routed gate.
Verified by positive control: reverting one fork's negated bucket to `!t.need_type` reds
B1 and the cross-fork shape arm. Suite 658 pass / 0 fail; `generate.ts --check` byte-exact.
Base plugin 0.5.45 -> **0.5.46**.

### Fixed — /inbox shows the founder HIS gates, not the whole fleet's (DIVE-3224)

lodar, 2026-08-11: *"what about 14 gates awaiting you … this still spams my inbox every
time I press /inbox"*, minutes after *"im frustrated some tech asks still go to human
instead of agent main"*. Two complaints, two separate defects, one symptom — this is the
display half.

Measured that morning: **12 gates listed, 3 of them his** (a CODEOWNER click, an npm
token, customer comms). The other 9 were routed to agent seats — dev, dev2, dev3, cli,
main2, quinn — and **each rendered a ✅ apply-the-recommendation button**. So the
surface was not merely noisy: it invited him to answer questions already addressed to
somebody else. DIVE-2093's gate was routed to main2 and still appeared, tappable.

`buildActionableInbox` shelled `5dive task ls --json` and kept every row carrying a
`need_type` — that is "has an unanswered gate", **not "needs a human"**. The CLI has
owned the difference since DIVE-3117 (a gate with `routed_reviewer` waits on an agent
seat) and grew a fourth clause in DIVE-3228 (a routed `access` gate its lead can now
clear). This plugin never called it; it kept its own copy, and the copy predated both.

The old comment is honest about why, and the reason was real: `task inbox --json` —
the view that applies that predicate — did not expose `tier`, which the ✅ button needs
to tell a soft gate from a hard one. CLI DIVE-3224 adds that one field, so `/inbox` now
reads `task inbox --json` and **the local filter is deleted rather than corrected**. A
second copy of a routing rule is what produced this bug.

Two smaller changes fall out of the new source:

- **An absent or unparseable `tier` now reads as 2**, matching the CLI view's own
  fail-safe. Such a gate keeps its card and gets a nonce-buttoned tap through the
  `inbox --send` digest instead of a plugin-minted ✅ it has not proved it may have.
  This is also what happens on a host whose CLI predates the `tier` export: every gate
  routes through the digest — fewer inline buttons, never an unreachable gate.
- **The withheld gates are counted, never listed** (`routed_elsewhere`, mirroring the
  CLI's own text render). Without it a filtered inbox and a fleet with no open gates
  read identically, which is the failure mode this bridge has been burned by before.

Applied to all five lineages (telegram, grok, agy, codex, pi); `generate.ts --check`
byte-exact. New `test/inbox-source.test.ts` locks the source and the fail-safe per
fork — server.ts long-polls on import, so this grades the text, in the style of
parity.test.ts. Base plugin 0.5.44 → **0.5.45** (claude agents load a versioned
marketplace cache; a fork edit deploys on restart).

### Fixed — the ✅ Done / 🚫 Cancel taps close the row again (DIVE-3206)

Reported 2026-08-11: tapping ⚠️ Confirm cancel on a `/task_<id>` card answered
"Couldn't cancel — open the dashboard." The dashboard was never the problem. Both taps
ran `5dive task done|cancel <id>` with **no `--result`**, and the CLI refuses a first
close that would leave the result column permanently blank (DIVE-2773) — a refusal that
says in its own text "No flag bypasses this". Every tap on every bridge had been failing.

Two defects, not one, and the second is the worse:

- **The baseline swallowed the reason.** A bare `catch` replaced the CLI's exact refusal
  with a generic line naming neither the cause nor the fix, and pointing at a surface
  that was working. `tapFailText()` now surfaces the refusal itself, clamped to
  Telegram's 200-char callback answer.
- **The forks reported a success that never happened.** `run5dive()` RESOLVES rather
  than rejects on a `--json` refusal (DIVE-2623), so `await run5dive([...])` inside a
  `try` never reached its `catch`: the tap said "✅ Marked done" while the row stayed
  open. The forks now read `.ok` and throw on a refusal. A try/catch around a call that
  cannot throw is not error handling, it only looks like it.

The reason a tap writes is not manufactured. A button has no text field, so `tapResult()`
records exactly what the tap establishes — a verified human closed this from the task
detail view, attributed to their Telegram id (DIVE-3178) — and states plainly that no
detail was captured. It is deliberately not `n/a`, which the CLI's own refusal text calls
out as the string that satisfies a non-empty check while recording nothing.

`test/task-tap-close-reason.test.ts` is the tripwire: it fails against the pre-fix source
(verified, not assumed) on all four claims, including that no bridge re-introduces the
placeholder reason or the bare dashboard nudge.

### Fixed — a channel-relayed tier-2 tap now NAMES the human who pressed it (DIVE-3178)

Every channel-relayed tier-2 gate clear on the fleet recorded `unattributed:<agent>` —
proven human and unattributable at the same time, which on inspection wears the exact
costume of an agent self-clear. Measured in the wild 2026-08-10 on DIVE-3150: lodar
tapped a tier-2 approval relayed through an agent's bot, `nonce_valid=1 enforce=on`, and
the row came back `unattributed:marketing`. It held a merge and cost him two questions.

The CLI was not the defect. DIVE-3128 shipped `--tap-uid` / `--tap-username` /
`--tap-msg` / `--relay-agent` and v0.19.15 is installed and parsing them. **Nothing sent
them.** So the CLI reached its human stamp holding only its own process identity — an
agent name — correctly refused to write `human:<agent>`, and had nothing to put in its
place. `tap_uid=none` in that audit line was the fix RECEIVING NOTHING.

`tapEvidenceArgs()` now forwards the tap context off Telegram's `callback_query` — an id
and a handle the relaying agent does not author — and the relay names ITSELF separately,
so the carrier lands in `need_answered_relay` instead of being what the `human:` prefix
attaches to. All six telegram bridges pass it. Fields are sanitised on the same grammars
`cmd_agent_teambot.sh` already uses and DROPPED individually when malformed, so a bad
field can neither reach a provenance column nor cost a good neighbour.

The lesson is larger than the row: **a fix spanning two artifacts is not landed when its
PR merges.** Two checks came back true — is the symbol on main, is it in the installed
binary — and both were insufficient, because the half that PRODUCES the data lives in an
artifact with its own release cadence. The question that works: what else has to ship for
this to work, and does it release on the same clock?

## v0.5.42

### Fixed — one CLI-read budget instead of a per-call-site guess, so /account stops flapping on slow boxes (DIVE-3088)

`/account` intermittently rendered "Failed to list accounts". `read5diveJson` gave
`account list --json` a 3000ms budget; on a slow VM that call measured ~3.12s, and on
timeout the child is killed BEFORE it prints — so `e.stdout` is empty and the DIVE-125
salvage-nonzero-exit path has nothing to salvage. Same error string as the bug DIVE-125
fixed, different failure mode.

Raising that one site would have fixed that one box. Measured on healthy hardware,
`agent list --json` (~2.07s, three call sites, all on 3000ms) sits NEARER its budget than
`account list --json` (~1.58s) — so on a box slower still, `agent list` breaches first or
alongside and `/account` keeps flapping.

The defect was the per-call-site number, not the value at any one site: 3000 here, 5000
there, 8000 for `task inbox`, each picked by eye against whatever box the author was on.
There is now a single `CLI_READ_MS = 8000` default — already the house value for the
heaviest reads — and a call site names a budget only when it needs a LARGER one (the auth
flows, which wait on a remote device-code round-trip). The cost of a generous budget falls
only on the failure path; the cost of a tight one falls on every user with a slow box.

The CLI-side fix that removes the ~3.1s itself ships separately (5dive-cli DIVE-3088:
110 → 22 jq spawns in `account list`).

### Fixed — the needs-you banner said nothing while suppressing itself fleet-wide (DIVE-2041)

`reconcileNeedsBanner` pins on ONE agent only, the resolved org coordinator (DIVE-1568);
every other agent unpins any banner it left behind. When `5dive task coordinator` resolves
to `''` — a chart with more than one root and nobody tagged — *every* agent takes the
non-coordinator branch, so the pin is removed from every paired DM and the 60s timer
re-asserts that forever. That was DIVE-2031: 12 pending human gates, no banner anywhere,
for days, with every component reporting success. The outage and the healthy case are the
same code path with a different fleet-wide precondition, which is why nothing local caught
it. It now logs an explicit `[needs-banner] SUPPRESSED FLEET-WIDE` line naming the cause,
the fix and the check — rate-limited to one an hour, and the timer resets when a
coordinator resolves again so a fresh outage is loud on its first tick. The fleet-level
witness is `5dive doctor --category=channels` (CLI side), which computes the resolution
itself rather than asking a bot that may be down.

### Fixed — `summarizeNeeds` counted an answered secret gate as pending (DIVE-2041)

The banner filter keyed on `need_answer` (the answer TEXT) while the CLI and dashboard key
on `need_answered_at`. An answered **secret** gate keeps `need_answer` NULL by design — the
value is the secret and is never written to the row — so a whole gate type read as pending
forever. Harmless through today's only caller, which feeds it `task inbox --json` whose SQL
already excludes answered rows; that made the module's correctness a property of a query
two processes away. Now keyed on `need_answered_at` (with `need_answer` kept as a
belt-and-braces disjunct, which can only ever exclude more). `buildInboxList` in every
server.ts is corrected the same way, so the "mirror buildInboxList EXACTLY" contract is a
mirror again rather than a shared defect.

Bumps 0.5.41 -> 0.5.42.

## v0.5.41

### Fixed — the reply-to-clear handler no longer eats conversation about an open gate (DIVE-2818)

0.5.37 shipped the reply-to-clear handler (below) with typing as the EXPECTED way to answer a
high-stakes gate. Hours later, having used both paths on live gates, lodar said the opposite:
*"but asking user to type is not good ux"*. The row was re-scoped — **tap is primary on every gate,
this typed path is the RECOVERY path** — and that demotion inverts one call in the handler.

While typing was expected, a `DIVE-N <anything>` aimed at an open gate was probably a fumbled
answer, so replying with the exact format was a kindness. Once nobody is expected to type,
`DIVE-2818 whats the holdup` is **conversation**, and 0.5.37 answered it with a format lecture and
never relayed it to the agent. On the human's primary channel, that is a message deleted to service
a gate nobody meant to answer.

`resolveGateReply` now falls through unless the aim is unambiguous — the value agrees with an
allowed answer for at least 3 leading characters, is one typo away from one, or the message is a
`reply_to` the gate's own alert (the condition DIVE-145 already uses). Everything else returns the
new `chatter` resolution and relays as normal chat. No synonym table: `no` still does not resolve to
`denied`, because guessing at meaning on a rail whose whole value is the human's literal words is
the wrong place to be clever.

**Now DM-only.** The block had no chat-type guard, so it also ran in the #5dive supergroup, where
idents are discussed all day. This was strictly worse than doing nothing: `_gate_channel_proof_ok`
matches the chat id against `^[0-9]+$` and a Telegram group id is negative, so a group citation can
never attest — a valid `DIVE-N done` there shelled `task answer`, was refused for a reason the copy
could not explain, and consumed the message on the way. `server.ts` short-circuits on the same
boolean before it spends a `task show` subprocess.

One deliberate exception, stated rather than hidden: a **secret** gate still intercepts on TYPE
rather than on aim. The live risk there is a human having just pasted a credential into permanent
chat history, and saying so immediately is worth more than protecting a conversation we might be
interrupting. The refusal never echoes what they sent.

**No security property moved.** Narrowing *when* we listen loosens nothing about *what* we require:
condition (2) still needs the ident in the human's own words, no value is ever coerced, and nothing
composes that string on their behalf. A message we decline to claim is merely relayed as chat.

Tests: `test/gatereply.test.ts` 21 → 39 arms. The two that were missing are why 0.5.37 shipped
green — the old suite only covered fall-through for CLOSED and MISSING gates, never for an OPEN one,
and had no group arm at all. `GateReplyContext` is a required parameter so a caller that forgets it
fails to compile rather than silently re-enabling the group path. Full suite 446 pass / 0 fail,
`generator --check` byte-exact.

## v0.5.40

### Fixed — a failed gate tap discarded the exception and named the wrong task (DIVE-2846)

The `tna:` tap handler caught its failures with a bare `catch {`. Five plausible
causes were named in a comment and not one of them was kept anywhere: nothing
logged, and the plugin has no journal to fall back on, so when two of lodar's
tier-2 gate taps reported "Couldn't apply" on 2026-08-06 the reason was
unrecoverable after the fact. The fallback also printed `DIVE-<internal id>` —
the callback carries the numeric row id, not the ident, so the message named a
task that either does not exist or, worse, is a different real row (id 2846 is
DIVE-2659). And it asserted the tap had failed without ever checking.

Now, on any tap failure: the exception is classified (timeout / sudo refused /
the CLI's own refusal text / missing binary / unreadable output) and written
both to stderr and to a bounded `tap-failures.jsonl` under the plugin state dir;
the gate is RE-READ, so the human is told whether it applied, is still open, or
could not be confirmed — three different messages, where there used to be one
unproven claim; and the prose names the real ident, falling back to `task #<id>`
rather than minting an ident-shaped string. The numeric id still appears in the
on-box command, which is what `task answer` takes.

Classification, landing and copy are pure functions in `tna.ts` (byte-identical
across base and all five forks, pinned by the tna harness against error shapes
measured off the real CLI); every `server.ts` is the thin adapter, and CI now
fails any plugin whose tap catch does not bind its exception. Bumps 0.5.39 -> 0.5.40.


## v0.5.39

### Fixed — BotFather command menu shrinks after a slow startup (menu-robustness)

At startup each bot registers its BotFather command menu once via `setMyCommands`,
gated on a `read5diveVersion()` probe of `5dive --version` (2s timeout). Under
transient startup load — several agents booting at once — that probe can exceed 2s
and return null, so `botFatherCommands` drops every `paired-5dive`-scoped command
(~15 of them) and the bot registers a permanently reduced menu that never re-runs
until restart. `/help` was unaffected because it re-probes 5dive live on every call,
which is why the menu and `/help` disagreed. Now the startup probe is retried (twice,
3s apart) before concluding 5dive is absent, so a slow boot no longer leaves a
truncated menu stuck. The retry only fires on a miss and only blocks the
fire-and-forget menu registration, not polling.

## v0.5.38

### Fixed — /tasks, /inbox, /needs crash with "stdout maxBuffer length exceeded" (DIVE-2875)

Node's `execFile` caps captured stdout at 1 MiB by default. The host-shared task queue
crossed that as JSON (`5dive task ls --json` is ~1.04 MiB and growing), so every queue-listing
surface — `/tasks`, `/inbox`, `/needs` — threw `stdout maxBuffer length exceeded` and rendered
nothing. The three direct `execFileP` call sites and the shared `read5diveJson` helper all
inherited the default. Raised a module-level `JSON_MAXBUFFER = 16 MiB` and applied it to the
queue-listing reads; 16 MiB is a sane ceiling that forces the CLI to paginate rather than the
plugin to keep lifting the limit.

## v0.5.37

### Added — reply-to-clear: a gate answer the filing agent cannot forge (DIVE-2818)

*(Entry added retroactively in 0.5.40; the 0.5.37 release bumped the manifest only.)*

`--channel-msg` cites the id of the human's OWN message and lets the CLI re-check authorship with
Telegram, which is the one party a filing agent cannot speak for. It shipped, it verified, and it
had **zero callers** — 0 of 94 deployed `tna.ts` emit the flag (DIVE-2799) — so the weak nonce path
was the only reachable one. That is what allowed a real clear to record
`answered_by=human:olivia uid=1011`, the filer's own uid (DIVE-2802).

New `plugins/telegram/gatereply.ts` holds the whole decision matrix as a pure, import-safe module
(server.ts long-polls on import, so a test that imports it boots a bot — the DIVE-369 reason tna.ts
was extracted). A DM of the form `DIVE-N <value>` resolves against the LIVE gate, and is answered by
citing that very message: `--channel-proof` names the verified DM, `--channel-msg` names the
message. No `--human` is passed — the citation is the evidence and the CLI raises `human=1` itself
once it attests; if it does not attest, `task answer` fails closed rather than degrading to the
weaker form. Values are strict per gate type (`approved|denied`, `done`, `provided`, or the gate's
own `need_options`), because condition 5 requires the human's text to CONTAIN the value we pass, so
coercing `approve` to `approved` would buy a refusal they would read as a broken feature.


## v0.5.36

### Fixed — /model picker resolves against the CLI's model catalogue, + fable (DIVE-1883)

`MODEL_ALIASES` was a hand-maintained copy of the same alias→id map the 5dive CLI keeps for
agent-create, and the two had drifted apart: the plugin pinned `opus` to `claude-opus-4-7` while
the CLI pinned `claude-opus-4-8`, so `/model opus` over Telegram and `5dive compose` handed you
different models. Both were stale — `claude-opus-5` appeared in neither.

The CLI now owns a single source of truth (`src/lib/models.sh`, exposed as `5dive models --json`).
At boot the plugin calls `refreshModelAliases()`, which fetches that map and hands it to a new pure
`applyModelAliases()` in `commands.ts` that replaces `MODEL_ALIASES` in place. Every read of the map
happens inside a handler, well after boot, so no call site changed. It tries the bare binary before
`sudo` — `models` reads no state, and a standard agent's sudoers grant is scoped to
`_deliver`/`_capture`/`_audit_append`, so the sudo path alone would strand those agents.

Fail-closed throughout: a missing CLI (upstream host), an older CLI without `models`, or a
malformed payload leaves the baked defaults standing rather than emptying the picker; non-string
rows are dropped individually. An alias the CLI knows and the plugin does not is added, so a newly
mapped family appears in the picker without a plugin release.

The baked defaults are now current and gain `fable` and `haiku`: opus `claude-opus-5`, sonnet
`claude-sonnet-5`, fable `claude-fable-5`, haiku `claude-haiku-4-5-20251001`. `telegram-pi`'s
`/model` help line also stopped advertising `anthropic/claude-sonnet-4-5` as its example.

Tests: `test/model-aliases.test.ts` — 7 cases covering the baked map (full ids only, never a bare
alias, which Claude Code's startup migration strips on a fresh config dir per DIVE-506), replace-not-
merge semantics, unknown-family adoption, fail-closed on null/empty/array/string/number payloads, and
per-row rejection of non-string ids. Full suite 330 pass / 0 fail.

## v0.5.29

### Added — council human-as-seat ballot tap handler (DIVE-1566)

The final sub-task (4/4) of DIVE-1548 human-as-seat voting. When a council seat is held by a human,
the CLI dispatch (DIVE-1564) emits a blind ballot message with Approve/Reject/Abstain buttons whose
`callback_data` is `cvote:<ballot-ref>:<a|r|e>:<nonce>` — the one-time DIVE-916 nonce rides ONLY in
the button (the ballot task body stores just its sha256 digest, the text is blind). This adds the
plugin half that makes those buttons live: a `parseCvoteTap` pure parser in `council.ts` (length +
charset anchored, fits Telegram's 64-byte cap without prefixing since ref≤12 + nonce=32) and a
`callback_query` handler in `server.ts` that mirrors the shipped DIVE-1546 founder-veto tap —
private-chat-only + allowFrom-vetted, shells `sudo 5dive council ballot-tap --ref --vote --nonce`
(the DIVE-1565 bridge, which prefix-accepts the unique open ballot, verifies the nonce against the
stored digest fail-closed, and closes that same CNCL-18 ballot task with the COUNCIL-VOTE line the
convener already polls — no second write path), then edits the message to a nonce-free confirmation
and strips the keyboard so a one-time nonce can't be re-tapped. Fully fail-soft; the raw nonce is
never echoed back. Inert until a `cvote:` button is delivered. Baseline `telegram` only — the
fork-parity port to telegram-{grok,agy,codex,pi} follows the DIVE-1371/1558 pattern (same deferral as
the DIVE-1546 veto tap, which is also baseline-only).

## v0.5.28

### Changed — /inbox renders inline tap-to-clear buttons where the banner points (DIVE-1572)

The DIVE-1568 needs-you banner tells the founder to "tap /inbox to review and clear it," but /inbox
only shelled the DIVE-1499 send-verb to DM a *separate* tap-button digest — the buttons weren't where
the banner pointed. Now /inbox renders an actionable reply IN PLACE: each pending tier<2 gate that has
a recommendation gets a one-tap `✅ <ident>: <rec>` button that applies the rec via the DIVE-1305
`clear-recs --channel-proof` rail (the allowFrom-vetted sender id is the human proof — re-enforced
CLI-side, tier<2 only; no DIVE-916 nonce needed). Tapping clears the gate in place and rebuilds the
list so the button drops. tier-2 hard gates (money/secret/destructive/brand) can't be button-minted
in-plugin (the nonce isn't derivable — the DIVE-950 hole), so those still fire the `--send` nonce
digest, noted inline. Sourced from `task ls --json` (which exposes `tier` + `recommend`, unlike the
`task inbox --json` view). Ported across canonical `telegram` + `telegram-{grok,agy,codex,pi}`.

## v0.5.27

### Changed — scope the needs-you banner to the org coordinator (DIVE-1568)

The DIVE-1503/1558 pinned "needs-you" banner reconciled + pinned in EVERY paired agent's DM (base
plus every fork), so the founder got the SAME open-gate reminder pinned across N DMs. The banner now
pins on exactly ONE agent: the resolved org coordinator. Each `server.ts` `reconcileNeedsBanner`
first resolves the coordinator via the new read-only `5dive task coordinator --json` verb (DIVE-333
`_task_resolve_coordinator`: the sole `role='coordinator'`, else the lone org root, else empty).
Unless the resolved coordinator equals this agent, it never pins and unpins any banner it left
behind; an empty/ambiguous org resolves to nobody (fail-quiet, no bare-box spam); a lookup error
skips the tick so a live pin never flickers. `banner.ts` is untouched (stays byte-identical across
all forks). New `test/banner.test.ts` tripwire asserts the gate is present in base + all 5 forks so
a fork can never silently drop it. Applies to base `telegram` + grok/codex/agy/pi/opencode
(agy regenerated from the grok base). Generalizes to customer boxes: each box's org defines its
coordinator. Requires 5dive CLI >= 0.11.35 (the `task coordinator` verb).

## v0.5.26

### Added — needs-you banner fork parity + relay-mode decision (DIVE-1558)

Propagated the DIVE-1503 pinned "needs-you" banner from canonical `telegram` to every poll-based
fork: `telegram-grok` (the generator BASE, hand-edited), `telegram-agy` (regenerated), and
`telegram-codex` / `telegram-pi` / `telegram-opencode` (hand-edited). Each imports
`plugins/telegram/banner.ts` byte-identical (the `test/banner.test.ts` fork-parity tripwire now arms
across all five) and runs the same 60s reconcile in `server.ts`, adapted to each fork's helpers
(`read5diveInfo` host-gate, `run5dive` inbox read, grammy `bot.api` pin/edit/unpin). The generator
now copies `banner.ts` verbatim (added to `COPY_FILES`, exempt from token subs like `tna.ts`) so
codex/agy can never drift; `banner.ts`'s self-reference comment was reworded off the literal
`telegram-grok` token so the generator's stray-token lint stays clean.

Relay mode (SEND_ONLY): decided (with Marcus) to keep the banner OFF under one shared team-bot — a
proactive per-agent timer would pin N banners into the one owner DM (DIVE-249), and relay users
already have the on-demand `/inbox` digest. So the fork banner is gated `!SEND_ONLY` exactly like v1
(pi is polling-only in its lineage, so it arms unconditionally). A listener-aggregated single
consolidated pin is tracked as a follow-up only if relay users report missed gates.

Versions: telegram 0.5.26, grok/codex/agy 0.5.13, pi 0.1.4, opencode 0.5.6.

## v0.5.25

### Added — pinned self-updating "needs-you" banner: a pending gate can never scroll out of sight (DIVE-1503)

The bot now keeps ONE pinned message per paired DM that always reflects the current human-gate
backlog: it pins the banner when the first gate opens, edits it in place as gates open and clear
(`N gate(s) need you, oldest <age> old. Tap /inbox to review and clear them.`), and unpins it at
zero (editing the old message to "All caught up"). A pinned message survives scroll, so a gate can
no longer fall off the bottom of the chat unseen — the 3rd recurrence of that class after DIVE-1428
/ DIVE-1489.

A slow reconcile (60s) reads `5dive task inbox --json`, mirrors buildInboxList's pending filter,
and drives a pure state machine in `plugins/telegram/banner.ts` (`summarizeNeeds` / `reconcileBanner`
/ `formatNeedsBanner`). It is 5dive-only and armed in personal-bot/polled mode (the SEND_ONLY
shared-team-bot banner, with its per-agent dedup, rides with the fork follow-up). Edits
fire only when the backlog size, the oldest gate, or its coarse age label changes — no per-tick edit
storm (the DIVE-1107 lesson) — and a read error never unpins a live backlog. Per-DM `{messageId,
fingerprint}` is persisted in `needs-banner.json`; a user-deleted pin is detected and re-sent next tick.

banner.ts is pure + import-safe (server.ts long-polls on import), unit-tested end-to-end in
`test/banner.test.ts` with a present-only fork-parity tripwire. Canonical `telegram` only this pass;
fork propagation (grok base → generator regen codex/agy → hand-edit pi/opencode) is the split
follow-up.

## v0.5.24

### Added — founder-veto TAP handler: authenticated one-tap veto from the founder's DM (DIVE-1494 #2, plugin half)

The callback router now handles a `veto:<receiptPrefix>:<nonce>` tap — the authenticated
founder-veto button that pairs with the council-source rail B (`_council_veto_ping` →
`_tg_veto_offer`, 5dive-cli). The one-time nonce rides ONLY in the tapped `callback_data`
(the council source never prints it to chat) and the button is delivered founder-chat-only;
tapping shells `sudo 5dive council veto exercise --receipt=<prefix> --nonce=<nonce>`. The
NONCE is the authentication (the CLI refuses an unauthenticated exercise, and only the
founder ever received it); defense in depth adds the router's `allowFrom` gate plus a
private-chat requirement (a veto button must never live in a group). The nonce is never
echoed back — on success the message is edited to a nonce-free confirmation and the keyboard
stripped so a one-time nonce can't be re-tapped. Fully fail-soft (a closed window / already-
resolved / bad nonce acks softly).

Telegram caps `callback_data` at 64 bytes; a full base64url sealed digest (43) + nonce (32)
is 81, so the button carries a unique receipt PREFIX (the CLI resolves it, fail-closed on
miss/ambiguity). Pure parse logic in `plugins/telegram/council.ts` (`parseVetoTap` / `VETO_RE`),
unit-tested in `test/council.test.ts` (rejects malformed/truncated/non-hex payloads, confirms
the read-only `cl:*` verbs are never mistaken for a veto, asserts the prefix form fits 64 bytes).
Baseline-first (claude plugin); the forks track it in a follow-up parity port.

## v0.5.23

### Added — /council: read-only Council view over the sealed governance record (DIVE-1494 #3)

`/council` renders the Council roster (seats + chair, the pass threshold + quorum,
the founder-veto holder, and the sealed lineage head) and carries three tappable
buttons for the tamper-evident record: 📜 Log (recent sealed verdicts), 🔗 Lineage
(the hash-chain summary), and ✅ Verify (the integrity check, green or fail-closed
with the failing leg named). Sourced read-only via `sudo 5dive council
{roster,log,lineage ls,verify} --json`. Everything here is READ-ONLY: the buttons
carry a static verb in `callback_data` with no nonce and no mutation. The
authenticated founder-veto TAP (which must carry a one-time nonce inside the
callback) is a separate path, DIVE-1546.

Pure formatting lives in `plugins/telegram/council.ts`, unit-tested headless in
`test/council.test.ts` (12 cases, incl. a read-only-safety assertion that no
button `callback_data` can carry a long-hex nonce, and that the resolved veto
recipient id never renders). Baseline-first (claude plugin), like `/digest`; the
wait_for_message forks track it in a follow-up parity port.

## v0.5.19

### Added — /inbox lists pending human gates, with one-reply quick-clear (DIVE-1334 / DIVE-1356)

`/inbox` renders one compact card per PENDING human gate from `5dive task inbox`
so the paired human never misses one: ident, type, the ⭐ recommendation, options,
an ask snippet, and a tappable `/task_<id>` deep link. Empty inbox reads
`No pending gates 🎉`. Sourced read-only via `sudo 5dive task inbox --json`,
`paired-5dive`-scoped so it hides and no-ops on non-5dive hosts.

Ships together with the DIVE-1305 channel-proof bulk-clear handler (now unblocked:
clear-recs is live in CLI 0.9.23): replying "go with recs" / "approve all" in the
paired DM applies each tier<2 gate's `--recommend`, and "approve DIVE-N" clears one.
The paired-DM sender IS the human proof (re-verified against access.json via
`--channel-proof`). Tier-2 hard gates (money/secret/destructive/brand) keep their
per-gate Approve/Deny button tap.

## v0.5.18

### Fixed — auto-resume prompt gates its "reply to the latest message" clause on a real unanswered inbound (DIVE-1332)

The three Telegram resume paths (usage-limit reset, transient API error, account
rotation) all typed the hardcoded string "continue and reply to the latest
message" into claude on recovery, even when the interrupted turn was autonomous
work with NO pending DM. With no message to answer, the model escalated hunting
for a referent — the phantom-prompt bug diagnosed in DIVE-1316, which hit
community and olivia on 2026-07-16 (driven by the blind-resume retry loop,
independent of heartbeat interval).

- New shared `resumePrompt()` helper (`hooks/lib/resume-prompt.ts`) reads the
  silence state the plugin already tracks: it returns "continue and reply to the
  latest message" only when `lastInboundAt > lastReplyAt` (a genuine unanswered
  message), else a bare "continue".
- Applied at all three sites: `resume-after-reset.ts`, `resume-after-error.ts`,
  and `stopfailure-notify.ts` (the `resume-next` marker line 2).
- Covered by `test/resume-prompt.test.ts` (empty inbox, already-replied, equal
  stamps, and genuine-unanswered cases). Claude-Code-only hooks — forks
  unaffected; generator parity stays green.

### Fixed — telegram taps record human provenance on every gate type, not just hard gates (DIVE-1115)

A Telegram button tap on a `decision` (and `manual`) gate recorded a bare AGENT
name in `need_answered_by` instead of `human:<actor>`. The tap handler only
appended `--human` when the gate was `approval`/`secret`/`manual`, so decision
taps fell through with no provenance mark. Two consequences: (1) the digest's
zero-human KPI counts only `human:*` provenance, so real human taps (e.g. lodar
answering a tier-2 gate) were INVISIBLE — undercounting human touches and
overstating autonomy on the public badge; (2) tier-2 answers were unprovable as
human.

- Every verified-human tap now marks `--human`. `allowFrom` has already vetted
  the tapper as an allow-listed human upstream, so the gate type is irrelevant to
  provenance. `--human-proof` (the per-gate nonce) still rides along only for
  hard gates that mint one.
- Extracted the decision into a pure `tapEvidenceArgs()` in `tna.ts` (shared,
  byte-identical across base + grok/codex/agy) and covered it in the tna harness.
- Caught a latent drift: `telegram-agy` still gated `--human` on
  approval/secret/manual and would have kept recording bare-agent decision taps.

Historical `need_answered_by` rows are left intact (audit trail). Affected idents
observed pre-fix: OSS-16 (task 1152), DIVE-1099.

## v0.5.16

### Fixed — resume-helper spawn storm: gate the spawn (not just the DM) per episode (DIVE-1107)

agent-marketing spammed ~100 "Usage limit reset — agent resumed." banners into
its topic in ~20 min. One claude process, NO systemd respawn: a BYO/OpenRouter
profile whose limit isn't tagged `error==='rate_limit'` made the resume helper's
`resumedSince()` false-positive, so it declared a resume, fired the Phase-4
banner, released the resume.lock, and exited. claude was still limited, re-stopped
immediately, and the re-fired StopFailure hook re-acquired the FREED lock and
spawned another helper -> another banner. The resume.lock only serializes
CONCURRENT helpers; it never stopped this rapid SEQUENTIAL re-trigger. The
per-episode `claimNotify` dedup already capped the DM to one, but the helper
SPAWN was ungated.

- Gate the helper spawn on the same `shouldSend` per-episode stamp as the DM
  (30-min sliding window, exit- and concurrency-independent). One episode now
  yields one recovery chain + one banner. When suppressed, the lock we acquired
  is released so it can't block the next genuine episode. Anthropic-limit agents
  are unaffected — they get a real reset epoch and wait parked on the menu, so
  the spawn gate is never exercised; only no-epoch BYO false-resume loops were
  storming. Tradeoff: a second genuine limit within the window is not
  auto-resumed and stays parked until the window clears.
- Prune `resume-*.log` on spawn (`pruneOldResumeLogs`, 3-day retention). The dir
  was never pruned and had grown unbounded fleet-wide (community 10k+, main 7k+).
- Base plugin only; forks share this hook path via generator parity. Regression
  coverage in `hooks/lib/notify-dedup.test.ts` (rapid re-trigger -> 1 send;
  new-episode-after-window -> re-send; log prune keeps recent).

# Changes from upstream

Tracks the diff between `plugins/telegram/` and upstream
`anthropics/claude-plugins-official/external_plugins/telegram/`.

## v0.5.15

### Changed — /tasks pins the calling agent's own tasks on top

`/tasks` now renders three sections top-to-bottom: **⭐ Your tasks** (the calling
agent's own unblocked, non-gated rows), then **🔔 Needs you** (human-gated), then
the open list. Previously an agent's own queued/active tasks were scattered
mid-list and easy to lose (e.g. main's two queued tasks). `buildTaskList`
partitions into three disjoint buckets keyed off `taskAssignedToMe` +
`status !== 'blocked'`; blocked-mine rows stay in the open list.

## v0.5.11

### Fixed — transient-API-error DM storm: dedup every StopFailure kind, not just usage limits (DIVE-902)
_(commit 0198c81's message mislabels this DIVE-901; the tracking task is DIVE-902.)_

A sustained transient API error (Overloaded / "temporarily limiting requests")
under the systemd respawn loop fired ~550 identical "Transient API throttle …"
DMs at one user in a ~4-minute window. Two independent respawn-storm vectors:

1. **Opening DM sent unconditionally.** The DIVE-122 respawn-surviving notify
   stamp gated ONLY the usage-limit path; the transient-error and generic-stop
   paths re-DMed on every respawn. Now every DM path claims a helper-independent
   stamp keyed by episode KIND (`ratelimit` | `transient` | `stop`), so any one
   kind's storm collapses to one DM per cooldown window while a genuinely
   different kind still notifies.
2. **Non-exclusive stale-lock reclaim.** `tryAcquireResumeLock`'s stale-reclaim
   used a plain `'w'` open, so a thundering herd of queued StopFailures all
   passed the staleness check and all re-created the lock → all spawned a resume
   helper (observed: 520 helpers, each firing an end-ping). Reclaim is now
   unlink-then-`O_EXCL`, single-winner.

Base plugin only — the grok/codex/agy forks use the `notify-stop.ts` path and
carry no `stopfailure-notify.ts`/resume-helper code, so no fork port. Regression
coverage added in `test/stopfailure-hook.smoke.test.ts` (transient storm → 1
SEND; distinct kinds each SEND).

## v0.5.2

### Added — Escalate button on the `/task_<id>` detail view (DIVE-449)
The single-task detail (`/task_<id>`) now carries an inline 🔺 Escalate button
for open tasks. A tap runs `5dive task escalate` (semantics A, Mark's call):
flag for attention — bump priority a tier (cap urgent) + ping the owning agent
and the paired human. Mirrors the `tna:` tap-to-answer flow: re-gated sender,
fail-soft, the button drops after one tap (re-open `/task_<id>` to go high →
urgent). Ported across base + all forks (grok/codex/agy via generator parity,
opencode hand-fork SSE arch). Lockstep version bump 0.5.1 → 0.5.2.

## v0.4.79

### Added — Claude Fable 5 in the /model picker (DIVE-212)
`fable` (→ `claude-fable-5`) is now a selectable tier in `/model`, alongside
opus and sonnet. Opt-in only — no agent's configured model changes. The picker
keyboard, callback router, and write path are all generic over `MODEL_ALIASES`,
so the one-line alias addition lights up the button automatically.

## v0.4.78

### Added — per-topic gating for team groups (DIVE-159)
`GroupPolicy.message_thread_id`: when a group access entry is bound to a forum
topic, the agent only responds IN that topic and drops messages from other
topics / the General channel. Lets one agent's bot live in a multi-agent team
group (topic per agent) and speak only in its own lane, replying without an
@mention.

## v0.4.75

### Changed — carryover nudge: "Clear now" + "Remember & clear" (DIVE-180)

- The context carry-over nudge now offers three full-width buttons instead of the
  vague "Carry over / Not yet": **Clear now** (`/clear` immediately, no save — lose
  this session's context), **Remember & clear** (save a structured carryover, then
  `/clear`), and **Not yet** (dismiss).
- "Remember & clear" chains the reset safely: after dispatching
  `/telegram:carryover`, the server waits for the carryover file to actually land
  in memory (`newestCarryoverMtime`), then for the turn to settle (pane stable),
  and only THEN sends `/clear`. The fresh session auto-reloads the carryover from
  memory, so continuity holds without a heavier full restart (Mark's call: light
  `/clear` over restart). Bounded + best-effort: if the save never lands we leave
  the context alone.

## v0.4.74

### Changed — /task hidden from menu + /agents status dots

- `/task` is now `hidden: true` in the command registry — removed from the
  BotFather featured menu (the bare verb read confusingly next to `/tasks`). The
  command still works fully: `/task add <title>` creates as before; only the menu
  entry is gone. Parity golden baseline menu updated to match.
- `/agents` now shows each agent's status as a round color dot instead of the
  word — 🟢 active / ⚪ otherwise — for a faster scan.

## v0.4.73

### Added — ToS warning on the auto-rotate menu

- The `/account` rotation submenu body now appends an experimental / use-at-
  your-own-risk warning: rotating between Anthropic accounts on a usage limit
  may conflict with Anthropic's usage terms, and the user is responsible for
  complying with their account provider's terms. Mirrors the same copy added to
  the dashboard Auto-rotate toggle (app repo). Shifts compliance responsibility
  to the operator for an OSS CLI feature.

## v0.4.72

### Fixed — access.json read errors no longer wipe the allowlist (DIVE-159)

- `readAccessFile` treated EVERY non-ENOENT error as corrupt JSON: it renamed
  the file aside (`.corrupt-<ts>`) and fell back to EMPTY access, which silently
  denies every chat ("not allowlisted"). A filesystem READ error (EACCES from a
  root-owned edit, a mid-write rename race, a transient IO hiccup) is NOT
  corruption — the allowlist is valid, just momentarily unreadable.
- Now: ENOENT → fresh default (unchanged); an fs read error (has an errno code)
  → preserve the file and THROW a clear "cannot read access.json (CODE) — check
  ownership/permissions" instead of empty-denying; only a genuine JSON parse
  error (no errno) moves the file aside. Prevents data loss + the misleading
  "not allowlisted" on a permissions glitch.
- Surfaced by the team-bot dogfood: a `sudo` root edit of an agent's access.json
  made it unreadable to the agent user → wiped allowlist → dead sends. Fix the
  edit path (use `5dive agent telegram-access set`) AND harden the reader.

## v0.4.71

### Added — team-bot send-only mode + relay-in inbound (DIVE-159)

- Opt-in team-bot membership: with `TELEGRAM_SEND_ONLY=1` the plugin sends via a
  shared team-bot token (its own topic via `message_thread_id`) but NEVER polls
  getUpdates — the single team-bot listener is the sole consumer of that token, so
  N agents can share one bot without fighting over Telegram's one-getUpdates-per-
  token slot (a second poller = 409 = dead channel).
- Structural no-poll guard: in send-only mode `bot.start()` is never invoked, and
  the PID-slot takeover + `checkApprovals` are skipped (listener-only concerns).
- Inbound arrives as atomic JSON file-drops in `<state>/relay-in/` (dir-poll,
  oldest-first, id-dedup, ack-by-delete), emitted to the agent as the standard
  `<channel … message_thread_id=…>` notification — reusing the existing deliver
  path. Replies go back into the agent's own topic via the team token.
- Fully opt-in: with `TELEGRAM_SEND_ONLY` unset, behavior is byte-for-byte the old
  per-agent bot — provisioning never requires a team token.

## v0.4.70

### Added — bot-to-bot loop + rate guards (DIVE-162)

- Mandatory backend safety layer before any cross-box auto-reply ships. Bot API
  10.0 lets bots see and reply to each other; two auto-replying bots in one group
  would otherwise ping-pong forever, and a chatty mesh blows Telegram's
  ~20-msg/min/group cap.
- `gate()` now branches on `from.is_bot` **before** the normal allowlist/pairing
  path, so a bot sender can never trigger a pairing code or a DM auto-reply.
- New `botToBot` access config (`enabled`, `allowFrom`, `maxPerMin`,
  `dedupeWindowMs`). **Default-deny**: with no config, every bot-sender message is
  dropped. When enabled, a bot must still be allowlisted for its chat, and passes
  only within dedupe (identical chat+sender+text inside the window = loop echo)
  and a per-group rolling-minute rate cap (default 12/min, the circuit breaker).
- Guard logic lives in a pure, dependency-free `botguard.ts` so it's unit-tested
  without booting the long-polling server (`test/botguard.test.ts`, incl.
  ping-pong simulations). Forks (codex/grok/agy) can adopt it when cross-box
  auto-reply lands there.

## v0.4.67

### Added — reply to a button-less gate alert to answer it (DIVE-145)

- A `🙋 [DIVE-N] needs you` alert for a **manual** gate carries no tap buttons
  (only decision/approval do), so answering used to mean a dashboard trip. Now
  replying to the alert in Telegram with the answer text clears the gate: the
  inbound handler detects a reply whose replied-to message is one of our own
  gate alerts, extracts `DIVE-N`, and runs `5dive task answer DIVE-N --value=<reply>`,
  then the CLI pings the owning agent to resume (same path as the `tna:` buttons).
- **Carve-out:** `secret` gates are **never** answerable over chat — the raw
  value would persist in Telegram history and we deliberately never store
  secrets in the task db. A reply to a secret gate gets redirected to the
  out-of-band `5dive task answer DIVE-N` (no `--value`) flow instead.
- Source of truth is the **live** gate (re-read via `task show`), never the
  alert text, so a dashboard/CLI answer landing between alert and reply can't
  double-answer. decision/approval replies are nudged toward their buttons.
  Fully fail-soft: any miss replies a one-line nudge and never leaks the reply
  into the agent's chat stream.

## v0.4.66

### Fixed — /account "Failed to list accounts" when the CLI exits nonzero (DIVE-125)

- The `/account` menu read `5dive account list --json` (and agent-list /
  usage / rotation) via raw `execFileP`, which **rejects on any nonzero exit
  and discards stdout**. On some boxes a stray stderr warning flips the CLI's
  exit code even though it wrote a valid `{ok,data}` envelope to stdout — so the
  plugin threw the good data away and surfaced "Failed to list accounts. Try:
  sudo 5dive account list", despite the CLI working. The four readers now go
  through a shared `read5diveJson()` helper that **parses stdout regardless of
  exit code** (the envelope's `ok` flag is the real success signal), giving up
  only when there's no valid JSON — matching the tolerant `run5dive()` the
  codex/grok/agy variants already use.

## v0.4.40

### Added — auto-resume on transient API errors

- **`hooks/resume-after-error.ts`** — new detached recovery helper for
  transient API failures (Overloaded / 5xx). When claude exhausts its built-in
  retries on an overloaded response it aborts the turn and drops to an idle
  prompt; the `while true; claude; done` agent loop only restarts on process
  *exit*, so the still-running-but-idle session used to sit there until a human
  nudged it. `stopfailure-notify.ts` now detects these (distinct from a usage
  limit) and forks this helper to type `continue` with growing backoff
  (`20/45/90/150s`, 4 tries), verifying via the transcript that claude actually
  picked back up. Shares the per-agent resume lock with the rate-limit flow so
  only one helper drives the pane at a time.

### Fixed — StopFailure notify fanned out to all chats on autonomous turns

- On a turn with no Telegram inbound (cron / long-running background agent),
  the StopFailure notifier fell back to *every* allowed chat — both paired DMs
  and the supergroup's General channel — instead of the agent's bound forum
  topic. Added `getGroupTopics()` (access.ts) and switched the autonomous-turn
  fallback to route into the configured group topic(s) (`message_thread_id`),
  so an agent's failure alert lands in its own thread. Falls back to all chats
  only when no group is configured.

## v0.1.1

### Added — bot slash commands

- **`/help`** — full command listing (replaces upstream's two-line version).
- **`/status`** — pairing line **plus** session health for paired senders:
  uptime, model, last activity, cwd, claude version (read from
  `~/.claude/sessions/<pid>.json`), plugin version, and the host's
  `5dive` CLI version when the binary is on PATH. Pairing-only output
  preserved for un-paired senders.
- **`/stop`** — interrupt the agent's current task. Sends `C-c` to the tmux
  pane the running claude session lives in.
- **`/restart`** — `SIGTERM` claude; systemd's respawn loop brings it back
  within ~2s. Useful when claude is stuck.
- **`/agents`** — list sibling agents on the same host via
  `sudo -n 5dive agent list --json`. Marks "← you" against the agent owning
  the bot. Requires the agent user to have passwordless sudo for 5dive (the
  default on 5dive-managed hosts).
- **`/tasks`**, **`/task add <title>`**, **`/org`** — drive the host-shared
  task queue + agent org chart via `sudo -n 5dive task|org … --json`.
  `paired-5dive`-scoped (hidden + no-op on upstream-only hosts). Task titles
  are passed after `--` and `created_by` is the sender's Telegram @handle.
- **Forum-topic capture on inbound + reply** — inbound `<channel>` meta now
  carries `message_thread_id` when a message comes from a non-General topic
  in a supergroup (e.g. a "#5dive" thread). The `reply` tool accepts a
  matching `message_thread_id` arg that's passed through to Telegram's
  sendMessage/sendPhoto/sendDocument, so replies land in the same topic
  instead of falling back to the supergroup's General channel.
- All slash commands are registered via `setMyCommands` so Telegram surfaces
  them in the autocomplete menu.

### Added — v0.1.0 carried over

- Bundled lifecycle hooks (`hooks/pretool-question.sh`, `hooks/stop-reply-check.sh`)
  declared via `hooks/hooks.json` — eliminates the need for `5dive-cli` to
  patch hooks into `settings.json` externally.

### Deferred

- `stop-failure-telegram.sh` — coupled to `/usr/local/lib/5dive/resume-after-reset.sh`.
- Multi-agent routing (1 bot ↔ N agents).
- CLI-agnostic plugin variants (codex / opencode / etc.).
- `/route`, `/spawn`, `/quiet`, `/verbose`, `/usage` — slash command shortlist
  for v2.

### Notes

The "channels" feature (the system-reminder injection on inbound messages)
is gated by claude's internal channel allowlist. For our fork to work as a
channel surface, the host needs `/etc/claude-code/managed-settings.json`
with an `allowedChannelPlugins` entry for `telegram@5dive-plugins`. Without
it the plugin still loads as a regular MCP server (tools callable, but no
auto-injection of inbound messages). 5dive-managed hosts get this
allowlist via the 5dive-cli installer; standalone OSS users currently need
to write the managed-settings file themselves.
