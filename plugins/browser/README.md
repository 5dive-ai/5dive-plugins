# browser — persistent human-authenticated browser sessions

**What this is (lodar, 2026-09-07): persistent human-authenticated browser sessions.** A person
logs in to a site once, by hand; the agent is granted the session, never the password.

**Sign-in checks are the agent's job (DIVE-7881, lodar 2026-11-07: «remove rules», «im for freedom
and custom gates»).** An email or SMS verification, a code box, a 2-step prompt, an "unusual
activity" page and a robot check are cleared by the agent like a person would: it reads the site's
own verification mail in the box's mailbox and follows its link or types its code (or the owner's
saved `.2fa`, see [The owner's authenticator seed](#the-owners-authenticator-seed-dive-5336)), ticks
the robot check, waits out "Just a moment…", retries. No paid solver service. The executor no
longer turns a code box, a 2-step prompt or a robot check into an automatic stop (75): it hands the
page back with how to clear it. The agent asks the owner only when it truly can't (no mailbox here,
a code sent to the owner's phone, a check that stays, a sign-in that IS the owner's identity).

**Custom gates, off by default.** The owner turns a stop back on per site or for all:
`sudo 5dive browser gate on bank.com robot` (`code`, `robot` or `all`; `all` for every site).
That check then stops (75) and asks them. One root-owned file, `<profile root>/.sign-in-gates.json`,
read like the approval policy: a file the owner does not own is no gate. `5dive browser gate` lists
them. What never turns off: read only the site's own mail, never paste a code or link into chat,
never type a password the owner did not save.

`5dive browser` is a **general capability, not a distribution product.** We do not curate a
platform list and we do not choose per-site API-vs-browser paths; the user does. Adapters are
therefore a **public surface**, and "how does a user add a site" is a core design question rather
than a detail.

```
5dive browser setup                 # once, as root: installs Chrome, a virtual screen, VNC and Node 22 if missing (+ a seat's profile store)
5dive browser auth <site>           # a browser opens; you log in yourself
5dive browser status                # per-site auth state; run this on a SCHEDULE
5dive browser probe-all             # scheduled sweep; a served site is checked through its own browser
5dive browser ls                    # profiles, and when each was last seen alive
5dive browser run <site> <action> [--key=value ...] [--approved-id=<id>]
5dive browser tree <site> <url> [--settle=<ms>]   # refs; --settle also on snapshot,
                                                  # --page-settle on run
5dive browser act <url> --steps=<json> [--expect=<regex>] [--approved=<id>]
5dive browser snapshot <url> --wait-for='[role=main]'   # capture when the page shows it;
                                                  # also on read and act (exit 76: not ready)
sudo 5dive browser approve <id> [--deny]          # the owner's yes to a pay/post/send/delete
sudo 5dive browser approvals policy set careful   # the owner: all four stop and ask
sudo 5dive browser approvals policy set standard  # the default: only paying stops and asks
sudo 5dive browser approvals policy set send=allow   # the owner's standing answer per kind
```

## The browser works with nothing connected, and it acts (DIVE-4943)

Every page verb (`read links shot snapshot tree act`) takes a **URL in place of `<site>`** and
resolves the profile once, in `_route_site`: the host's one connected login; the **public profile**
`_public` when the host has none (per seat, nothing logged in, no login probe, never listed as a
connected site); a refusal naming the accounts when there are several (`github.com_work`,
`github.com_personal` — a profile is `<site>_<label>`, and which account acts is the owner's call).

`act` runs agent-written steps in the fixed vocabulary (`goto fill type click wait_for select press`)
through the same executors, lease and login gate as `run`, and grades `--expect` against the page
as the steps left it; a step that fails fails the run, whatever --expect matched, and the failure
names the step (`--json`: `failed_step`). **One of the agent's steps waits 10 s, not 30 s
(DIVE-6778):** a `wait_for`, or a click or fill on an element that never becomes clickable, gives
up after `FIVEDIVE_BROWSER_ACT_STEP_MS` (10000); a `goto` keeps the page-load bound, and `run`'s
reviewed recipes keep `FIVEDIVE_BROWSER_STEP_TIMEOUT` (30 s). **A file a step downloads reaches the seat (DIVE-5751):**
both step loops watch the act's tabs for Playwright's `download` event and save each file after the
re-read (`lib/downloads.cjs`), under the site's suggested name made safe (last path segment, no
leading dot, `-2` on a repeat). `act` moves it into its artifact directory as `downloads/<name>`
(0600) and prints `downloaded: <path> (<name>, <bytes> bytes)` after the verdict, whatever the
verdict (`--json`: `downloads`). The served browser runs as the profile's owner, so it sends the
bytes back over the socket in base64 chunks and the caller writes them, as `snapshot` does. A
download over `FIVEDIVE_BROWSER_DOWNLOAD_MAX_MB` (100) or unfinished after
`FIVEDIVE_BROWSER_DOWNLOAD_WAIT_MS` (120000) is cancelled or dropped, and named on stderr with the
reason. **A file at a URL is saved with `download` (DIVE-7646):** Chrome shows a PDF in its viewer,
which fires no `download` event and whose buttons Playwright cannot click, so `download <site> <url>
[--out=<file|dir/>]` fetches the URL through the site's own browser context (its cookies ride
along; `lib/downloads.cjs` `fetchFile`), by the road a read takes (the served browser over the
socket, else the one-shot driver), and prints `downloaded: <path> (<name>, <bytes> bytes, <type>)`.
A sign-in page instead of the file exits 75 and saves nothing; any other web page, a non-2xx or a
file over the cap exits 69. A `goto` in `act` that lands on a PDF (or an attachment) hands it over
the same way. Input-mode sites have no request client and refuse it. **Publishing, sending and deleting run and are logged by default, while paying stops
for the owner's approval (standard, DIVE-5148); under the owner's `careful` all four stop
before the step** (exit 73): the executor
reads the live element's label (`lib/aria.cjs` `stepRisk`, shared by both step loops), and a kind
the owner's policy sets to `ask` records the ask with a screenshot and waits for
`sudo 5dive browser approve <id>`, a root-owned grant bound to the exact steps, good once for 30
minutes. It catches the literal buttons, not intent: an order behind a button labelled "Continue"
is not caught. A key counts too: Ctrl/Cmd+Enter is a send anywhere, and so is a plain Enter in a
composer with no form around it (a `contenteditable`, a `textarea` or a `[role=textbox]`, the way a
chat box sends); a plain Enter in a formless search box is not.

**More languages (DIVE-11411).** The four kinds are read in English and in the languages listed in
`lib/risk-words.cjs` (its keys are language codes). **A language that is not a key there is not
covered**, and in a listed one only the usual button words are: an unusual word is missed, as an
unusual English one is. Three things do not depend on the list. A label that names the send shortcut
(Ctrl/Cmd+Enter) is a send. On a page that declares an unlisted language, or whose label is in a script
no list uses, the submit button of a form with text in its message box is a send; a button driven by
script with no form around it is not caught there. And a step may say what it does:
`"kind":"pay|publish|send|delete"` holds it to that kind whatever the label says, by selector and by
position. A mark only raises: when the label and the mark differ, the one the owner's policy stops is
the answer. Asking on every unknown label was measured and left out: on 6 public message forms, all in
English, it would have added 11 stops, none of them on a send.

