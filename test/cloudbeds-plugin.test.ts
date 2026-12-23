// DIVE-11158 — `5dive cloudbeds`: a hotel's agents read its Cloudbeds bookings with
// the hotel's own API key (read only, v1).
//
// What this grades, by running the shipped plugins/cloudbeds/bin/cloudbeds as a child
// against a stub Cloudbeds API (Bun.serve) at CLOUDBEDS_API_BASE:
//   M  manifest declares the `cloudbeds` verb + skill, bin is executable, the
//      marketplace lists the plugin
//   K  no key -> exit 3 naming the secure-link path; a key in tools.sh (one
//      `export KEY='...'` line, as `5dive secret write` writes it) is read when the
//      environment lacks it
//   S  the key reaches Cloudbeds as x-api-key, is never on curl's argv, and is never
//      printed, not even when Cloudbeds echoes it back in an error
//   A  availability: the stay's dates and party reach getAvailableRoomTypes; only room
//      types with rooms free are listed. The stub answers as the real API does (DIVE-11190):
//      one entry per room type AND rate plan, roomRate = the whole stay. A room is counted
//      once, and a stay's price is never called a price per night
//   B  balances: every page is read; only non-cancelled bookings that owe money; total
//   D  arrivals/departures: "today" is the HOTEL's date (getHotelDetails timezone);
//      cancelled bookings are left out
//   R  reservation: total, paid, owed, rooms (assigned and not); an overpaid booking
//   P  --property the key cannot read: names the ones it reads, never blames the key
//   E  401/403/429 paths: plain messages and exit codes; a 429 is retried once; --json
//      errors are one {ok:false} line on stdout; HTTP 200 + success:false is an error,
//      never an empty hotel (DIVE-11189)
//   L  a big hotel: 1200 bookings that owe money, plain and --json; a list cut at
//      MAX_PAGES says so in both (DIVE-11189)
import { describe, test, expect, beforeAll, afterAll } from 'bun:test'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, statSync, chmodSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'

const ROOT = join(import.meta.dir, '..')
const PLUGIN = join(ROOT, 'plugins', 'cloudbeds')
const BIN = join(PLUGIN, 'bin', 'cloudbeds')
const KEY = 'cbat_TESTKEY0123456789abcdefSECRET'

type Req = { path: string; q: URLSearchParams; key: string | null; prop: string | null }
let reqs: Req[] = []
let work = ''
let stubs = ''
let argvLog = ''
let server: ReturnType<typeof Bun.serve>
// Per-test behaviour switches.
let mode: 'ok' | '401' | '403' | '429once' | '429always' | '200false' | 'page2false' | 'wrongprop' = 'ok'
let bigHotel = 0 // >0: getReservations pages through this many bookings, each owing 1
let hotelTz = 'Pacific/Kiritimati' // UTC+14: its "today" is rarely the runner's

