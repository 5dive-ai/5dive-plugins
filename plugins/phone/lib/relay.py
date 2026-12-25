#!/usr/bin/env python3
"""The server half of the 5dive Phone app. Off until the owner turns Phone control on.

  relay.py serve  <home> --port=N --url=https://<box>[/path] [--sock=<path>]
  relay.py ask    <sock> link|forget|state    the same, asked of a running relay
  relay.py link   <home>           a fresh one-time setup link (30 minutes); the one before it dies
  relay.py forget <home>           the paired phone's key and any open link stop working at once

The phone only ever connects OUT, over HTTPS, to the box's own address; Caddy
hands that name to this port, which listens on 127.0.0.1 only, so no port is
opened on either side. One answer per connection: the front must never reuse a
line on which an unpaired caller has left bytes behind.

  GET  /c/<code>   the page behind the scanned code: Download, then Connect
  GET  /app.apk    the app
  POST /v1/pair    {code, model, android} -> {token}      the code works once
  POST /v1/next    Bearer; body = the last command's result; answers with the
                   next command, or {} after a quiet wait
  POST /v1/stopped Bearer; {stopped: true|false}          the owner's Stop

`5dive phone` talks to it through <home>/app.sock (0600: this seat only).
A command is handed to the phone ONCE and never again: a lost answer is an error
the agent sees, because a second tap on Send is worse than a failed one.
Standard library only.
"""
import contextlib
import fcntl
import hashlib
import hmac
import html
import json
import os
import secrets
import socket
import socketserver
import struct
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

CODE_TTL = 1800
HERE = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
RELEASE = os.environ.get("FIVEDIVE_PHONE_RELEASE_DIR") or os.path.join(HERE, "app", "release")
UPGRADE_LOOK = float(os.environ.get("FIVEDIVE_PHONE_UPGRADE_LOOK", "30"))
POLL_WAIT = float(os.environ.get("FIVEDIVE_PHONE_POLL_WAIT", "25"))
MAX_BODY = 24 * 1024 * 1024
sha = lambda s: hashlib.sha256(s.encode("utf-8", "replace")).hexdigest()
plain = lambda s, n: "".join(c for c in s if c.isprintable())[:n]   # a phone's own words, shown to the agent


def read_json(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, obj):
    tmp = path + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(obj, f)
    os.replace(tmp, path)


def whole(v):
    return v if type(v) is int and 0 < v < 10 ** 9 else 0