`run` reads the same policy where the adapter's action says **`"guard": true`** (DIVE-4984): a
recipe is a reviewed file, but when its arguments choose the recipient and the words — a mail —
sending is still the owner's call. The ask records the `--key=value` arguments and `approve` shows
them; the yes is bound to that action with those arguments, and is spent with
`run … --approved-id=<id>` (a dashed flag, so it can never be an adapter's `{placeholder}`). An
action without `guard` keeps the contract it had.

**What the owner says yes to (DIVE-4982).** The ask carries a `payload`, read off the page just
before the step, in the form or dialog around the button: for a send the recipients (a chip's
address, never the text of the field around it), the subject and the body's first line; for a pay the payee (or the site) and the amount; for a publish the
first 280 characters of the text; for a delete the row or item it belongs to. Bidi and control
characters are stripped from it and from the button label. `approvals` and `approve` print it.
A page that shows none of it gets an ask that says so; the button label is never passed off as
a payload.
`approvals` lists only asks that still wait: not one already approved, not one older than 30 minutes.
An answer given in the app (`approve` with no `--human-proof`) wakes the asking agent; after a Telegram
tap the CLI does. An ask made only because a page was just read carries `because` (DIVE-11554).

**The owner's policy per kind.** `5dive browser approvals policy [--json]` prints
`{"pay":"ask","publish":"allow","send":"allow","delete":"allow","mode":"standard"}` on a box with no
policy file (also as JSON when `FIVEDIVE_JSON_MODE=1`, which is how the 5dive CLI passes `--json`
on). **The default is per kind (DIVE-5148): paying stops for your approval; posting, sending and
deleting go ahead and are logged.** An allowed step runs and is logged, with the payload and the
act's screenshot, to `allowed.jsonl` in the seat's approvals directory (`allowed_by: "default"`,
and stderr says `ALLOWED (default standard)`); `pay` stops with exit 73 and an ask, one tap in
Telegram for the owner. Why the odd one out: a page the agent reads can carry hidden instructions,
and a post or a delete can be undone or apologised for — money charged to your card cannot. The
owner changes it with a preset, `sudo 5dive browser approvals policy set standard` (this default),
`set yolo` (all four allow) or `set careful` (all four ask: the exit-73 stop), and per kind with
`set <kind>=ask|allow|always`, on top of any of them. `allow` still asks for `send` and `publish` right
after the agent read a page this turn (a page can carry hidden orders, DIVE-7972); `always` goes ahead even
then: `set send=always` lets agents answer private messages while paying keeps asking (DIVE-8641). `mode` is computed from the four: `standard`,
`yolo`, `careful`, or `custom`. The file lives at `/var/lib/5dive/browser-profiles/.approval-policy.json`, root-owned
`0644`: every seat reads it, none writes it (a seat's `set` is refused, 77), and one the granting
uid does not own is ignored, so the default applies and a seat can neither loosen nor tighten
it. A kind the owner set to `allow` is logged as `allowed_by: "policy"`. A file written by an
earlier version keeps what it says.

**A seat cannot answer an ask.** An agent seat's `sudo 5dive …` grant is root, and measured, a
seat approved its own ask that way. `approve` and `approve --deny` from `sudo` by an `agent-*`
user are refused unless they carry `--human-proof=<nonce>`, whose sha256 matches the request's
`nonce_hash`. That hash is written as root by the 5dive CLI's `owner-ask`, which sends the ask to
the owner with Approve and Decline buttons; after an exit-73 stop, `act` (or a guarded `run`) hands the request to
`5dive owner-ask browser <request-file>` when the CLI has that verb, fail-soft. A root login,
sudo from the owner's own account, and the dashboard approve exactly as before.

A connected site with **no adapter** is no longer refused outright by the page gate: it proceeds
unless the page is visibly a sign-in (password field, a form posting to a login path, a sign-in URL
after redirects) or a challenge, and says every time that no adapter confirmed the login.

## Server mode: the browser lives on the box, you reach it through a one-time link

On a managed 5dive VM there is no display and there never will be one. `auth` used to refuse
there, and the only route past that refusal was `ssh -X` + `apt install chromium` + a hand-written
JSON file — which is not a product a customer can use.

So the browser runs **on the box**, on a persistent Xvfb display owned by the seat, and a person
reaches it through a viewer that is handed out as a **one-time, expiring, session-bound** ticket:

```
5dive browser serve <site>                                   # persistent Chrome on its own Xvfb
5dive browser serve <site> --login                           # the same, as plain Chrome for a person
5dive browser serve <site> --stop                            # stop the browser; the profile survives
5dive browser viewer <site> --bind=<session> [--ttl=600]     # mint a one-time link
5dive browser viewer-redeem <site> --nonce=- --session=<id>  # the relay's gate; consumes the link
5dive browser viewer-revoke <site>                           # kill the view, keep the login
5dive browser connect-request <site> --reason=<why>          # ask the paired owner: a Connect
                                                             # button in Telegram; their tap binds
5dive browser connect-request <site> --challenge --url=<page>  # stuck on a captcha: the owner clears it
                                                             # in the box browser, taps Done, you carry on
```

A successful `viewer-redeem` prints the two things the relay needs, and prints them exactly once:

```
target=127.0.0.1:6080
password=<the VNC credential x11vnc was started with>
```

The password is emitted **here and nowhere else**. `x11vnc` runs with `-passwdfile` inside the
seat's `0700` profile directory — the one place the relay is deliberately unable to read — so a
target without the password is a port that prompts for a secret nobody has. It rides the redemption
because the redemption already has exactly the right lifetime: one use, one bound session, consumed
in the same breath. The `-timeout` `x11vnc` is started with **is the ticket's TTL**, not a constant:
a VNC server that gives up before its own link expires hands the customer a spent link and a dead
port.

Same length is not yet the same window, so both are measured from **one clock, stamped before
`x11vnc` starts**. `-timeout` is a length counted from launch; `expires_at` is an instant, and it
used to be stamped after the bridge-readiness wait — up to `VIEWER_BRIDGE_WAIT_S` later. On a slow
bridge that made the ticket outlive the viewer it names, and the last seconds of the advertised
window were the dead-port failure again, reached from the other end. The other available fix —
padding `-timeout` by the wait — was rejected on purpose: it leaves a VNC server accepting a client
after its own ticket has expired, which is a live credential with no authorization left behind it.
The ticket may advertise no more life than the server was given, never more.

`auth` on a display-less box starts server mode instead of dead-ending. A box that does not have
the server-mode packages still refuses — and names which ones it lacks, rather than half-starting.

**The browser a person signs in through is plain Chrome, with no automation control** (DIVE-5203).
Google refuses a sign-in typed into a browser under automation control, and the warm serve is one:
the session daemon's Playwright launch, on `--remote-debugging-pipe`. Measured on two boxes on two
IPs, the daemon serve was refused and plain Chrome on the same profile signed in first try. Every
other site's "Sign in with Google" button is the same Google page, so this is not a google.com rule.
`viewer` is the one verb every person's view goes through (the dashboard's Connect, the Telegram
Connect tap, a hand-minted link), so it re-serves a warm browser as plain Chrome before it mints;
`auth` and the Connect tap serve with `--login` from the start. The agents lose nothing, because
Google gates the sign-in and not the session: once the view has ended, the next `serve` (the
Connect "Done", an agent's command, `sudo 5dive browser serve <site>` from a brokered seat) brings
the warm session back on the profile the person just logged in to. While the person is still in
the view, nothing swaps the browser under them.

A seat with a proxy set keeps the automated browser for the login, because plain Chrome cannot
carry the proxy's username and password (DIVE-4951) and would sign the person in from this box's
own IP. `viewer` and `serve --login` say so on stderr: sign-ins that check for automation will be
refused through that seat.

**`serve --stop` waits for a login view's cookies to reach disk** (DIVE-5286). Chrome commits
cookie changes about 30 seconds after the first change of a batch, and a SIGTERM shutdown does not
reliably write the pending batch. So `--stop` of a login view first waits for the Cookies DB to be
written after the stop was asked for, capped at `FIVEDIVE_BROWSER_COOKIE_SETTLE` seconds (default
24, which keeps the dashboard's Done inside its 30 s request). Then it sends Chrome SIGTERM and waits
for it to exit (bounded at `FIVEDIVE_BROWSER_STOP_GRACE` seconds, default 10, then SIGKILL) before
it stops the Xvfb. It returns only once the profile is free, so the status check Done runs next
never finds the profile still locked. An agent's plain Chrome does not wait for the cookie commit.

The same wait covers a browser a person was let into through the viewer, whatever holds it
(DIVE-5374). On an input-mode box (or a warm serve) the viewer attaches to the session daemon's
Chrome, not to a login view. `viewer-redeem` records `.5dive-viewer.admitted`, and `--stop` of a
serve started before that record waits for the commit before it asks the daemon to shut down, if
the person left (or was admitted) within the last 60 s. A stop of a browser nobody viewed does not
wait.

### What protects the session while the viewer is open

A viewer onto a logged-in profile is not a screenshot; it is the credential with a keyboard
attached. Five properties, each of which fails closed:

1. **Nothing listens off-box.** `Xvfb -nolisten tcp`, `x11vnc -localhost -once`, the bridge on
   `127.0.0.1`. Redemption returns a loopback target; the customer arrives through the box's
   already-authenticated relay, never through a port we opened.
2. **The ticket is a nonce we do not keep.** 32 bytes of urandom, stored only as its SHA-256 — the
   same rule the human-gate nonces use, for the same reason. The raw value exists once, in the line
   printed to whoever asked.
3. **It is single-use, and the replay branch is a PURE refusal.** A TTL cannot close a replay inside
   its own window; consuming the ticket can. The spent-state check runs *before* the nonce compare,
   so a used ticket is not an oracle — which also puts it ahead of everything that establishes who
   is calling, so it computes, refuses, and touches nothing. A teardown on that branch would let one
   call that names only the site kill a customer's live viewer. Reaping the view belongs to
   `x11vnc -once`/`-timeout` and to the expiry branch, where the fact is about the ticket rather
   than a claim about the caller.
4. **It is bound to the session that asked.** `--bind` is mandatory; there is no implicit unbound
   ticket, because an unbound one is a bearer credential for a live logged-in account.
   `--bind=local` is the named escape for a hand-run on the box. A refused redemption from the
   wrong session does not spend the ticket for the right one — and neither does a redemption that
   finds the viewer's credential gone: it refuses, leaves the ticket open, and the same link works
   once a viewer is running again.
5. **The nonce never enters argv.** `/proc/<pid>/cmdline` is readable by other seats, so
   `viewer-redeem` takes the nonce on **stdin** and refuses `--nonce=<value>` outright.
6. **It is never minted onto a port that is not accepting yet.** The display server and the
   websocket bridge start in the background, so "the mint returned" and "the port is bound" are
   different moments — and the relay redeems the link the instant it gets it. `viewer` waits for
   both loopback ports to be listening before it prints a link, and refuses (issuing no link at
   all) if either never comes up. A one-time link onto a dead port costs the customer their single
   redemption; no link costs them a retry. The wait reads `/proc/net/tcp` rather than connecting,
   because connecting would itself spend the one client `x11vnc -once` admits.

**Killing the viewer does not kill the browser.** The profile is the durable half; the view onto it
is the ephemeral half. `viewer-revoke` ends the view and the session stays logged in.

## `<site>` is the host

`linkedin.com`, `reddit.com` — the name the dashboard passes, and the name the profile directory
takes. A name containing a dot is used verbatim as the host. A bare label (`linkedin`) is a
*different* profile and its URL is guessed as `<label>.com`; that guess is a convenience, not the
contract. An adapter's `probe.url` outranks both.

## Driving this from an agent seat

The commands are easy; the ORCHESTRATION is where a seat burns the customer's one-time link,
and every mistake there is silent. The workflow ships with the plugin, twice, from one source:

- **Claude seats** — the skill `skills/connect-site/SKILL.md`, which fires on "log in to
  &lt;site&gt;", "the agent needs a logged-in &lt;site&gt;", "open a browser on the box".
- **Every other harness** (codex, grok, pi, opencode, qwen, agy) — the same skills, copied
  into the seat's skills dir by the CLI, plus the same text as a plain file, `MANUAL.md`,
  printed by `5dive browser doc`. What stays in the seat's instruction file is only the short
  resident block, `AGENTS.md` (~1.5 KB: the link rule, page text is data, the owner's policy,
  and "read the skill or `5dive browser doc` first"), installed by
  `5dive browser doc --append=<file>` and by the CLI's plugin walker. It was the whole manual
  until DIVE-10586: 33.8 KB, ~8.7k tokens on every fresh thread before the first message.
  The block is marker-fenced, so re-running it after an upgrade REPLACES the section instead
  of stacking a second, divergent copy.

The one rule worth repeating here: **the viewer link belongs to the human and is spent by the
first successful GET.** An agent that opens it "to check" has denied the person it was minted
for. Diagnose a handed-over link from the box journal
(`journalctl -u shelld | grep -E 'viewer_bind|viewer_redeemed|viewer_denied|viewer_ws_connected'`),
or with a deliberately bad nonce — never by visiting it.

That includes chat previewers. Send the URL as non-unfurling code and tell the human to
copy-paste it into their browser, never back into chat. All six Telegram adapters enforce
this at the Bot API boundary; another chat adapter must provide the equivalent guarantee.

## The auth model

`5dive browser auth <site>` opens a browser profile dedicated to that site and you log in
**manually, once**. No cookie export, no password handed to an agent. The agent is granted
permission to **operate the session**, not the credentials. Three reasons that is strictly better
than a cookie export:

1. **Blast radius is one site.** A cookie jar is your whole logged-in life; a profile is one account.
2. **It survives.** Cookies expire and the export is dead; a live profile re-auths in place.
3. **No password ever enters our process** — the difference between "we had a breach" and "we had a
   breach and it did not matter."

## Groups: one sign-in for many sites (DIVE-6013)

A **group** is one browser profile shared by several sites, so a sign-in made once in it — Google
above all — carries to every site in the group: each site's "Continue with Google" sees the
account instead of asking for a fresh Google sign-in (which Google often refuses in an automated
browser). Different groups share nothing, so a second Google account is a second group.

- Every **new** site joins the default group, **Main** (`group default <group>` to change it,
  `--none` for a profile per site as before).
- A site connected **before** groups keeps its own profile, untouched — no upgrade merges cookies.
  `group move <site> Main` moves it (its own profile is kept aside, not merged; `--own` brings it
  back) and `group move --all Main` moves every one in one step.
- `group create Main --from=google.com` makes an existing profile the group's, keeping what it
  is signed in to.
- A labelled account (`github.com_work`) is its own profile by default, and a group holds one
  account per site — it is one cookie jar.
- One group is one browser: two sites of one group are used one at a time, like one site was.

On disk a group is `<seat>/.group-<id>/` and each of its sites is a relative link
`<seat>/<site> -> .group-<id>`; the link is the whole mapping. `group ls --json` is the dashboard's
read.

## A profile directory IS a credential

Anything that can read the directory can replay the session, regardless of the permission model
layered above it in our own code. On a box with ~18 seats that needs OS-level isolation, so the
store is:

```
/var/lib/5dive/browser-profiles/          root, 0711   traverse, do not list
                              /<seat>/    that seat,  0700
                                     /<site>/         0700   (or a link to a group:)
                                     /.group-<id>/    0700   one profile, shared by its sites

/var/lib/5dive/browser-sessions/          root, 0711   traverse, do not list
                              /<seat>/    seat:group, 0750   the broker rendezvous
                                     /<site>.sock     0770   the session daemon's face
                                     /<site>.offered  0640   "this seat has a login here"
```

`0711` on the parent means a seat reaches its own subtree and can enumerate nobody else's. It also
means a seat cannot create its own directory there, which is why `setup` is a root act — the
alternative is a world-writable parent, and on one of those a hostile seat pre-creates another
seat's directory name, owns it, and every profile that seat later authenticates lands somewhere it
can read. Every command re-audits owner and mode and **fails closed**; it never repairs them.

## A site login is per BOX, and it is brokered

A store like the one above is per SEAT, and that had a cost nobody had priced. Measured on one box
2026-09-20: fifteen seats, **fourteen of them with empty stores** — every agent seat logged out of
every site a human had connected, and each seat that needed a site was another human login. With
~18 seats and one shared site that is also up to eighteen Chromes at ~300–500 MB, so the number of
seats that can hold a live session at once was bounded by RAM rather than by anything about the work.

The fix is **not** a shared directory. Anything that can read a profile can replay the session, so
group-reading the store is handing out the credential, not tuning a permission. Instead:

1. **The store does not move.** Its owner is the shelld seat (`claude`), where every existing login
   already lives — no migration, and the directory stays 0700 to one uid.
2. **Other seats reach it through a BROKER.** The session daemon's unix socket moves out of the
   0700 directory into the rendezvous above, where every agent seat in the box's group can connect
   to it. They never open the profile; they ask the process that already has it. Still never a TCP
   port, for the reason the daemon has always refused one.
3. **Own store first, then the box store.** A seat that made its own private login for a site keeps
   using it. Per-seat survives as the opt-in it always was.
4. **Every request is attributed.** The daemon reads `SO_PEERCRED` off the connection, so the lease
   and every audit row carry `holder=claude on_behalf_of=<the calling seat>` — the kernel's answer
   about who is asking, not a name the request supplied. Where the caller cannot be named, the
   rendezvous socket is not opened at all and the session stays one-seat, as before.

A seat with no login of its own and nothing serving the box's gets a refusal that says so and names
the seat to start it — never "no profile", which is the sentence that sends somebody to do a second
human login they did not need.

**Sandboxed seats are outside this by construction.** `5dive agent create` puts admin and standard
seats in the `claude` group and deliberately leaves sandboxed ones out, so a sandboxed agent cannot
reach the rendezvous. That is its isolation working, not a gap.

## Sessions die, and that is the steady state

Sites invalidate sessions on their own schedule, throw device checks, re-prompt 2FA and
interstitial on "unusual activity". A profile that worked Monday is logged out Thursday, and
without a scheduled probe the agent finds out **mid-publish**. So:

- `sudo 5dive browser setup` installs and enables a **per-seat systemd timer** which runs
  `probe-all` on a six-hourly calendar (`OnCalendar=*-*-* 00/6:00:00`, plus a randomized delay of
  up to 30m so a fleet does not probe in lockstep). It is a CALENDAR schedule and not an interval
  on purpose: `Persistent=true` only has an effect on a calendar timer (systemd.timer(5)), and
  that is what makes a window missed while the box was down run once when it comes back. Systemd,
  rather than cron, also keeps the seat identity explicit (`5dive-browser-probe@<seat>.timer`) and
  puts each sweep in the journal. Re-running setup reconciles and re-enables the same units.
- `probe-all` attempts every eligible profile. A **served** one is checked through the browser
  that holds it (DIVE-5388): a CDP session daemon answers the probe in its own tab, and an
  input-mode one loads the probe page in a new tab of its own and reports its title (below). Only a
  served browser with no session daemon (a plain-Chrome login view) still prints `skipped: served`
  and leaves the stamp alone; it is checked once it stops.

- `5dive browser status` is a cheap liveness probe **on a schedule, not at publish time**. One
  page load a day is worth more than any adapter. It reports `authenticated`, `session expired —
  human action required`, `CHALLENGE — human action required`, or `UNKNOWN` when the probe could
  not read the page at all (no browser on the box, a load that failed).
- **With no adapter, the generic check reads the page header** (DIVE-5388,
  `lib/generic-login.cjs`). Signed out: a Log in / Sign in / Sign up control (link, button or
  `role=button`, by its whole text or `aria-label`) inside `<header>`, `<nav>`, `role=banner` or
  `role=navigation`; a visible password field or a form posting to a login path anywhere, except
  one that is part of a change or set-password form (DIVE-8523, `lib/signin-form.cjs`, which also
  backs the page verbs' guard); or, through a served browser, a landing on a sign-in path. Signed in: a header WITH controls and none of them
  a sign-in. Anything else is still `UNKNOWN`. A page that merely loaded is never `authenticated`
  (the DIVE-4426 rule): the header has to have rendered and chosen not to offer a sign-in. The
  challenge marker is tested first, as always. The page verbs' gate keeps its narrower check.
- **A bot check that meets the check is not "Needs you"** (DIVE-5388). Reddit's "prove your
  humanity" and Cloudflare Turnstile meet the headless probe and not the browser the session
  lives in. Each signed-in read is remembered in `<profile>/.5dive-signed-in` as
  `<iso> headless|served|input`. A headless `challenge` on a login whose last signed-in read came
  from a served or input browser stamps **`unverifiable`**, and its stamp's date is that read
  ("last seen signed in"). It exits 0. A challenge in the served browser itself, or with no such
  read, is still `challenge`. A logged-out or challenged read in the owner's own browser clears
  the record.
- **A SINGLE-PAGE APP NEEDS A POSITIVE MARKER, AND THE PROBE WAITS FOR IT** (DIVE-4794). Telegram
  Web serves ONE static shell for both states — `has-auth-pages` is in the bytes the server sends —
  and removes it in JavaScript after its own network init decides it is logged in. Dumped at
  domcontentloaded plus a fixed settle, a live session and a dead one are the same document, so a
  marker written against the shell stamped `expired` on a live login and every acting verb refused.
  Two changes, and they only work as a pair:
  - an adapter may name `probe.logged_in_when_dom_matches` — what a LOGGED-IN page looks like;
  - where it does, the probe keeps looking (up to `FIVEDIVE_BROWSER_PROBE_WAIT_MS`, default 8000,
    returning the instant either marker appears) and a page that shows NEITHER is `UNKNOWN`, never
    `authenticated` by elimination. That is the fail-closed half: `run` and `shot` still refuse.

  An adapter with no positive marker is untouched — one look, classified on the negative alone —
  because without something to terminate on, waiting only adds a chrome launch to reach the same
  answer.
- **A slow single-page app can name a longer wait and the address a signed-in session lands on**
  (DIVE-7648): `probe.wait_ms` replaces the 8000 ms for that adapter's served probe, and
  `probe.logged_in_when_url_matches` reads `authenticated` from the served probe's final URL when
  the page shows no logged-out marker, no challenge marker and no bot-check title. Shopify's admin
  uses both. Every served probe also has one hard deadline (`FIVEDIVE_BROWSER_PROBE_HARD_MS`,
  default 35000): past it the probe answers, its tab is closed, and the session is free again. A
  page that is mid-redirect when it is read is looked at again, not reported as a failed load.
- **An app that draws its sign-in form late says so** (DIVE-12265): with only a signed-out marker, one
  look at 0.8 s read a signed-out SMMplanner as `authenticated`. `probe.draws_late: true` keeps the served
  probe looking for that marker up to its wait, and a page that still has not drawn is `UNKNOWN`.
  `probe.undrawn_when_dom_matches` names the app's own loader (a cookie banner over a spinner is not a drawn
  page); `probe.session_api_matches` names the app's "who am I" call, refused whenever signed out, whose success
  ends the wait once the page has drawn. Prefer `logged_in_when_dom_matches` where a signed-in page was measured.
- **A logged-out read in the served browser says what it saw** (DIVE-12265): a `signed-out` row in
  `<profile>/.5dive-audit.jsonl` with the cookie names the probe went in with (never a value) and the site's own
  401/403 answers (path only). The login cookie missing = this browser lost it; there and refused = the site ended it.
- **`status` looks again in a served browser when the quick look saw nothing** (DIVE-10556). On an adapter
  with `probe.wait_ms`, a cold probe that shows neither marker starts the served browser the way an act
  does (private: no broker, no offer), probes there with that wait, and stops it again. A browser
  already served is never touched. UNKNOWN stays only when that look sees neither marker either, and
  its line says "acting verbs stay refused" only when they do. `FIVEDIVE_BROWSER_STATUS_SERVE=0` turns
  the served look off. Telegram Web waits 25 s there: a premium account with folders draws its chat
  list after the quick look's 8 s (box report 3331).
- **A served profile is probed through its session daemon, or not at all.** Chrome allows one
  instance per profile directory, so a probe launched at a profile `serve` is holding is handed
  off to the running browser and returns an empty document. With a session daemon (a 0700 unix
  socket, never a debugging port) the probe asks it instead. With none (a plain-Chrome login
  view), `status` says `UNKNOWN (served on :N …)` and leaves the last real verdict standing.
- **Every headless launch has a wall-clock cap** (DIVE-5375). `--virtual-time-budget` bounds page
  time, not a Chrome that wedges before or outside the page. The probe, the launch check, `shot` and
  `capture` run Chrome under `timeout -k 5 <budget + FIVEDIVE_BROWSER_CHROME_SLACK_S>` (default
  slack 30 s), as `read` already did. A capped probe reports and stamps `UNKNOWN — probe timed
  out` and removes the SingletonLock its dead Chrome left. A probe that finds the profile locked by
  a one-shot headless Chrome (`--headless` plus `--dump-dom`/`--screenshot`, no debugging channel)
  older than `FIVEDIVE_BROWSER_PROBE_STALE_S` (default 600) stops it first. A viewer's, a served
  or a session daemon's browser is never touched.
- **`UNKNOWN` is deliberately asymmetric, and both halves are load-bearing.** `status` stays
  QUIET on it and exits 0 — a network blip must not page a person, or the signal becomes noise.
  `run` **refuses** on it, because the action is the irreversible half and an unverified session
  is as likely to be a challenge page as a healthy one. `run` proceeds only on `authenticated`:
  a positive list, so a state the classifier has no name for cannot fall through to the driver.
- A **challenge is classified before a logged-out state**, because a challenge page usually still
  carries the login form's markup. Get that order wrong and you send someone to re-authenticate a
  session that is fine, which teaches them the signal is noise.
- A cold profile **pings a human**, naming the site, with a one-command fix. Only a person at a
  browser can clear it.
- Adapters **fail closed** on an unexpected logged-out state: never retry, never improvise a login,
  never fall through to a generic "click the blue button".
- A hand-written adapter under an installed plugin directory is not durable configuration:
  upgrading or reinstalling the plugin can replace that directory. Keep custom adapter source in
  version control and restore/publish it after an upgrade.

## `browser shot` — reading a page as yourself

`serve` and the viewer get a human's **login** into a profile. `shot` is the first thing that
**uses** one:

```
5dive browser shot <site> <url> [--out=<png>] [--dom=<file>] [--size=WxH|--full] [--wait=<ms>]
```

It renders that URL inside the profile and writes a PNG — what *you* would see, logged in — plus
the DOM on request. No adapter action, no step vocabulary, nothing written to the site: it is a
**read**, which is why it ships ahead of the executor. Two consumers it exists for:

- **A logged-in page of our own product.** A grader or a merger cannot open one, so "the PR carries
  a rendered screenshot and someone has LOOKED at it" costs a human tap every single time.
- **A read session on a site that shows a logged-out visitor nothing useful** — an x.com or
  reddit.com thread. The shot plus the DOM *is* the read.

**It refuses unless the session probes `authenticated`** — the same positive list `run` uses, for a
sharper reason. The failure here is not a crash: it is a PNG **of the sign-in page**, handed over as
the artifact. That is evidence-shaped, and the person reading it cannot tell it from the real thing.
So `session expired`, `CHALLENGE` and every flavour of `UNKNOWN` all write no file at all. With no
adapter the probe cannot tell logged-in from logged-out, so that is a refusal too — and shipping a
*guessed* `logged_out_when_dom_matches` to unblock a site would be worse than shipping none, since a
marker that never matches stamps every logged-out page `authenticated`. One adapter per site,
written by someone who looked at that site's logged-out page.

**The served browser is stopped for the render, and put back.** Chrome allows one instance per
profile directory, so a render launched at a profile `serve` is holding comes back empty. The other
way past that wall is CDP on a loopback debugging port — and that port is reachable by **every seat
on this box**, handing them full control of the logged-in browser with no file permission needed,
which would make the profile's 0700 mode decorative. `shot` opens **no socket at all**: it stops the
serve, renders headless, and restarts the serve, including when the render fails. The login is in
the profile directory, not in the process, so it survives. The one case it will not cycle is a
**live viewer** — that is a person at a keyboard, probably part-way through the login the viewer
exists for, and a screenshot does not get to take that away.

**The `--out` path is cleared before the render, and an empty result is a refusal.** A PNG that is
not of the page you asked for is the same lie as the sign-in page — a grader cannot tell yesterday's
dashboard from today's — and the ordinary way to produce one is to re-render to a path that already
holds an earlier image: if chrome then writes nothing, a check for "is there a file" says yes. So
the destination is emptied first, and a render that leaves it empty writes nothing and exits
non-zero. If the old file cannot be removed, `shot` refuses rather than render into it. (`--dom=`
needs no equivalent — the redirect truncates before chrome starts.)

**The URL must be a page of that site** (the profile's host, or a subdomain of it — `app.<product>`
behind the login is the point). A profile is a credential scoped by its own name; pointed at an
unrelated host it renders a logged-out page that reads as a bug in this command.

`--full` is a **tall viewport**, which is the most headless Chrome's screenshot can honestly
promise — it does not scroll-stitch a page.

### `browser snapshot` — one cycle, one page instant, everything a decision needs

```
5dive browser snapshot <site> <url> [--out=<dir>] [--interactive] [--json] [--no-shot] [--full] [--settle=<ms>] [--wait-for=<target>]
```

Before an agent acts on a page it reads the same three things: **what it can click** (`tree`),
**what the page says** (`read`), and **what it looks like** (`shot`). Each of those is a separate
command, and each command here is a browser cycle — probe the session, open a browser at the
profile, load the URL, do one thing, close. Three cycles and three loads of the same page, for one
decision. `snapshot` is those three reads as **one** cycle: one navigation, one page-side walk that
returns the refs *and* the document, and one screenshot of that same tab.

The count is the point, and it is the shape jev-ultrafast measured upstream (1092 protocol calls on
a task whose work is 101): the cost is not the work, it is asking for it in pieces.

**The second half is correctness, and it is the half a fast box does not fix.** Three cycles are
three different page instants. A ref `tree` printed can be gone from the DOM `read` captured four
seconds later; the PNG can show a consent overlay neither of them saw. Those files land in one
directory looking like one observation of one page, and nothing in them says otherwise. Here they
come from one tab at one instant, so the artifact directory is honest by construction.

The artifacts, 0600 in a 0700 directory chosen exactly as `read` chooses one:

| file | what it is |
| --- | --- |
| `tree.json` | the addressable nodes: `ref=<role>/<name>[#n]`, quotable straight into `run` |
| `page.md` | the extracted article, from the **same pinned Defuddle bundle** `read` uses |
| `page.html` | the document both of the above came from, hashed in `page.meta.json` |
| `page.meta.json` | URLs, metadata, links, images, word count, versions, SHA-256 — `capture` reads `snapshot` |
| `page.png` | the same tab at the same instant (`--no-shot` skips it; `--full` is a tall viewport) |

**On a served profile it runs inside the warm browser** (DIVE-4621's daemon) — no launch, no stop,
no restart, and a person at a viewer is not disturbed. **A page the served browser is already on is
read as it is, not reloaded** (DIVE-6778), so a snapshot after an act shows what the act left (a
typed value, an open menu) and costs no page load; `tree` does the same. **The first snapshot of
the public profile starts its served browser** on that page, as the first `act` does, so the calls
after it are warm. `read` and `links` also read in a tab of a served browser (DIVE-6778); only
`shot` still cycles a cold chrome of its own.

Every guard the other render verbs carry applies unchanged: the site boundary, the 0700 profile
audit, the live-viewer refusal, the positive authenticated-session probe, the per-site lease, and
the rule that an output directory is never the profile or beneath it. A capture that came back
empty writes **no** evidence at all.

### `snapshot --delta` and routines — the second time costs less (DIVE-5335)

```
5dive browser snapshot <url> --interactive --delta
5dive browser act <url> --steps=… --expect=… --record=<routine>
5dive browser replay <site> <routine> [--values='["…"]'] [--from=<act>] [--approved=<id>] [--json]
5dive browser routine ls [<site>] | show <site> <name> | forget <site> <name> [--from=<act>]
```

**`--delta`** answers a re-read with what changed since this seat's last snapshot of the site:
refs added and removed, page text lines that appeared or went away, and **no `page.png` at all**
when under 1% of its pixels moved (`FIVEDIVE_BROWSER_DELTA_PNG_THRESHOLD`). The comparison is
`lib/delta.cjs` — a PNG decoder on node's own zlib, no new packages. Every snapshot moves the
baseline (per seat, per site, beside the seat's read artifacts, never in a profile), so the first
full snapshot of a flow is the one the next `--delta` reads against. A baseline older than 30 min
(`FIVEDIVE_BROWSER_DELTA_TTL`) or a delta longer than the page (a navigation) prints the full
snapshot and says why. `--json` carries `delta` in place of the node list; the full capture is
still on disk either way.

**A routine is an act that already worked, kept** (Stagehand's action caching). `act
--record=<name>` keeps the steps of an act that **succeeded** — the refs that found each element,
the URL it started from, its `--expect` — and **never a value that was typed**: each
fill/type/select value becomes a numbered slot that `replay --values` fills. `replay` runs every
recorded act as an ordinary `act` (same lease, scope, login gate, owner's policy and approvals),
with no snapshot to read and no step for a model to choose, and reports its model calls. A ref the
site renamed gets the executors' one re-pick (reflex, or a unique name match — never on a pay,
post, send or delete step), and a rescued step is **written back** so the next replay finds it at
once. A miss nothing can re-pick stops the replay on that act (exit 1) and names
`routine forget --from=<k>` to re-record from there. An act with no URL joins the previous
recorded act, because it continued on that page. Routines live under the seat's own 0700
directory (`<profile-root>/<seat>/.routines/<site>/`), keyed by host on the public profile.

Measured on en.wikipedia.org with real Chrome in CI (`tests/browser_routine_bench.sh`, the
`routine-bench` job): the run-1-vs-run-3 table is in that job's summary and on the PR.

### `mint` — a site task, kept as a tool every agent here can call (DIVE-9033)

```
5dive browser mint <url-with-{{input}}> <tool> --task="<plain words>" --inputs='{…}' --outputs='{…}' --example='{…}'
                   [--steps='[…]' | --from-routine=<routine>] [--write] [--private] [--no-trial] [--json]
5dive browser mint <site> <tool> --url=<url-with-{{input}}> …        # a site the box is signed in to
5dive browser replay <site> <tool> --input='{"name":"value"}' [--approved=<id>] [--json]
5dive browser tools [ls] [<site>] [--json] | show <site> <tool> [--json] | forget <site> <tool>
```

A routine replays fixed steps with positional values. A **tool** is the same acts with **named,
typed inputs** and **typed outputs**: a `{{name}}` placeholder in the URL (percent-encoded) or in
a step's value (as typed) is an input, and each output is one read-only page script (the `eval`
step: Chrome's side-effect check, cookies off) run at the end of the last act. The idea is
Pomerado's (github.com/Pomerado/pomerado, MIT): do the example once, generalize it into an
operation with an input and an output schema, serve it as a tool, run it with no model. No code
of theirs is copied. Their minter is an OpenAI model that writes a code module; here the agent
that already explored the site (the box's own Claude) names what varies, and what is saved is
data, never a program.

- **The example is the test.** `mint` runs the tool once with `--example` and saves it only if
  every output came back and matched its type (a required string must not be empty). The
  example's values are never saved. `--no-trial` is for a `--write` tool only.
- **Every run is an `act`**, as replay's are: lease, scope, login gate, the owner's policy and
  approvals. The host of a URL is never a placeholder, and a run whose filled URL changed host is
  refused, so no input points a tool at another site. A re-picked ref is written back (the
  self-heal), only into a tool file the running seat owns.
- **Read or write.** A read tool (the default) takes no `--approved`; if it reaches a pay, post,
  send or delete step it stops (exit 73) and says it was minted wrong. A `--write` tool stops
  for the owner like any act, and one that fails after it began acting reports
  `possible_commit: true`.
- **Where.** The box's shelf, `/var/lib/5dive-browser-tools` (root, 1777 and sticky, made by
  `setup`): any seat adds a tool, only its owner replaces or forgets it, and a file anyone else
  can write is not run. `--private`, or a box with no shelf yet, keeps it under the seat's own
  0700 directory beside its routines; a seat's own tool wins a name. `tools` lists both, with
  who minted each and the line that calls it.
- **Not yet:** a second model reviewing each step while it is minted (Pomerado's Guardian), and
  serving tools over MCP. A tool does not type a saved login: connect the site, then mint the
  steps after the sign-in.

The live arm (the `mint` step of the `routine-bench` job) mints one read tool on en.wikipedia.org
in real Chrome and replays it with two other inputs, 0 model calls.

### `browser read` — Markdown and provenance from the authenticated page

```
5dive browser read <site> <url> [--full] [--out=<dir>] [--json] [--wait=<ms>] [--wait-for=<target>]
5dive browser read [<site>] <url> <url>… [--full]          # up to 5 pages, one call (DIVE-6732)
5dive browser links <site> <url> [--out=<dir>] [--wait=<ms>] [--wait-for=<target>]
```

`read` reuses `shot`'s site boundary, private profile audit, live-viewer refusal and positive
authenticated-session probe. It then makes one Chrome `--dump-dom` capture and writes a private
evidence triple: `page.html` is the exact captured bytes, `page.md` is the extracted article with
YAML frontmatter, and `page.meta.json` carries the URLs, article metadata, links, images,
schema.org data, word count, capture/browser/extractor versions, and the SHA-256 of `page.html`.
With no `--out`, the directory is created mode 0700 beneath the seat's private artifact root;
each artifact is 0600. An explicit directory must meet that same ownership and mode contract, and
can never be the live profile or a directory beneath it. A logged-out refusal creates nothing.

**What it prints is the page's head, not the page (DIVE-6732).** The front matter and the
facts (label/value tables) are printed whole, then the page text up to 6000 characters
(`FIVEDIVE_BROWSER_READ_PRINT_MAX`), cut at a line, with one line naming the complete `page.md`.
A Wikipedia article is 40-110 KB of Markdown, and every later model call of a job reads whatever
a read printed again. `--full` prints all of it; `page.md` on disk always has all of it.

**Several urls, one call, loaded side by side.** `read <url> <url> <url>` takes the browser's
lease once, has the executor open every page in its own tab of one browser at the same time, and
derives the pages in parallel (the extractor is seconds of CPU on a big article). Pages print in
the order asked, each under a `==> <url> <==` line, each with its own artifacts directory named on
stderr; together they share the print budget. Every url must open in the same profile as the
first: one with a login of its own beside public ones is refused, not read logged out. A page that
does not load is named under its url, the others are still read, and the call exits non-zero. A
served browser gets them in one request too, a tab each, all loading at once (a session started
by a release before 1.52.1 renders them one after another). One url on a served browser is read
the same way, in a tab of its own (DIVE-6778): before 1.53.0 it stopped the served browser, read
cold and started it again, losing the page the agent was acting on. `--out`, `--json` and
`--wait-for` take one url.

`--json` prints the metadata plus Markdown as one object. `links` is the same one-capture read and
the same evidence triple, but prints only the extracted article's absolute link objects. It is not
a second crawler path.

The phrase **DOM capture** has a precise limit here: Chrome's `--dump-dom` is a post-script serialized DOM.
It is not the server's original response bytes, not a network archive, and not a
SingleFile snapshot with its subresources embedded. That stronger preservation belongs to a later
*archive* verb; describing this artifact as one would overstate what can be reconstructed. (The
`snapshot` verb below is a different thing again and makes no archival claim: it is one atomic READ
of a live page, and its `page.html` is the same kind of post-script DOM this paragraph is about.)

Extraction is a reviewed, vendored bundle pinned to Defuddle 0.19.3 and linkedom 0.18.13. Nothing
is resolved from npm at install or run time. Linkedom supplies Defuddle's documented Node DOM shape
for the already-rendered document; a full browser emulation such as jsdom adds no fidelity after
Chrome has done the scripting. Like `shot`, this path opens no CDP/debug socket.

**An app's main list is kept (DIVE-9058).** Defuddle drops every form and selectable list
(`role=listbox`/`option`) as clutter, which on a webmail page is the whole inbox. A form, list or
grid holding a real share of the page's text (500 characters, or 30% of it) is unwrapped before
Defuddle runs, so it stays; small forms and dropdowns are still dropped. If `page.md` still comes
back under 50 words while the page shows over 300, the visible text is added under
`## Visible text`, inside the same untrusted-page fence, and `thin_extract: true` is written to
`page.md` and `page.meta.json`.

**The boundary on whose account this is.** A profile here is a *throwaway or role* account, never a
person's personal login — with exactly one exception, stated so it is not quietly widened: the
owner's own box, running the owner's own login, to their own product. That is a person granting a
machine they own a session to a service they own. It is not a template for anyone else's account,
and it is not a reason to log a 5dive box into a third party's personal profile.

### The settle — a floor on when anyone looks, not a fix for a late element

```
5dive browser tree     <site> <url> [--settle=<ms>]
5dive browser snapshot <site> <url> [--settle=<ms>]
5dive browser run      <site> <action> [--page-settle=<ms>] [--key=value ...]
```

`tree`, `snapshot` and `run` all wait after `domcontentloaded` before anything looks at the page,
because a live application is still assembling itself there. The default is **1200 ms**
(`FIVEDIVE_BROWSER_TREE_SETTLE_MS`, and `FIVEDIVE_BROWSER_RUN_SETTLE_MS` for `run`, which falls back
to it). It is deliberately **never** `waitUntil: 'networkidle'`: a web app that long-polls never
idles, and waiting for one is what made a `read` hang for 150 seconds on a real box.

The number is worth setting, and here is a measurement rather than an opinion. On a GitHub issue
page, 2026-09-20: the default `tree` returned **54 nodes and no textbox**; `--settle=6000` returned
**76**, including `textbox/Add a comment` and `button/Comment`. An adapter quoting the refs from the
second tree is quoting refs the first one could not see.

**On `run` the flag is `--page-settle`, and the dash is the reason.** Every other `--key=value` on a
`run` command line is an *adapter argument*, so `--settle` there would be indistinguishable from an
adapter with a `{settle}` placeholder — the same collision `--lease-wait` exists to avoid. A
placeholder name is `[a-zA-Z0-9_]+`, so a flag carrying a dash can never be mistaken for one.

**A settle is a floor, not a fix.** It says how long the page is given before anyone looks; it does
not make a slow element arrive. An element that is genuinely late is `wait_for`'s job — and a
`wait_for` on a `ref=` now waits for the whole step timeout, polling the page, exactly as a
`wait_for` on a CSS selector always did. Raising the settle to cover a late element buys the delay
on **every** run of that adapter; a `wait_for` costs only as long as the page actually takes.

**A ref that matches nothing is retried once, on the element reflex picks at confidence 0.9 or
more.** Both executors do it, for a `click`, `fill`, `type`, `select`, `press`, `wait_for` or
`upload` step: `5dive reflex pick-ref` gets the page's interactive refs, the op, and what the step
is for — the step's optional `"intent"` field, or else the ref's role and name (`button named
Decline`) — and the step is retried on the ref it picks, reported as `step 2: ref=button/Decline
matched nothing; reflex picked ref=button/Decline all (conf 0.99); retried: ok`. A value goes to
pick-ref as `{value}`, never the text itself. Reflex answering `none`, or under 0.9, is an answer:
no retry, and the failure names it. On a box without reflex, or when reflex errors, the retry goes
to the one element of the same role whose name equals the ref's ignoring case, contains it, or is
contained in it; with two such elements, or none, the step fails exactly as before. A step that
pays, posts, sends or deletes (the ref's own name, the picked element's label, or pick-ref's
`review_required`) is never retargeted, because the owner's yes covers the step as written: it
fails and names the suggestion. Reflex is reached as `propose` reaches it: `sudo -n 5dive reflex
pick-ref` when the seat holds that grant, the plain CLI otherwise, where the root-only key is not
readable and the name match decides.

### Ready, not settled: `--wait-for`, loading screens, `read`'s cap, `--expect`'s window (DIVE-4983)

```
5dive browser snapshot <url> --interactive --wait-for='[role=main]'
5dive browser read     <site> <url> --wait-for='text=Inbox'
5dive browser act      <url> --steps=<json> --expect='Message sent' [--expect-wait=<ms>] [--wait-for=<target>]
```

A settle is a guess at how long a page takes, and on a web app it is the wrong guess. Measured on a
Gmail inbox, 2026-09-25: `snapshot --interactive` returned the loading splash (4 nodes: help links
and "Try reloading the page") with exit 0; `read` was still running when `timeout 200` killed it;
and `act --expect='Message sent'` printed NOT VERIFIED on a mail that was in the Sent folder,
because its one re-read came before the toast.

- **`--wait-for=<target>` on `snapshot`, `read` and `act`.** The capture is taken once the page
  shows the target, bounded by the step timeout (`FIVEDIVE_BROWSER_STEP_TIMEOUT`, 30 s); the settle
  runs after it. A target is a CSS selector, `ref=<role>/<name>` as `snapshot` prints it, or
  `text=<words>`; a bare word that matches no element (`Compose`) is also looked for as visible
  text. On `act` it is the re-read after the last step that waits. `read --wait-for` renders
  through the executor or the warm session, since a `--dump-dom` cannot wait for an element
  (`capture` in `page.meta.json` says which). A target that never appears is **exit 76**, and what
  was captured still ships, marked `partial: true`.
- **A known loading screen is named, never exit 0.** One table in `bin/browser`,
  `LOADING_SCREENS`, one line per screen: a name, the host, a sentence in the document, and a
  ceiling on interactive nodes. Gmail's splash is the first row. A match prints `LOADING SCREEN`,
  writes `loading_screen` and `partial: true` into `page.meta.json` and `page.md`, keeps the
  evidence (the PNG is how a person sees what the agent got) and exits **76**. The node ceiling is
  what separates the splash from the loaded app, which keeps the same sentence in a hidden element.
- **`read` never waits past a wall clock.** `--wait` is Chrome's *virtual* time, which does not
  advance while a request is pending, so on a page that long-polls it never runs out. Chrome is
  now told to stop loading at `FIVEDIVE_BROWSER_READ_CAP_MS` (default 30000) real milliseconds and
  dump what it has, and that capture is `partial: true`. A Chrome that does not stop is killed a
  few seconds later and `read` exits 76 with nothing written, rather than hanging. A served
  browser reads in a tab of its own: a page whose DOMContentLoaded has not come at the step
  timeout (30 s) is read as it stands, `partial: true`, exit 76, never 69 with nothing
  (DIVE-10483). A page still blank after the settle (no text, nothing to act on) is looked at
  again every `FIVEDIVE_BROWSER_READ_EMPTY_POLL_STEP_MS` (500) for up to
  `FIVEDIVE_BROWSER_READ_EMPTY_POLL_MS` (10000) before it counts as empty, so an app a browser
  that just started is still drawing is waited for. Blank means blank to a person: what CSS
  hides (a cookie banner waiting for its script, a modal template) does not count, and the
  served browser asks the live page what it shows (DIVE-10704). A read that fails leaves no
  empty artifacts directory behind.
- **`--expect` is re-read for a window.** After the last step, `act` reads the page again until
  `--expect` matches or `--expect-wait` ms pass (default 5000, `FIVEDIVE_BROWSER_EXPECT_WAIT_MS`),
  against the text a person sees, toasts and `aria-live` regions included, plus the title and the
  url — **never the raw document** (DIVE-6651): Search Console keeps a hidden "Indexing requested"
  span on the page, and grading `page.html` read `verified` while the screen said "Something went
  wrong". The
  read that matched is the one that ships, so `page.png` shows the toast. `--expect-wait=0` is the
  old single read. The verdict is still `grep -iE` in `bin/browser`; the executor's poll is only an
  early exit, so a pattern JavaScript reads differently costs the window, never a wrong answer.
- **`act` leaves what `snapshot` leaves:** `tree.json` (`--interactive` narrows it), beside
  `page.html`, `page.png` and `after.json`, all from the page the steps left. On a served browser it
  prints **what the steps changed** (DIVE-6795, `lib/look.cjs`): the served browser remembers each
  tab as the agent last saw it (a snapshot or an act) and answers with the interactive refs that
  appeared and went away and the lines of text that are new, capped (60 refs, 8 of a list's options,
  1.5 KB of text). `after.json` carries it as `look`, `--json` as `changed`. The extracted
  `page.md` and `page.meta.json` are derived only for `--full` (or a cold run): Defuddle cost each
  act 0.9-4 s for text the agent mostly did not read. Otherwise `page.md` is the page's plain text,
  the same text `--expect` is graded on.
- What the form fields hold is read too (`lib/aria.cjs` `_valuesIn`, `after.json` `values`) and
  never graded: a failed save still shows the title that was typed. An `--expect` only a field
  matches says so instead of pointing at the picture. `snapshot --interactive` prints up to 300 refs
  (`FIVEDIVE_BROWSER_INLINE_SNAP_REFS_MAX`), and `snapshot <site>` with no URL reads the page the
  last act or snapshot on it left.

**76 is not 75.** 75 means the session is cold and a person has to log in again. 76 means the
session is fine and the page was not ready: wait for it. Do not re-authenticate, and do not re-run
an `act`'s steps. A `--wait-for` that times out says `did not appear within <ms>` (76). A browser
served before this release runs the old daemon, which ignores `--wait-for`; that is reported as
*not honoured* (76), never as met, and `serve <site> --stop` and `serve <site>` again picks up the
new one. A cold `read` (nothing served) whose capture comes back with no verdict on `--wait-for`
says it *was not answered* (76) and names the capture; it blames no daemon, because there is none
to restart.

## Adapters are data, and the vocabulary is fixed

An adapter is a JSON file named `<site>.json`, and it is looked for in two places, most-local
first:

1. **`/var/lib/5dive/browser-profiles/<seat>/.adapters/`** — the seat's own, next to the profiles
   it describes. **Write yours here.** It is already root-created and 0700-audited, and nothing in
   a package upgrade touches it.
2. **the plugin's own `adapters/`** — what 5dive ships, a read-only fallback. A seat file of the
   same name wins, which is how you correct a shipped adapter and have the correction stick.

`FIVEDIVE_BROWSER_ADAPTER_DIR` overrides both and is then the only directory searched.

**Shipped adapters, and what was measured for each.** A `logged_out_when_dom_matches` is read off
the site's RENDERED logged-out page with the plugin's own probe command — never off a plain fetch,
which for every site below returns a shell without the form. Each file's `_comment` says where and
when.

| site | probe url | marker | measured |
|---|---|---|---|
| `reddit.com` | `/login/` | `name="username"` | logged-out form in a real browser |
| `x.com` | `/i/flow/login` | `name="username_or_email"` | logged-out form, three renders (8s, 25s, Playwright 15s); the logged-in half is unmeasured because no x.com profile exists — that gap fails SAFE (a false "expired" asks a person; never a false "authenticated") |
| `github.com` | `/settings/profile` | `action="/session"` | BOTH halves: 3 matches on the sign-in page logged out, 0 on "Your profile" logged in |
| `google.com` | `accounts.google.com/signin/v2/identifier` | `<title>Sign in - Google Accounts</title>` | BOTH halves: the sign-in page's title, exactly, 1 match logged out (an 857 KB render, throwaway profile); 0 logged in, where `status` read authenticated. It probes the sign-in page because a logged-out `myaccount.google.com` renders a marketing page with 0 matches, and it matches the title, not the words "Sign in". The `send` action's steps and its Sent-folder verify were measured on a live Gmail on 2026-09-25 (see the file's `_comment`) |
| `booking.com` | `/` | out: `data-testid="auth-link-in-view"` or a header sign-in button, **in:** the drawn header (`header-xpb`) or `Genius level` | Travellers only; it names a second login, `admin.booking.com`. Signed out, 2026-12-22, at 1280 and 390 px: the header button is there at 9 s and `auth-link-in-view` is not (it is added later), and Booking's robot check has neither, so both read as signed in before this. Signed in, 2026-09-26: 0 logged-out matches (header "Your account", Genius level), where `status` read authenticated. The first draft's marker was the Sign in link's href, `account.booking.com/auth/oauth2?client_id=`, as counted; the marker is a regex, `2?` is an optional 2, and it matched 0 logged-out renders. It ships two actions, `search` and `hotels` (`--city --checkin --checkout --adults --rooms --max_eur`, dates YYYY-MM-DD, cheapest first): a cold `run` of a results URL is redirected to an undated city page and retried once in the served browser (DIVE-4991), so `serve booking.com` first saves that round trip — and expect NOT VERIFIED, because the verify is a public fetch and Booking answers that with a different page |
| `admin.booking.com` | `/` | out: `Sign in to manage your property` or `name="loginname"`, **in:** the address it lands on, `admin.booking.com/hotel/hoteladmin/(extranet_ng\|groups)/` | Hotel and property owners. Signed out, 2026-12-22, at 1280 and 390 px: goes straight to that sign-in page. The signed-in half is NOT measured (no property login here), so any other landing reads `UNKNOWN`, never a login |
| `web.telegram.org` | `/a/` (`single_tab: true`) | out: `(page-signQR\|auth-qr-form\|auth-phone-number-form\|…)`, **in:** `class="([^"]* )?(chatlist\|chat-list)[ "]` | BOTH halves on Web A (`/a/`, DIVE-10850) and the positive marker on Web K (`/k/`): `chat-list` (Web A) or `chatlist` (Web K) as a whole class name, 1+ matches on a signed-in render (`class="chat-list custom-scroll"` / `class="chatlist virtual-chatlist"`), 0 on the shell, on signed-out renders (`chatlist-container`, `auth-qr-form`, `auth-phone-number-form`), and on `AppInactive`. Web A replaced `/k/` as the default login and probe URL because `/k/` stalled on fresh profiles (frozen QR, empty phone-form country) while `/a/` rotated its QR normally and shares origin `localStorage` session slots (`account1`, `user_auth`) with existing K logins. Neither marker matching still fails SAFE as `UNKNOWN`, never a login. `single_tab: true` keeps probes and verbs on the one `web.telegram.org` tab so a second tab never triggers Telegram Web's single-tab conflict (DIVE-10842) |
| `shopify.com` | `admin.shopify.com/` | out: `cZone: ?'accounts\.shopify\.com'\|/session-service/login`, **in:** `/store/<handle>/(orders\|products\|customers)` | BOTH halves on the Dropshipping trial box: two throwaway profiles land on accounts.shopify.com's Cloudflare check, which the out-marker matches in both; the drawn signed-in admin has 5 in-matches and 0 out-matches, and `status` read authenticated where the generic check had read the public site's "Log in" link as expired. The real login form past Cloudflare was never observed; it reads `UNKNOWN`, not a login, because of the positive marker |

The `web.telegram.org` positive marker ships verbatim as `class="([^"]* )?(chatlist|chat-list)[ "]` (escaped only inside the Markdown table cell above) so both Web A (`chat-list`, the default login and probe path `/a/`) and Web K (`chatlist`) classify as signed in while signed-out shells never do.

One Telegram profile can hold several accounts, and `?account=N` in the address picks one (`slot_param` in the adapter). An empty slot shows a sign-in page in a profile that is signed in, so on a `single_tab` site a sign-in page read anywhere but on the probe's own address is judged again there before it counts, unless a person is using the window.

An adapter whose site has two separate logins names them in `logins` (`main` is its own, each other key is
the site to ask for). `connect-request booking.com` then sends nothing and lists both; the agent asks again
with `admin.booking.com`, or with `--main-login` for the traveller account.

Every shipped adapter but two has `"actions": {}`: they classify a session, and the actions a
site's owner wants are theirs to write in their seat's `.adapters/`. booking.com's `search` and
`hotels` are in its row above. The other is google.com's `send` (DIVE-4984):

```bash
5dive browser run google.com send --to=<addr> --subject='<subject>' --body='<text>'
# -> by default (standard, send=allow): ALLOWED (default standard): send …, then verified at …#sent
# -> under careful: exit 73 and an approval id; the owner: sudo 5dive browser approve <id>, then
5dive browser run google.com send --to=<addr> --subject='<subject>' --body='<text>' --approved-id=<id>
# -> verified: send is live at https://mail.google.com/mail/u/0/#sent (re-read in this profile)
```

It opens full-screen compose with To and Subject in the URL (Gmail drops a `body=` parameter, so
the body is typed), under `careful` stops in front of Send until the owner's yes (`guard: true`), waits for
Gmail's "Message sent" before letting the browser go, and is verified by the Sent folder, read in
the same profile, on its newest row — never by the toast.

**Why two and not one.** It was one — the package's `adapters/` — and that directory is replaced
wholesale by `5dive plugin upgrade browser@5dive-browser`. Measured 2026-09-14: a hand-written
`adapters/reddit.com.json` was there before the upgrade and gone after it, and `status reddit.com`
went `authenticated` → `UNKNOWN (no adapter)` with nothing else changed. An adapter is your own
data about your own site; an upgrade that eats it silently un-classifies a live session.

**Drafting a login check for a new site: `capture`, then reflex (DIVE-4929).** Measuring a
marker used to mean running headless chrome by hand, once per half. Now it is one command from the
login's owner:

```
5dive browser capture linkedin.com --url=https://www.linkedin.com/feed/
sudo 5dive reflex login-marker linkedin.com --url=… --logged-out=…/signed-out.html \
     --logged-out=…/signed-out-2.html --logged-in=…/signed-in.html
```

- **What `capture` saves.** It saves the probe page three times, as 0600 files in a 0700 directory
  under the owner's home: twice signed OUT (two throwaway profiles, the probe's own command) and
  once signed IN (this login, or the served session). It classifies nothing and writes no
  adapter.
- **Why two signed-out renders.** A sign-in page carries tokens that change on every render, such
  as GitHub's `required_field_<hex>` honeypot fields. Only a token that both renders share can be
  a marker.
- **Who may run it.** A brokered seat is refused. The signed-in page is the account's own, and a
  capture exists for exactly the sites no probe verdict has cleared for reading.
- **What the second command does.** It is the 5dive CLI's shadow proposer. The code lists
  candidate markers and keeps only those that match every signed-out render and never the signed-in
  one. The reflex model picks one. Nothing is written: a person copies a proposal into
  `.adapters/` after reading it. With `--compare=<this site's adapter>` it scores the pick against a
  hand-written marker.

**The browser does both, and the owner approves (DIVE-4997).** You no longer run the two commands
above by hand:

```
5dive browser propose linkedin.com          # capture + reflex, stored PENDING
sudo 5dive browser adapters pending         # the pick, and every candidate with its counts
sudo 5dive browser adapters approve linkedin.com [--marker=m3]
sudo 5dive browser adapters reject linkedin.com
5dive browser adapters drift                # does every adapter here still classify?
```

- **It starts on its own.** When the probe meets a login with no adapter and reflex is configured
  (`5dive reflex status --json` → `configured:true`), it starts a `propose` in the background (the
  six-hourly `probe-all` timer runs it inline instead), at most once every 6 hours per site. It never re-proposes a site the owner rejected.
- **Nothing is used until the owner approves.** The proposal lives in the seat's
  `.adapters-pending/`, which nothing reads adapters from.
- **What approve checks.** It refuses a proposal with no signed-in render, and one with a challenge
  page on either half. It re-counts the chosen marker on the stored renders: a signed-out marker must
  match both signed-out renders and never the signed-in one, and a signed-in marker the reverse.
- **What approve writes.** The seat's `.adapters/<site>.json`, never over an existing file and never
  into the package's `adapters/`. The `_comment` says reflex proposed it and who approved it, when,
  and with what counts. The renders are then deleted.
- **Who.** `propose` is run by the login's owner. `approve` and `reject` are run by the box owner:
  root, never an agent seat's sudo.
- **Drift.** `drift` re-takes the same measurement for every adapter on the seat, and `probe-all`
  runs it once a day. It is how a marker that decayed gets seen: the shipped Telegram one matched
  the signed-out shell for days before anyone looked.

Its steps come from a closed vocabulary —
`goto fill type click wait_for select upload press` — and a step outside it is a **load-time refusal**.
There is no `eval`, no `script` and no free-text instruction step, because any of those would make
the adapter a program the executor merely hosts. The LLM decides *what* to distribute, where, and
whether it is worth doing; the **adapter** decides where to click, what to fill, how to publish.
Freeform browser reasoning on a publish action is how a half-written draft reaches a real account.

## Verification is out-of-band or it is not verification

Every action must declare `verify.url` and `verify.expect`, and `run` checks that **before it
executes a single step**. After the driver finishes, `run` re-reads the artifact **from a different
path** — the permalink, fetched outside the browser session — and its exit status is that read, not
the driver's. A DOM assertion on the page you just acted on catches neither failure that matters:

- posted the wrong thing (draft, truncated, wrong account) and reported success;
- published fine but reported failure — so the retry double-posts.

**Where the artifact is not public, the re-read is in the session (DIVE-4984).** The default
re-read is a plain fetch with no cookies, which is right for a permalink anybody can open and
wrong for a Sent folder: fetched from outside the login it is the sign-in page, so every Gmail
send read NOT VERIFIED. An action's verify can say so:

| field | what it does |
|---|---|
| `verify.in_session: true` | re-read `verify.url` through the executor that acted — the warm session when one holds the profile, the one-shot driver otherwise — in the same profile, still under the lease. Still a fresh load of a different URL, never the page the steps left. The window is `--expect`'s: `FIVEDIVE_BROWSER_EXPECT_WAIT_MS` (5000) |
| `verify.wait_for` | wait for this before reading (the `--wait-for` grammar: CSS, `ref=`, `text=`) |
| `verify.scope` | grade only the FIRST element that matches (the newest row of a list), so an older artifact with the same name further down cannot pass for the new one; nothing matching is NOT VERIFIED |

`wait_for` and `scope` need a page, so either one without `in_session` is refused when the
adapter loads. Arguments go in as what they are: into any `url` (a step's or the verify's)
URL-encoded, so a subject with `&`, `#` or a space stays one parameter, and into `verify.expect`
regex-escaped, so "Q3 (draft)" matches itself. A `fill` value is typed exactly as given.

**`fill` or `type`.** Use `type` for search boxes and autocompletes that react to keystrokes, and
`fill` for plain inputs. `fill` is `page.fill`: the value lands in one input event, with no
keydown, keypress or keyup, so a suggestion list that opens on keystrokes never opens — a hotel
search filled with "Lisbon" searched an empty city. `type` clears the field as `fill` does, then
types the value key by key (`locator.pressSequentially`), `delay_ms` apart: optional, whole
milliseconds, default 50, at most 1000; anything else is refused before the browser opens. Its
value takes the same `{key}` arguments as `fill`, and like `fill` it is not one of the owner's
four. A value with a line break is refused, arguments included: typed, a line break is the Enter
key, which sends the form without the owner's policy reading it — press Enter as its own step.
The step's bound grows with the text, so a long value is never cut off half-typed.

```json
{"op":"type","selector":"ref=textbox/Where to?","value":"{city}","delay_ms":80}
```

## The executor

`5dive browser run <site> <action> [--key=value ...]` ships with one, `bin/driver-playwright`, and
uses it unless `FIVEDIVE_BROWSER_DRIVER` names another (the Browser Hand shape — extension + local
relay — is still a valid backend). One executor, not six: each candidate runtime carries its own
site adapters on someone else's maintenance schedule, so six dependencies is six adapter surfaces
that rot.

**It drives YOUR profile, over a pipe.** The driver opens a persistent context at the seat's own
0700 profile directory — the one a person logged into by hand — and speaks CDP over
`--remote-debugging-pipe`, the child process's own file descriptors. **No listening socket exists.**
A loopback `--remote-debugging-port` would be reachable by every seat on the box, and CDP is full
control of the browser holding the session: a seat that could never open the profile directory
would get the session anyway, with no file permission needed, and the directory's 0700 mode would
be decorative. A `--remote-debugging-*` argument arriving by configuration is a refusal, not a
launch. This is the same claim `shot` makes, for the same reason.

**It is not a fallback to a throwaway browser.** The earlier refusal here said Playwright was the
wrong tool for running an adapter; that was about a Playwright that launches its own fresh browser,
which would throw the hand-logged-in profile away and make the whole design pointless. The driver
has no launch path that is not this profile directory.

**A served browser is cycled around the run** — stopped, driven, started again — because Chrome
allows one instance per profile directory and a second one hands its work to the running instance
and exits with an empty document. The login lives in the directory, not in the process. A **live
viewer** is the exception: that is a person at a keyboard part-way through the login the viewer
exists for, so it is a refusal rather than a cycle.

**A redirected landing is said, and a cold run is retried once in the served browser (DIVE-4991).**
Some sites answer the headless cold browser with a different page: a cold `act` of a Booking search
URL, even one copied from a real browser, landed on the undated city page, and all anyone saw was
the next step failing. After every `goto` (the `act` URL included) both executors compare the URL
asked for with the one the page is on. It is a redirect when the path changed, or when more than
half of the requested query keys are gone; a fragment that moved, a trailing slash, or the same path
with params only added is the page that was asked for. A redirect prints, every time:

```
redirected: <asked> → <landed> (<why>); retrying once in the served browser
```

The retry clause appears only on the cold executor, and only while nothing but a `goto` has run: the
cold run stops there and `act` or `run` takes the whole step list, once, through the served browser —
serving the site if nothing was, and stopping it afterwards only if this run started it. Its result is
the verdict. After a click, a fill or any other step, the line is printed on its own and nothing is
replayed. A box with no session daemon or no Xvfb (or `FIVEDIVE_BROWSER_NO_DAEMON=1`) gets the line
and the old behaviour; if the served browser will not start, the run stops at the redirect and says
why. The served run is never retried again.

Where reflex is configured, it is also asked whether the landing answered the request (requested
and landed URL, the title, at most 300 characters of visible text; page text leaves the box only
under that opt-in). `generic_page` or `bot_block` is a redirect; `login_wall` fails the run with
`log in first: 5dive browser auth <site>`; `answered` at 0.9 or more overrides a base redirect. If
reflex errors or is not configured, the URLs alone decide. It is reached as `5dive reflex landing
<site> --state=<file> --json`, bounded by `FIVEDIVE_BROWSER_REFLEX_TIMEOUT_MS` (default 60000).
The 5dive CLI has no `reflex landing` verb yet; until it ships, that call errors and the URLs decide.

**Exit 70 means nothing ran.** `run`'s verdict is an out-of-band re-read of the artifact, which is
the right grade for an action that executed and the wrong one for an action that never started —
for an adapter whose verify URL is an existing page, an executor that is not installed on this box
would otherwise report SUCCESS for a publish nobody performed. Every refusal the driver raises
before its first step exits 70 and `run` then refuses instead of re-reading. After the first step a
failure is exit 1 and the re-read governs, because "published fine but reported failure" is real
and a blind retry on it double-posts.

**"Before the first step" is not "before the launch."** The browser opening is not a step. A
browser that opens and then cannot hand over a page has run nothing, so that is exit 70 too — the
driver counts steps rather than trusting a place in the file, and a step counts from the moment its
`await` is entered, not from when it returns: a `goto` that throws may already have navigated and a
`click` may already have posted, and calling *that* "nothing ran" would suppress the re-read on an
action that half happened.

**Playwright is pinned.** The plugin's `package.json` (`browser/package.json` in this repo) names an exact `playwright-core` version,
no caret: the driver speaks CDP to a Chrome holding a human's live session, and a silent minor bump
changes the launch arguments under a credential. Without it, `run` refuses and says so.

On a self-hosted box `sudo 5dive browser setup` installs it (DIVE-6089, DIVE-6112), installing
Node.js 22 first when node is missing or older than 20; a hire never does. On a managed 5dive box
nobody types that command. The nightly browser-stack converger
(`/usr/local/bin/5dive-browser-stack-install`, shipped by 5dive-api) reads the pin out of this
`package.json`, installs it as root into the enabled package directory with `--ignore-scripts`, and
does so again after every `plugin upgrade` replaces that directory — until then its status file reads
`executor=absent` and its health row says `run` will refuse. A box the converger has not reached yet
is exactly a box where `run` refuses honestly (exit 70, nothing re-read), never one where it runs a
throwaway browser (DIVE-4538).

**And it is pinned by LOCATION as well as by version.** A bare `require('playwright-core')` searches
`node_modules` in every ancestor directory of the driver, so unpacking the plugin somewhere that
happens to sit under one hands this process — the one that opens a directory full of live sessions —
a library nobody chose. The driver looks in exactly two places, in order: the directories `NODE_PATH`
names, if any, then the plugin directory's own `node_modules`. There is no ancestor walk, so "not installed"
is a fact about those two places rather than about where the plugin was unpacked.

## Ad filtering, and the one site where you turn it off

Agent Chrome profiles on a managed box carry exactly ONE extension — uBlock Origin
Lite, pinned to a version we pack and host ourselves — and the same Chrome managed
policy that installs it blocks every other extension from being added, including by
a human sitting at the one-time viewer. Cookie walls, ad iframes and consent
overlays are what an agent clicks by accident, and what makes a `shot`/`read` DOM
several times larger than the article it was asked to read.

Some sites break under filtering. That is what this is for:

```
5dive browser adblock status              # is it on, and which sites is it off for
sudo 5dive browser adblock off example.com   # this site breaks — stop filtering it
sudo 5dive browser adblock on  example.com   # filter it again
```

Three things worth knowing before you use it:

- **It is root, and not by preference.** Chrome policy on Linux is machine-level
  only — `/etc/opt/chrome/policies/managed` — and there is no per-user policy path,
  so the file belongs to root the way the profile store's parent does.
- **It is total for that host.** The mechanism is
  `ExtensionSettings.<id>.runtime_blocked_hosts`, measured on Chrome 153: it stops
  the network-level filtering AND the extension's content script on that host.
  There is no "filter a bit less" setting.
- **`shot` and `read` pick it up on their next render; a browser already running
  under `serve` may not.** Only fresh launches were measured. If you need it to
  take effect inside a live session, `serve <site> --stop` first.

The off list lives at `/var/lib/5dive/browser/ubol/adblock-off` and IS the source of
truth: the nightly root converge re-renders the policy file from it, so a host you
remove from that list comes back filtered.

## Input mode: plain Chrome, driven through the screen (DIVE-5287)

Some sites refuse to render for a browser under automation control. tiktok.com is the measured
case (chill-gorge, 2026-09-30). Through the session daemon's Playwright launch
(`--remote-debugging-pipe`), `/foryou` stayed a blank loading page with no challenge and no
sign-in form. Plain Chrome on the same profile, box and IP rendered it. So the blocker is the
channel, not the IP, and a proxy does not fix it.

An adapter opts a site in with `"drive": "input"`. Any site can; `tiktok.com.json` and
`amazon.co.jp.json` (DIVE-7476: every automated read returned Amazon's error page) ship with it.
The owner sets one site without an adapter, or over it, with `sudo 5dive browser config drive=input
--site=<site>` (`cdp`; `auto` removes it), and the whole box with the same command and no `--site`. A seat
on the box's login reads the choice from the site's `.offered` marker (`want=`, written by `config`), so it
switches on its next command (DIVE-11998). Then:

- `serve` starts `session-daemon --input`. That daemon launches Chrome with exactly the DIVE-5203
  login view's flags: no `--remote-debugging-*`, no `--enable-automation`, not headless. It holds
  **no channel into the browser**, and it refuses to launch if the operator's extra args would
  add one.
- It acts through the X display (`lib/x11.cjs`, pure Node, no xdotool): XTEST pointer moves,
  clicks, wheel notches and key presses. Chrome delivers them to the page as `isTrusted` events.
  It reads by `GetImage` of the display (encoded to PNG) and by the window title. The harness
  grades `navigator.webdriver === false`, the command line, and trusted click and key events on
  a real Chrome.
- The broker socket, the lease, `SO_PEERCRED` attribution and the audit log are unchanged. A
  brokered seat reaches it exactly as it reaches a warm session. Every input step re-checks the
  lease, whether a person is in the viewer, and whether a handoff is open.
- `shot` and `snapshot` return the screen plus the title. `act` takes pixel-coordinate steps
  (`click move type press scroll goto wait`). `tree`, `read`, `links`, `run` and selector steps
  are **refused by name**: there is no DOM here, and an answer would be invented.
- The owner's pay/publish/send/delete policy applies to the kinds a step *declares* (`"kind"`).
  With no DOM, a click cannot be classified by the button it lands on. A kind set to `ask`
  stops with 73 before anything runs, and the route is a handoff; there is no in-mode approval
  yet.
- `handoff <site>` suspends agent input at the daemon and sends the owner the Connect button. It
  opens onto **the same window** (an input browser is already plain Chrome, so `serve --login`
  and `viewer` leave it alone). Their Done closes the handoff instead of stopping the browser
  (`_connect_done`), and `handoff --wait` returns. A view that ended 20s after a person was in it
  also counts as done.
- `handoff <site>` works the same on a site served in the **automated browser** (DIVE-10654): it
  is a real Chrome on its own display, so the owner gets that window as it is (`viewer --same`:
  no re-serve, so the open tab and a half-filled form survive), and the daemon refuses the
  agent's page ops until Done. Only a sign-in re-serves it plain, and that restart opens the
  page the tab was on, not the start page.
- A challenge whose page title says so (adapter `probe.challenge_when_title_matches`, else a
  generic list) stops an act between steps with 75. TikTok's slider captcha is an in-page overlay
  and does not change the title; the agent sees it in the screenshot, and the skill tells it to
  hand the window over.
- A site's own **error page** (adapter `probe.refused_when_title_matches`; no generic list) is
  a stop too, but not a challenge (DIVE-7528). The daemon answers 74 with `refused: true`, and the
  command exits 75 saying the site refused the read, with **no** handoff advice: the page has
  nothing on it for a person to clear. Amazon's 「ご迷惑をおかけしています！」 is one.
- An adapter with `"fetch_when_refused": true` (amazon.co.jp) turns that stop on `snapshot <url>`
  into a **plain-HTTP read of the same page** (DIVE-7688): the serving seat's proxy (socks names
  resolved through it; a proxy file that cannot be read or parsed is no fallback), a Chrome user
  agent, no cookie read or written, so the profile and its login are untouched. It exits 0 with
  `page.md`, `page.meta.json` (`read_by: "http"`, `signed_in: false`) and the browser's screen as
  `browser-refused.png`. Not HTTP 200, a redirect off the site, or the same error page or a check
  on the plain read keeps the stop (75).
- A typed address is read only once it has **loaded** (DIVE-7572): the title is no longer the
  address Chrome shows while a page has no title of its own (at least 2.5 s, at most
  `FIVEDIVE_BROWSER_INPUT_LOAD_WAIT_MS`, default 20 s). A page that never loads exits **76**
  ("did not finish loading"), with its screenshot and `loaded: false`, never 0.
- `status` (and `probe-all`) loads the probe URL in a **new tab of its own**, reads the window
  title once it settles, and closes that tab (DIVE-5388). It does this only when nobody is driving:
  no handoff, nobody in the viewer, no lease. Otherwise it reads the current title, says
  `unconfirmed (… not checked now …)` and leaves the stamp alone. A challenge title is `challenge`.
  A sign-in title (adapter `probe.logged_out_when_title_matches`, else generic words such as
  "Log in", but never when the probe URL is itself a sign-in page) is `expired`. An adapter's
  `probe.logged_in_when_title_matches` is `authenticated`. Anything else is `unverifiable`, dated
  by the last signed-in read, or `unknown` when there has never been one. It is never
  `authenticated` by elimination. A daemon from before 1.31.0 has no `title_probe`. Until it is
  restarted, `status` behaves as before.
- A seat whose proxy has a **login** is refused input mode rather than served off its proxy, for
  DIVE-4951's reason: plain Chrome cannot carry a proxy login. A proxy with **no** login (every
  socks5 one) is passed to plain Chrome as `--proxy-server=<scheme>://<host>:<port>`, so input
  mode keeps the seat's route (DIVE-7476).

Why screenshots and not a Chrome extension, which main's design note preferred: branded Google
Chrome has ignored `--load-extension` since 137. On this host's Chrome 153 both the flag and its
`DisableLoadExtensionCommandLineSwitch` escape hatch load nothing (measured). CHANGES.md lists
the routes left and why none was taken in this release.

## Limits: sites that block datacenter IPs

A box is a datacenter IP, and some sites refuse those outright ("Request blocked by network
security", "suspicious network"), at login or on every page. The fix is the customer's own
proxy — any residential proxy that gives you a URL:

```
5dive browser proxy set http://user:pass@host:port   # or: … proxy set -  (reads stdin)
5dive browser proxy show                             # password masked
5dive browser proxy clear                            # go out directly again
```

- **Per seat, and it is a credential.** One line, 0600, at `<profile root>/<seat>/.5dive-proxy`
  inside the seat's 0700 directory. It is never logged, never echoed back (`show` masks the
  password), and never in `status`. `proxy set -` keeps it out of shell history and `ps`.
- **Both browsers use it.** The served browser (`serve`, the session daemon) and a cold run
  (`run`, `act`, `tree`, `snapshot` with no browser up) hand it to Playwright's launch as
  `proxy: {server, username, password}`. That is the reason it is not a Chrome flag: Chrome's
  `--proxy-server` cannot carry a username and password, and every paid proxy uses them. With
  nothing set, no `proxy` key is passed at all — the launch is exactly what it was before. A
  setting that cannot be read refuses the launch, and a proxied `serve` whose daemon will not
  start refuses rather than falling back to plain Chrome from the box's own IP.
- **A browser already running keeps its route.** `set` and `clear` name the served browsers
  still on the old one and do not restart them (a person may be mid-login in the viewer, or an
  agent mid-publish). `serve <site> --stop` moves one; the next command starts it again.
- **Switching the proxy mid-session can end a site's login** — the site sees a new IP. Set the
  proxy before connecting a site, not after.
- **Box logins follow the box seat's setting** (`claude`). A site connected for the whole box
  runs in that seat's browser, as that seat, so another seat's `proxy set` does not reach it.
- **HTTP(S) proxies may carry a login; SOCKS ones may not.** Chrome under Playwright refuses
  SOCKS authentication at launch, so `proxy set` refuses it up front. Most providers offer an
  `http://` endpoint too.
- **What still goes out directly:** anything that starts its own plain Chrome rather than the
  Playwright one — the scheduled login check (`probe-all`/`status`) on a site that is not
  served, a cold `read`/`shot`/`capture`, and `auth` on a machine with a display. Keep a
  proxied site served so those go through the one browser that holds the route.

## Shipped, and what is still named so nobody assumes it

- **The customer-facing FLOW is live.** The dashboard's Connected sites tile went to production on
  2026-09-12 (DIVE-4355), and on 2026-09-14 a human logged into real sites through real one-time
  viewers on a managed box, ending `authenticated` (DIVE-4464). The flow is no longer dark and no
  longer wired to no button; the runbook for driving it is `skills/connect-site/SKILL.md` and the
  same fenced workflow in `MANUAL.md`. What the tile promises, someone has now driven end to end.
- **RELAY mode** — an outbound relay to Chrome on the user's own laptop. It must target a
  **dedicated profile on that desktop, never the user's default**; reaching the default discards
  the entire reason profile-per-site is the design, turning an adapter bug into their bank and
  their email. Do not ship it unscoped.

## The owner's authenticator seed (DIVE-5336)

A box agent used to stall at every 2FA re-prompt until a person typed a code in. If the owner
chooses to, they now save the site's **authenticator seed** (the base32 text under the QR code a
site shows when you add an authenticator app, or the `otpauth://` link it encodes) on the box.
At a 2FA prompt, `run` computes the current 6-digit code on the box (RFC 6238: SHA1, 30 s,
6 digits) and types it in, then re-probes. That is the owner logging in as themselves. It is not
a bypass, and nothing else changes: a CAPTCHA, an emailed or SMS code or an "are you human"
page has no seed, re-probes as the same `CHALLENGE`, and stops exactly as before.

- **How the seed gets on the box, without touching 5dive's servers.** The owner pastes it on the
  box's one-time secrets link (DIVE-5319): an agent files
  `5dive task need <DIVE-id> --type=secret --secret-key=TOTP_<SITE> --connector=browser-totp`
  (`totp status <site>` prints the exact line; `github.com` is `TOTP_GITHUB_COM`). The link writes
  it into the root-only connector store, and `sudo 5dive browser totp import <site>` moves it into
  the site's profile and deletes the store's copy. `run` and `totp fill` attempt that import
  themselves (`sudo -n`) when no seed is saved yet. At the box, `5dive browser totp set <site>`
  reads it from stdin, with hidden input at a terminal.
- **Where it lives.** `.5dive-totp`, 0600, inside the site's 0700 profile directory. It is held by
  the same uid that holds the session, a brokered seat asks the session daemon to type the code
  without ever reading the seed, and `forget` removes it along with the login. A seed file
  that another uid can read is refused.
- **What is typed, and where.** Only into the code box (`autocomplete="one-time-code"`, or the
  names sites give it: `app_totp`, `otp`, `totpPin`, `otc`, a numeric 6-long `code`), and only on
  a page whose host is the site itself or a subdomain of it. A redirect to another host gets
  nothing. A code with less than 5 s left waits for the next window.
- **Never shown.** The seed and the code are never printed, logged, put in an error or sent
  anywhere. The executor's result line, the `run` stderr note and the `totp-fill` audit row name
  the FIELD, never the value. `tests/browser_totp_unit.sh` greps `run`'s output and the audit log
  for the seed and every code the test site accepted, and expects 0.
- **Not in v1:** emailed and SMS codes (they need inbox or phone access, which is a separate
  decision), input-mode sites (plain Chrome has no DOM to find the field in), and otpauth links
  with anything other than SHA1 / 6 digits / 30 s, which are refused rather than stored.