function res(guest: string, id: string, status: string, balance: number, start = '2026-12-24', end = '2026-12-26') {
  return { propertyID: '1001', reservationID: id, guestName: guest, status, startDate: start, endDate: end,
           adults: '2', children: '0', balance, rooms: [{ roomTypeName: 'Deluxe Queen', roomName: '101' }] }
}

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'cloudbeds-test-'))
  stubs = join(work, 'stubs')
  argvLog = join(work, 'curl-argv.log')
  execFileSync('mkdir', ['-p', stubs])
  const realCurl = execFileSync('bash', ['-c', 'command -v curl']).toString().trim()
  // A curl on PATH that logs its argv, then runs the real one: grades "never on argv".
  writeFileSync(join(stubs, 'curl'), `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> '${argvLog}'\nexec '${realCurl}' "$@"\n`)
  chmodSync(join(stubs, 'curl'), 0o755)

  let seen429 = false
  server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1', // without it Bun listens on every address
    fetch(r) {
      const u = new URL(r.url)
      const method = u.pathname.split('/').pop() || ''
      reqs.push({ path: method, q: u.searchParams, key: r.headers.get('x-api-key'), prop: r.headers.get('x-property-id') })
      if (mode === '401') return Response.json({ success: false, message: `Invalid token ${KEY}` }, { status: 401 })
      if (mode === '403') return Response.json({ success: false, message: 'Access denied' }, { status: 403 })
      if (mode === '429always' || (mode === '429once' && !seen429)) { seen429 = true; return new Response('slow down', { status: 429 }) }
      if (mode === '200false') return Response.json({ success: false, message: 'Property is not available' })
      if (mode === 'page2false' && u.searchParams.get('pageNumber') === '2') return Response.json({ success: false, message: 'Property is not available' })
      // The real API's answers for a property the key cannot read (seen 2026-12-23).
      if (mode === 'wrongprop' && r.headers.get('x-property-id')) return method === 'getHotels'
        ? Response.json({ success: false, message: "None of the included property id's match the access_token user's property id" })
        : Response.json({ success: false, message: 'User who approved this connection is not active anymore' }, { status: 401 })
      if (r.headers.get('x-api-key') !== KEY) return Response.json({ success: false, message: 'bad key' }, { status: 401 })
      switch (method) {
        case 'getHotels':
          return Response.json({ success: true, data: [{ propertyID: '1001', propertyName: 'Hotel Test', propertyCurrency: { currencyCode: 'EUR' }, propertyTimezone: hotelTz }] })
        case 'getHotelDetails':
          return Response.json({ success: true, data: { propertyID: '1001', propertyTimezone: hotelTz } })
        case 'getAvailableRoomTypes': {
          const nights = (Date.parse(u.searchParams.get('endDate')!) - Date.parse(u.searchParams.get('startDate')!)) / 86400000
          return Response.json({ success: true, data: [{ propertyID: '1001', propertyCurrency: { currencyCode: 'EUR' }, propertyRooms: [
            { roomTypeID: '11', roomTypeName: 'Deluxe Queen', ratePlanNamePublic: 'default', roomsAvailable: 3, roomRate: 120 * nights, maxGuests: '2' },
            { roomTypeID: '11', roomTypeName: 'Deluxe Queen', ratePlanNamePublic: 'Breakfast', roomsAvailable: 3, roomRate: 130 * nights + 0.1, maxGuests: '2' },
            { roomTypeID: '12', roomTypeName: 'Family Suite', ratePlanNamePublic: 'default', roomsAvailable: 0, roomRate: 210 * nights, maxGuests: '4' },
            { roomTypeID: '13', roomTypeName: 'Dorm Bed', ratePlanNamePublic: 'default', roomsAvailable: '5', roomRate: 30 * nights, maxGuests: '1' },
          ] }], roomCount: 4, count: 1, total: 1 })
        }
        case 'getReservations': {
          const page = Number(u.searchParams.get('pageNumber') || '1')
          if (bigHotel) {
            const from = (page - 1) * 100
            const data = Array.from({ length: Math.max(0, Math.min(100, bigHotel - from)) }, (_, i) => ({
              ...res(`Guest Number ${from + i}`, `B${from + i}`, 'confirmed', 1),
              // the fields a real booking also carries, so a page weighs what a real one does
              guestID: `${900000 + i}`, dateCreated: '2026-11-02 10:11:12', dateModified: '2026-11-02 10:11:12',
              sourceName: 'Booking.com', thirdPartyIdentifier: `TP-${from + i}`, profileID: `${500000 + i}` }))
            return Response.json({ success: true, data, count: data.length, total: bigHotel })
          }
          if (u.searchParams.has('checkOutFrom') && u.searchParams.get('checkOutFrom') !== u.searchParams.get('checkOutTo')) {
            // balances: a full first page, then a short second one
            if (page === 1) {
              const data = Array.from({ length: 100 }, (_, i) => res(`Guest ${i}`, `P1-${i}`, 'checked_out', 0))
              data[7] = res('Ana Owes', 'R7', 'checked_in', 85.1)
              data[9] = res('Al Overpaid', 'R11', 'checked_in', -120)
              data[8] = res('Cancelled Owes', 'R8', 'canceled', 300)
              return Response.json({ success: true, data, count: 100, total: 102 })
            }
            return Response.json({ success: true, data: [res('Bo Owes', 'R9', 'confirmed', 40.2, '2026-12-28', '2026-12-30'), res('Cy Owes', 'R12', 'confirmed', 0.1, '2026-12-28', '2026-12-30'), res('Paid Up', 'R10', 'confirmed', 0)], count: 2, total: 102 })
          }
          return Response.json({ success: true, data: [res('Cy Arrives', 'R1', 'confirmed', 0), res('Di Cancelled', 'R2', 'canceled', 0), res('Ed No Show', 'R3', 'no_show', 0)], count: 3, total: 3 })
        }
        case 'getReservation':
          if (u.searchParams.get('reservationID') === 'OVER') return Response.json({ success: true, data: { reservationID: 'OVER', guestName: 'Al Overpaid',
            status: 'confirmed', startDate: '2026-12-23', endDate: '2026-12-27', total: 1908, balance: -120, balanceDetailed: { grandTotal: 1908, paid: 2028 }, assigned: [], unassigned: [] } })
          return Response.json({ success: true, data: { reservationID: u.searchParams.get('reservationID'), guestName: 'Cy Arrives', status: 'confirmed',
            startDate: '2026-12-24', endDate: '2026-12-26', total: 240, balance: 140,
            balanceDetailed: { grandTotal: 240, paid: 100 },
            assigned: [{ roomTypeName: 'Deluxe Queen', roomName: '101', guestName: 'Cy Arrives', startDate: '2026-12-24', endDate: '2026-12-26' }],
            unassigned: [{ roomTypeName: 'Family Suite', guestName: 'Cy Arrives', startDate: '2026-12-24', endDate: '2026-12-26' }] } })
      }
      return Response.json({ success: false, message: `no ${method}` }, { status: 404 })
    },
  })
})

