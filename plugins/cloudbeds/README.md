# cloudbeds

Your hotel's agents read its [Cloudbeds](https://www.cloudbeds.com/) bookings with the
hotel's own API key: who arrives and leaves today, free rooms on a date, and which guests
still owe money. **Read only**: nothing is booked, changed or cancelled.

```
sudo 5dive plugin add cloudbeds@5dive-plugins
```

## Connect Cloudbeds (for the hotel owner)

1. In Cloudbeds, open **Account > Apps & Marketplace > API Credentials**.
2. Click **New Credentials**. Tick the **read** scopes for **reservations**, **rooms**
   and **hotel**, and pick your property.
3. Click **Create key** and copy it.
4. Ask your agent to "connect Cloudbeds". It sends you a one-time secure link: paste the
   key there, never in chat.

The key does not expire while it is used at least once every 30 days.

**No "New Credentials" button?** Some Cloudbeds plans do not include API access. The page
then shows a request form instead: send it, and Cloudbeds tells you what it costs on
your plan.

## Commands

```
5dive cloudbeds status                          connected? which properties
5dive cloudbeds arrivals [DATE]                 who checks in (default: today)
5dive cloudbeds departures [DATE]               who checks out (default: today)
5dive cloudbeds availability FROM [TO] [--adults=N] [--children=N] [--rooms=N]
5dive cloudbeds balances [--from=DATE] [--to=DATE]
5dive cloudbeds reservation ID
```

`--json` on any command; `--property=ID` for a key that reads several properties.
"today" is the hotel's date (its Cloudbeds timezone), not the server's.

## How it works

- Cloudbeds API v1.3 (`getHotels`, `getHotelDetails`, `getReservations`,
  `getReservation`, `getAvailableRoomTypes`), key sent as `x-api-key`.
- The key lives in `/etc/5dive/connectors/tools.sh` as `CLOUDBEDS_API_KEY`, written by
  the secure link (`5dive task need --type=secret --secret-key=CLOUDBEDS_API_KEY
  --connector=tools`). It reaches `curl` on stdin, never on its command line, and no
  output prints it.
- Cloudbeds allows 10 requests a second; a 429 is retried once.

Not yet: creating, changing or cancelling a booking (each will ask the owner first).
