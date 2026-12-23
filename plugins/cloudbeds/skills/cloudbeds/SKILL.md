---
name: cloudbeds
description: Read the hotel's bookings in Cloudbeds with `5dive cloudbeds`: who arrives or leaves today, free rooms on a date, which guests still owe money, or one booking's details. Use it whenever someone asks about the hotel's reservations, occupancy, empty nights, arrivals, departures or unpaid balances and the hotel uses Cloudbeds.
---

# Cloudbeds bookings

`5dive cloudbeds` reads the hotel's own Cloudbeds account with the hotel's API key.
It is **read only**: it never books, changes or cancels anything. If someone asks you
to make or change a booking, say it has to be done in Cloudbeds for now.

```bash
5dive cloudbeds arrivals                      # who checks in today (the hotel's today)
5dive cloudbeds departures tomorrow           # who checks out tomorrow
5dive cloudbeds availability 2026-12-24       # free rooms for the night of the 24th
5dive cloudbeds availability 2026-12-24 2026-12-27 --adults=2 --children=1
5dive cloudbeds balances                      # bookings that still owe money
5dive cloudbeds balances --from=2026-12-01 --to=2026-12-31
5dive cloudbeds reservation 1234567890        # one booking: rooms, total, paid, owed
5dive cloudbeds status                        # is it connected, which property
```

Dates are `YYYY-MM-DD`, `today` or `tomorrow`. `availability FROM` means one night;
give `TO` (the check-out date) for longer stays. `balances` looks at bookings checking
out from 30 days ago to a year ahead unless you give `--from`/`--to`; say which dates you
looked at when you give a total. Add `--json`
for a machine-readable answer. A key that reads several properties takes
`--property=<ID>` (`status` lists the IDs). Amounts are in the hotel's own currency.

Answer from what the command printed, in plain words: "3 Deluxe Queens are free on
the 24th, 120 EUR for the night before taxes", not the raw output. `availability` lists each
room type once with its rates under it. A price is one room for the **whole stay**, before
any taxes and fees the hotel adds: never call it a price per night when the stay is longer.
"paid 120 too much" means the guest overpaid, so they owe nothing. Never guess a booking that the
command did not show.

If the list starts with **"INCOMPLETE"** (`"truncated": true` in `--json`), there were too
many bookings to read in one go. Run it again with a shorter `--from`/`--to`, and never
give its total as the full amount.

## When it fails

- **"no Cloudbeds key on this server yet"** (exit 3): the owner has not connected
  Cloudbeds. Ask for the key through a one-time secure link, never in chat:
  `5dive task need <your row> --type=secret --secret-key=CLOUDBEDS_API_KEY --connector=tools --ask="..."`.
  Tell them where it is: in Cloudbeds, Account > Apps & Marketplace > API Credentials >
  New Credentials; then Create in the API KEY column, tick the read scopes for
  reservations, rooms and hotel, and Allow Access in the pop-up window, which shows the
  key once. It works from your next command.
- **"refused the key"** (exit 5, 401): the key was deleted or mistyped. Ask for a new
  one the same way.
- **"does not read property"** (exit 64): the key is fine, the `--property` ID is not one of
  its hotels. Use an ID the message lists.
- **"not allowed"** (exit 5, 403): the key is missing a scope, or the hotel's Cloudbeds
  plan has no API access. The owner edits the key's scopes in Cloudbeds; if the API
  Credentials page shows a request form instead, their plan needs API access from
  Cloudbeds first.
- **"could not reach Cloudbeds"** (exit 4) or **"too many requests"** (exit 6): try
  again in a minute.
- **"Cloudbeds could not do ..."** (exit 7): Cloudbeds returned an error. You do not know
  the answer: say so with the error's words, never "nobody owes" or "no free rooms".
- **`unknown command: cloudbeds`**: the plugin is not installed on this server
  (`sudo 5dive plugin add cloudbeds@5dive-plugins`). Say so; never invent bookings.

Never print, repeat or write down the key. The command never shows it.