afterAll(() => { server?.stop(true); if (work) rmSync(work, { recursive: true, force: true }) })

async function cb(args: string[], env: Record<string, string | undefined> = {}) {
  reqs = []
  const fullEnv: Record<string, string> = {
    PATH: `${stubs}:${process.env.PATH}`,
    HOME: work,
    CLOUDBEDS_API_BASE: `http://127.0.0.1:${server.port}/api/v1.3`,
    CLOUDBEDS_TOOLS_ENV: join(work, 'no-tools.sh'),
    CLOUDBEDS_API_KEY: KEY,
  }
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete fullEnv[k]; else fullEnv[k] = v }
  const p = Bun.spawn(['bash', BIN, ...args], { stdout: 'pipe', stderr: 'pipe', env: fullEnv })
  const [stdout, stderr, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  return { stdout, stderr, code }
}

function hotelToday(offset = 0) {
  return execFileSync('date', ['-d', `today + ${offset} days`, '+%F'], { env: { ...process.env, TZ: hotelTz } }).toString().trim()
}

describe('M: manifest and registry', () => {
  test('manifest declares the cloudbeds verb and skill; bin is executable', () => {
    const m = JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'))
    expect(m.name).toBe('cloudbeds')
    expect(m.fivedive.contract).toBe('1')
    expect(m.fivedive.capabilities).toEqual(expect.arrayContaining(['verb', 'skill']))
    expect(m.fivedive.capabilities).not.toContain('core')
    expect(m.fivedive.verbs.map((v: { name: string }) => v.name)).toEqual(['cloudbeds'])
    expect(m.fivedive.grants).toEqual(['network'])
    expect(statSync(BIN).mode & 0o111).toBeGreaterThan(0)
    expect(existsSync(join(PLUGIN, 'skills', 'cloudbeds', 'SKILL.md'))).toBe(true)
  })
  test('the marketplace lists it', () => {
    const mk = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'))
    const e = mk.plugins.find((p: { name: string }) => p.name === 'cloudbeds')
    expect(e?.source).toBe('./plugins/cloudbeds')
  })
})

describe('K: the key', () => {
  test('no key: exit 3, names the one-time secure link, calls nothing', async () => {
    const r = await cb(['arrivals'], { CLOUDBEDS_API_KEY: undefined })
    expect(r.code).toBe(3)
    expect(r.stderr).toContain('--secret-key=CLOUDBEDS_API_KEY --connector=tools')
    expect(reqs.length).toBe(0)
  })
  test('a key saved in tools.sh is read when the environment lacks it', async () => {
    const f = join(work, 'tools.sh')
    writeFileSync(f, `export OTHER_KEY='x'\nexport CLOUDBEDS_API_KEY='${KEY}'\n`)
    const r = await cb(['status'], { CLOUDBEDS_API_KEY: undefined, CLOUDBEDS_TOOLS_ENV: f })
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('Hotel Test (property ID 1001)')
    expect(reqs[0].key).toBe(KEY)
  })
})