@contextlib.contextmanager
def codes_lock(home):
    """`link` is another process: without this it could write a spent code back."""
    with open(os.open(os.path.join(home, "app-codes.lock"), os.O_WRONLY | os.O_CREAT, 0o600), "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield os.path.join(home, "app-codes.json")


class Phone:
    """The one phone of this seat, and the one command in flight."""

    def __init__(self, home, url, apk, shared=False):
        self.home, self.url, self.apk = home, url.rstrip("/"), apk
        self.shared = shared                 # one phone for every seat of the box
        self.latest = whole(read_json(os.path.join(RELEASE, "release.json"), {}).get("code"))
        self.state_path = os.path.join(home, "app.json")
        self.state = read_json(self.state_path, {})
        self.cv = threading.Condition()
        self.cli = threading.Lock()          # one command at a time
        self.seq = int(time.time()) * 1000   # never repeats across a restart
        self.cmd = None                      # waiting to be fetched
        self.waiting = None                  # id whose answer the CLI wants
        self.answer = None
        self.polling, self.seen, self.gen = 0, 0.0, 0

    def connected(self):
        return self.polling > 0 or time.time() - self.seen < 5

    # -- setup codes: kept as hashes, work once, die after 30 minutes
    def pair(self, code, model, android, app=0):
        with self.cv:
            now = time.time()
            with codes_lock(self.home) as path:
                codes = read_json(path, {})
                if codes.pop(sha(code), 0) <= now:
                    return None
                write_json(path, codes)
            self.drop()                      # a phone paired before this one is out, mid-command too
            token = secrets.token_urlsafe(32)
            self.state = {"token": sha(token), "model": plain(model, 60), "android": plain(android, 10),
                          "app": whole(app), "paired_at": int(now)}
            write_json(self.state_path, self.state)
            if not self.shared:
                dev = os.path.join(self.home, "device")
                with open(os.open(dev, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
                    f.write("app:phone\n")
            return token

    def code_live(self, code):
        return read_json(os.path.join(self.home, "app-codes.json"), {}).get(sha(code), 0) > time.time()

    def auth(self, header):
        """The hash of the caller's key when it is the paired phone's, else ""."""
        got = sha(header[7:]) if header.startswith("Bearer ") else ""
        return got if self.holds(got) else ""

    def holds(self, key):
        return bool(key) and hmac.compare_digest(self.state.get("token") or "", key)

    def drop(self):
        """Under cv: whoever is on the line now gets nothing more, and the agent's command fails."""
        self.gen += 1
        self.seen, self.cmd = 0.0, None
        if self.waiting is not None:
            self.answer, self.waiting = {"ok": False, "err": "offline"}, None
        self.cv.notify_all()

    def forget(self):
        with self.cv:
            with codes_lock(self.home) as path:
                write_json(path, {})
            self.state = {}
            write_json(self.state_path, self.state)
            self.drop()
        return {"ok": True}

    def next(self, key, result):
        with self.cv:
            if not self.holds(key):          # replaced or forgotten since the key was read
                return None
            if result.get("id") is not None and result["id"] == self.waiting:
                self.answer, self.waiting = result, None
                self.cv.notify_all()
            if self.state.pop("stopped", None):
                write_json(self.state_path, self.state)
            # A newer poll replaces an older one: after a restart or a lost line the
            # old one still hangs here, and must not swallow the next command.
            self.gen += 1
            if result.get("hello"):          # just back: tell the owner's screen so at once
                self.seen = time.time()
                if whole(result.get("app")) != self.state.get("app", 0):
                    self.state["app"] = whole(result.get("app"))
                    write_json(self.state_path, self.state)
                self.cv.notify_all()
                return {"latest": self.latest}
            mine = self.gen
            self.cv.notify_all()
            self.polling += 1
            try:
                self.cv.wait_for(lambda: self.gen != mine or self.cmd is not None, POLL_WAIT)
                if self.gen != mine:
                    return {}
                cmd, self.cmd = self.cmd, None
                return cmd or {}
            finally:
                self.polling -= 1
                if self.holds(key):
                    self.seen = time.time()

    def stopped(self, key, on):
        with self.cv:
            if not self.holds(key):
                return None
            self.state["stopped"] = bool(on)
            write_json(self.state_path, self.state)
            self.seen = 0.0
            if on:
                self.cmd = None
                if self.waiting is not None:
                    self.answer, self.waiting = {"ok": False, "err": "stopped"}, None
            self.cv.notify_all()
        return {}

    def link(self):
        return {"ok": True, "link": new_link(self.home, self.url), "minutes": CODE_TTL // 60}

    def ask(self, req, owner=True):
        if req.get("op") in ("forget", "link"):
            # Who may use the phone is the owner's to say: a seat can neither pair one nor drop it.
            if not owner:
                return {"ok": False, "err": "owner only"}
            return self.forget() if req["op"] == "forget" else self.link()
        if req.get("op") == "state":
            return {"ok": True, "paired": bool(self.state.get("token")), "connected": self.connected() and not self.state.get("stopped"),
                    "stopped": bool(self.state.get("stopped")), "model": self.state.get("model", ""),
                    "android": self.state.get("android", ""), "app": self.state.get("app", 0), "pairedAt": self.state.get("paired_at", 0),
                    "latest": self.latest, "url": self.url}
        if not self.state.get("token"):
            return {"ok": False, "err": "unpaired"}
        with self.cli:
            with self.cv:
                # A phone between two polls, or one coming back after a blip.
                if self.state.get("stopped"):
                    return {"ok": False, "err": "stopped"}
                self.cv.wait_for(self.connected, 3)
                if not self.connected():
                    return {"ok": False, "err": "offline"}
                self.seq += 1
                self.cmd, self.waiting, self.answer = dict(req, id=self.seq), self.seq, None
                self.cv.notify_all()
                self.cv.wait_for(lambda: self.answer is not None, 20)
                self.cmd = self.waiting = None
                return self.answer or {"ok": False, "err": "no answer"}


PAGE = """<!doctype html><html lang="%(lang)s" dir="%(dir)s"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<meta name=robots content=noindex><title>5dive Phone</title><style>
body{font:18px/1.45 system-ui;margin:0;background:#0b0d10;color:#f3f5f7;padding:40px 24px}
h1{font-size:30px;line-height:1.15;margin:0 0 28px}a{display:block;text-align:center;border-radius:16px;padding:20px;
font-weight:650;font-size:20px;text-decoration:none;margin:0 0 16px}.d{background:#f3f5f7;color:#0b0d10}
.c{background:#2f7cff;color:#fff}p{color:#9aa4b0;margin:0 0 28px}</style>
<h1>%(title)s</h1>%(body)s"""
WORDS = read_json(os.path.join(os.path.dirname(os.path.realpath(__file__)), "page.json"), {})


def words(accept):
    """The setup page in the phone's own language, else English."""
    for part in (accept or "").split(",")[:10]:
        lang = part.split(";")[0].strip().lower().split("-")[0]
        if lang in WORDS:
            return lang, WORDS[lang]
    return "en", WORDS["en"]


def page(accept, body):
    lang, w = words(accept)
    return (PAGE % {"lang": lang, "dir": "rtl" if lang == "ar" else "ltr", "title": html.escape(w["title"]),
                    "body": body({k: html.escape(v) for k, v in w.items()})}).encode()


class Web(BaseHTTPRequestHandler):
    phone = None
    protocol_version = "HTTP/1.1"
    timeout = 60
    server_version, sys_version = "5dive", ""

    def log_message(self, fmt, *a):   # never the request line: it can carry a setup code
        code = str(a[1]) if len(a) > 1 else ""
        sys.stderr.write("%s %s %s\n" % (time.strftime("%H:%M:%S"), self.command or "-", code if code.isdigit() else "bad request"))

    def out(self, status, body, ctype="application/json", extra=()):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        for k, v in (("Content-Type", ctype), ("Content-Length", str(len(data))), ("Cache-Control", "no-store"),
                     ("Referrer-Policy", "no-referrer"), ("Connection", "close"), *extra):
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        p = self.phone
        if self.path.startswith("/c/"):
            code = self.path[3:]
            lang = self.headers.get("Accept-Language")
            if not p.code_live(code):
                return self.out(404, page(lang, lambda w: "<p>%s</p>" % w["expired"]), "text/html; charset=utf-8")
            q = urllib.parse.urlencode({"u": p.url, "c": code})
            link = html.escape("intent://connect?%s#Intent;scheme=fivedive-phone;package=ai.fivedive.phone;end" % q)
            # Download also copies the link, so the installer's own Open button lands
            # on Connect. The second button is for a phone that did not copy it.
            # ../app.apk: the server may be answering under a path of its address.
            body = lambda w: ('<a class=d href="../app.apk" id=d>1. %s</a><p>%s</p><a class=c href="%s">2. %s</a>'
                              '<script>d.onclick=()=>{navigator.clipboard.writeText("fivedive-phone://connect?%s").catch(()=>{})}</script>'
                              % (w["download"], w["hint"], link, w["connect"], q))
            return self.out(200, page(lang, body), "text/html; charset=utf-8")
        if self.path == "/app.apk" and p.apk and os.path.isfile(p.apk):
            with open(p.apk, "rb") as f:
                return self.out(200, f.read(), "application/vnd.android.package-archive",
                                [("Content-Disposition", 'attachment; filename="5dive-phone.apk"')])
        self.out(404, {"error": "not found"})

    def do_POST(self):
        p = self.phone
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = -1
        key = p.auth(self.headers.get("Authorization") or "")
        if n < 0 or n > (MAX_BODY if key else 4096):
            return self.out(413, {"error": "too large"})
        try:
            body = json.loads(self.rfile.read(n) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
        except (ValueError, RecursionError):
            return self.out(400, {"error": "bad request"})
        if self.path == "/v1/pair":
            tok = p.pair(str(body.get("code") or ""), str(body.get("model") or ""), str(body.get("android") or ""), body.get("app"))
            return self.out(200, {"token": tok}) if tok else self.out(403, {"error": "code"})
        if not key:
            return self.out(401, {"error": "unpaired"})
        if self.path == "/v1/next":
            res = p.next(key, body)
        elif self.path == "/v1/stopped":
            res = p.stopped(key, body.get("stopped") is True)
        else:
            return self.out(404, {"error": "not found"})
        self.out(200, res) if res is not None else self.out(401, {"error": "unpaired"})


class Cli(socketserver.StreamRequestHandler):
    phone = None

    def handle(self):
        try:
            uid = struct.unpack("3i", self.request.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))[1]
            res = self.phone.ask(json.loads(self.rfile.readline()), uid in (0, os.getuid()))
        except (ValueError, AttributeError):
            res = {"ok": False, "err": "bad request"}
        self.wfile.write(json.dumps(res).encode() + b"\n")


def new_link(home, url):
    code = secrets.token_urlsafe(12)
    with codes_lock(home) as path:
        write_json(path, {sha(code): time.time() + CODE_TTL})
    return "%s/c/%s" % (url, code)


def ask(sock, op):
    """One question to a running relay, its answer on stdout as JSON."""
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(10)
    try:
        s.connect(sock)
        s.sendall(json.dumps({"op": op}).encode() + b"\n")
        res = json.loads(s.makefile("rb").readline() or b"{}")
    except (OSError, ValueError):
        res = {"ok": False, "err": "norelay"}
    print(json.dumps(res))
    sys.exit(0 if res.get("ok") else 1)


def leave_on_upgrade(me, phone):
    """The service runs from the plugin's stable link. When an update moves the link,
    stop between two commands, and systemd starts the new version."""
    was = os.path.realpath(me)
    while True:
        time.sleep(UPGRADE_LOOK)
        if os.path.realpath(me) != was and os.path.isfile(me) and phone.waiting is None:
            print("a new version is here: restarting", flush=True)
            os._exit(0)


def forget(home):
    """Through the running relay, which holds the key in memory; with none running, on disk."""
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(10)
    try:
        s.connect(os.path.join(home, "app.sock"))
    except (FileNotFoundError, ConnectionRefusedError):
        with codes_lock(home) as path:
            write_json(path, {})
        write_json(os.path.join(home, "app.json"), {})
        return
    with s:
        s.sendall(b'{"op":"forget"}\n')
        if not json.loads(s.makefile("rb").readline() or b"{}").get("ok"):
            sys.exit("the phone relay did not forget the phone")


class CliServer(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


def main(argv):
    if len(argv) < 3 or argv[1] not in ("serve", "link", "forget", "ask"):
        sys.exit(__doc__)
    if argv[1] == "ask":
        if len(argv) != 4 or argv[3] not in ("link", "forget", "state"):
            sys.exit(__doc__)
        return ask(argv[2], argv[3])
    home = argv[2]
    opt = dict(a[2:].split("=", 1) for a in argv[3:] if a.startswith("--") and "=" in a)
    os.makedirs(home, mode=0o700, exist_ok=True)
    conf = os.path.join(home, "app-relay.json")
    if argv[1] == "link":
        url = read_json(conf, {}).get("url") or sys.exit("the phone relay is not running on this seat")
        return print(new_link(home, url))
    if argv[1] == "forget":
        return forget(home)
    url = opt.get("url") or sys.exit("--url is needed")
    if not url.startswith("https://"):
        sys.exit("--url must be https://")
    write_json(conf, {"url": url.rstrip("/")})
    Web.phone = Cli.phone = Phone(home, url, opt.get("apk") or os.path.join(RELEASE, "5dive-phone.apk"), "sock" in opt)
    # --sock: the box-wide service. Its folder lets in this box's seats only, and
    # each may use the phone; linking and forgetting stay the owner's (Phone.ask).
    sock = opt.get("sock") or os.path.join(home, "app.sock")
    if os.path.exists(sock):
        os.unlink(sock)
    old = os.umask(0o117 if "sock" in opt else 0o177)
    cli = CliServer(sock, Cli)
    os.umask(old)
    threading.Thread(target=cli.serve_forever, daemon=True).start()
    threading.Thread(target=leave_on_upgrade, args=(argv[0], Cli.phone), daemon=True).start()
    web = ThreadingHTTPServer(("127.0.0.1", int(opt.get("port", "0"))), Web)
    web.daemon_threads = True
    print("relay on %s:%d for %s" % (*web.server_address[:2], url), flush=True)
    web.serve_forever()


if __name__ == "__main__":
    main(sys.argv)