describe('S: the key is never shown', () => {
  test('sent as x-api-key, absent from curl argv and from every output', async () => {
    writeFileSync(argvLog, '')
    const r = await cb(['status'])
    expect(r.code).toBe(0)
    expect(reqs.every(q => q.key === KEY)).toBe(true)
    const argv = readFileSync(argvLog, 'utf8')
    expect(argv.length).toBeGreaterThan(0)
    expect(argv).not.toContain(KEY)
    expect(r.stdout + r.stderr).not.toContain(KEY)
  })
  test('Cloudbeds echoing the key in a 401 does not print it', async () => {
    mode = '401'
    try {
      const r = await cb(['status'])
      expect(r.code).toBe(5)
      expect(r.stderr).toContain('refused the key')
      expect(r.stdout + r.stderr).not.toContain(KEY)
      const j = await cb(['status', '--json'])
      expect(j.stdout + j.stderr).not.toContain(KEY)
    } finally { mode = 'ok' }
  })
})

describe('A: availability', () => {
  test('one night by default; only room types with rooms free', async () => {
    const r = await cb(['availability', '2026-12-24', '--adults=2'])
    expect(r.code).toBe(0)
    const q = reqs.find(x => x.path === 'getAvailableRoomTypes')!.q
    expect(q.get('startDate')).toBe('2026-12-24')
    expect(q.get('endDate')).toBe('2026-12-25')
    expect(q.get('adults')).toBe('2')
    expect(q.get('rooms')).toBe('1')
    expect(q.get('children')).toBe('0')
    expect(r.stdout).toContain('Deluxe Queen: 3 free\n    120 EUR for 1 night, rate "default"\n    130.1 EUR for 1 night, rate "Breakfast"')
    expect(r.stdout).toContain('8 in all')
    expect(r.stdout).toContain('before any taxes and fees')
    expect(r.stdout).toContain('Dorm Bed: 5 free')
    expect(r.stdout).not.toContain('Family Suite')
    // explicit dates never ask for the hotel's timezone
    expect(reqs.some(x => x.path === 'getHotelDetails')).toBe(false)
  })
  test('--json totals the free rooms', async () => {
    const r = await cb(['availability', '2026-12-24', '2026-12-27'], { FIVEDIVE_JSON_MODE: '1' })
    const j = JSON.parse(r.stdout)
    expect(j.ok).toBe(true)
    expect(j.check_out).toBe('2026-12-27')
    expect(j.nights).toBe(3)
    // 3 queens on two rate plans + 5 dorm beds: 8 rooms, not 11
    expect(j.rooms_free).toBe(8)
    expect(j.room_types.length).toBe(2)
    const queen = j.room_types.find((x: { room_type: string }) => x.room_type === 'Deluxe Queen')
    expect(queen.available).toBe(3)
    expect(queen.rates).toEqual([
      { plan: 'default', stay_total: 360, average_per_night: 120 },
      { plan: 'Breakfast', stay_total: 390.1, average_per_night: 130.03 },
    ])
  })
  test("a longer stay: the price is the stay's, with the average beside it", async () => {
    const r = await cb(['availability', '2026-12-24', '2026-12-27'])
    expect(r.stdout).toContain('360 EUR for 3 nights (average 120 EUR a night), rate "default"')
    expect(r.stdout.match(/Deluxe Queen/g)!.length).toBe(1)
    expect(r.stdout).not.toContain('360 EUR a night')
  })
  test('a check-out before the check-in is refused before any call', async () => {
    const r = await cb(['availability', '2026-12-24', '2026-12-20'])
    expect(r.code).toBe(64)
    expect(reqs.length).toBe(0)
  })
})

describe('B: unpaid balances', () => {
  test('reads every page; lists only non-cancelled bookings that owe money', async () => {
    const r = await cb(['balances', '--json'])
    expect(r.code).toBe(0)
    const pages = reqs.filter(x => x.path === 'getReservations').map(x => x.q.get('pageNumber'))
    expect(pages).toEqual(['1', '2'])
    const q = reqs.find(x => x.path === 'getReservations')!.q
    expect(q.get('checkOutFrom')).toBe(hotelToday(-30))
    expect(q.get('checkOutTo')).toBe(hotelToday(365))
    const j = JSON.parse(r.stdout)
    expect(j.reservations.map((x: { id: string }) => x.id)).toEqual(['R7', 'R9', 'R12'])
    // 85.1 + 0.1 + 40.2 is 125.39999999999999 in floating point
    expect(j.total_owed).toBe(125.4)
  })
  test('plain text names each guest and the total', async () => {
    const r = await cb(['balances', '--from=2026-12-01', '--to=2026-12-31'])
    expect(r.stdout).toContain('#R7  Ana Owes')
    expect(r.stdout).toContain('owes 85.1')
    expect(r.stdout).toContain('total owed: 125.4 ')
    expect(r.stdout).not.toContain('Cancelled Owes')
  })
})

describe('D: arrivals and departures', () => {
  test("arrivals: today is the hotel's today; cancelled and no-shows are left out", async () => {
    const r = await cb(['arrivals', '--json'])
    expect(r.code).toBe(0)
    const q = reqs.find(x => x.path === 'getReservations')!.q
    expect(q.get('checkInFrom')).toBe(hotelToday())
    expect(q.get('checkInTo')).toBe(hotelToday())
    expect(q.get('includeAllRooms')).toBe('true')
    const j = JSON.parse(r.stdout)
    expect(j.reservations.map((x: { guest: string }) => x.guest)).toEqual(['Cy Arrives'])
    expect(j.reservations[0].rooms).toEqual(['Deluxe Queen'])
  })
  test('departures tomorrow, with --property sent both ways', async () => {
    const r = await cb(['departures', 'tomorrow', '--property=1001'])
    expect(r.code).toBe(0)
    const q = reqs.find(x => x.path === 'getReservations')!
    expect(q.q.get('checkOutFrom')).toBe(hotelToday(1))
    expect(q.q.get('propertyID')).toBe('1001')
    expect(q.prop).toBe('1001')
    expect(r.stdout).toContain('checking out on')
  })
  test('a bad date is refused', async () => {
    const r = await cb(['arrivals', '24/12'])
    expect(r.code).toBe(64)
    expect(r.stderr).toContain('is not a date')
  })
})

describe('R: one reservation', () => {
  test('total, paid, owed and every room', async () => {
    const r = await cb(['reservation', 'R1'])
    expect(r.code).toBe(0)
    expect(reqs[0].q.get('reservationID')).toBe('R1')
    expect(r.stdout).toContain('total 240, paid 100, owes 140')
    expect(r.stdout).toContain('room: Deluxe Queen (101)')
    expect(r.stdout).toContain('room: Family Suite (not assigned yet)')
  })
})

describe('R2: an overpaid booking', () => {
  test('reads as paid too much, never "owes -120"', async () => {
    const r = await cb(['reservation', 'OVER'])
    expect(r.stdout).toContain('total 1908, paid 2028, paid 120 too much')
    expect(r.stdout).not.toContain('owes')
  })
})

describe('P: a property the key cannot read', () => {
  for (const args of [['status'], ['balances'], ['availability', '2026-12-24'], ['reservation', 'R1']]) {
    test(`names the properties it reads, never asks for a new key: ${args[0]}`, async () => {
      mode = 'wrongprop'
      try {
        const r = await cb([...args, '--property=1'])
        expect(r.code).toBe(64)
        expect(r.stderr).toContain('does not read property 1. It reads: 1001')
        expect(r.stderr).not.toContain('refused the key')
        const j = await cb([...args, '--property=1', '--json'])
        expect(j.stdout.trim().split('\n').length).toBe(1)
        expect(JSON.parse(j.stdout).ok).toBe(false)
      } finally { mode = 'ok' }
    })
  }
  test('a refused key with --property still says the key was refused', async () => {
    mode = '401'
    try {
      const r = await cb(['status', '--property=1001'])
      expect(r.code).toBe(5)
      expect(r.stderr).toContain('refused the key')
      expect(r.stdout + r.stderr).not.toContain(KEY)
    } finally { mode = 'ok' }
  })
})

describe('E: errors', () => {
  test('403: names the missing scope, exit 5', async () => {
    mode = '403'
    try {
      const r = await cb(['availability', '2026-12-24'])
      expect(r.code).toBe(5)
      expect(r.stderr).toContain('scopes')
    } finally { mode = 'ok' }
  })
  test('--json error is one {ok:false} line on stdout', async () => {
    mode = '403'
    try {
      const r = await cb(['arrivals', '2026-12-24', '--json'])
      expect(r.code).toBe(5)
      const lines = r.stdout.trim().split('\n')
      expect(lines.length).toBe(1)
      expect(JSON.parse(lines[0]).ok).toBe(false)
    } finally { mode = 'ok' }
  })
  test('a 429 is retried once, then succeeds', async () => {
    mode = '429once'
    try {
      const r = await cb(['status'])
      expect(r.code).toBe(0)
      expect(reqs.filter(x => x.path === 'getHotels').length).toBe(2)
    } finally { mode = 'ok' }
  })
  test('a 429 twice gives up with exit 6', async () => {
    mode = '429always'
    try {
      const r = await cb(['status'])
      expect(r.code).toBe(6)
    } finally { mode = 'ok' }
  })

  // Before DIVE-11189 each of these printed an empty answer with exit 0.
  for (const args of [['balances'], ['availability', '2026-12-24'], ['arrivals'], ['departures'], ['status'], ['reservation', 'R1']]) {
    test(`HTTP 200 with success:false is an error, not an empty hotel: ${args[0]}`, async () => {
      mode = '200false'
      try {
        const r = await cb(args)
        expect(r.code).toBe(7)
        expect(r.stderr).toContain('Property is not available')
        expect(r.stdout).toBe('')
        const j = await cb([...args, '--json'])
        expect(j.code).toBe(7)
        const lines = j.stdout.trim().split('\n')
        expect(lines.length).toBe(1)
        expect(JSON.parse(lines[0])).toEqual({ ok: false, error: expect.stringContaining('Property is not available') })
      } finally { mode = 'ok' }
    })
  }
  test('success:false on a later page fails the whole list, never a partial total', async () => {
    mode = 'page2false'
    try {
      const r = await cb(['balances'])
      expect(r.code).toBe(7)
      expect(r.stdout).toBe('')
      expect(r.stderr).toContain('Property is not available')
    } finally { mode = 'ok' }
  })
})

describe('L: a big hotel', () => {
  test('1200 bookings: balances, plain and --json', async () => {
    bigHotel = 1200
    try {
      const r = await cb(['balances'])
      expect(r.stderr).toBe('')
      expect(r.code).toBe(0)
      expect(r.stdout).toContain('(1200):')
      expect(r.stdout).toContain('#B1199  Guest Number 1199')
      expect(r.stdout).toContain('total owed: 1200')
      expect(r.stdout).not.toContain('INCOMPLETE')
      const j = await cb(['balances', '--json'])
      expect(j.code).toBe(0)
      const o = JSON.parse(j.stdout)
      expect([o.ok, o.count, o.total_owed, o.truncated, o.reservations.length]).toEqual([true, 1200, 1200, false, 1200])
      expect(o.note).toBeUndefined()
    } finally { bigHotel = 0 }
  }, 30000)
  test('1200 bookings: arrivals, plain and --json', async () => {
    bigHotel = 1200
    try {
      const r = await cb(['arrivals', '2026-12-24'])
      expect(r.code).toBe(0)
      expect(r.stdout).toContain('checking in on 2026-12-24 (1200):')
      const j = await cb(['arrivals', '2026-12-24', '--json'])
      expect(j.code).toBe(0)
      expect(JSON.parse(j.stdout).count).toBe(1200)
    } finally { bigHotel = 0 }
  }, 30000)
  test('a list cut at the page limit says so, plain and --json', async () => {
    bigHotel = 350
    try {
      const env = { CLOUDBEDS_MAX_PAGES: '2' }
      const r = await cb(['balances'], env)
      expect(r.code).toBe(0)
      expect(r.stdout).toContain('INCOMPLETE: only the first 200 bookings were read')
      for (const cmd of [['balances'], ['arrivals', '2026-12-24']]) {
        const o = JSON.parse((await cb([...cmd, '--json'], env)).stdout)
        expect(o.count).toBe(200)
        expect(o.truncated).toBe(true)
        expect(o.note).toContain('first 200 bookings')
      }
    } finally { bigHotel = 0 }
  }, 30000)
})
