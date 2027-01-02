#!/usr/bin/env python3
"""What on the phone is the owner's alone (DIVE-11757): the 5dive app, our signed-in
pages, and an answer in a chat or a notification: an Approve / Decline / Allow button,
a button under a message, a message that names a task's number or says "approve all" and
the like, a yes to a permission request, a reply to an ask.
An AI employee that could send those would be giving itself the owner's yes.

No policy and no approval turns this off, so nothing here reads one. The app on the
phone holds the same rule (app/src/.../Rule.java, the same list, app/res/raw/owner.txt).

  owner.py open <app or url>            may a step open this?
  owner.py screen <dump.xml> [<app>]    may this screen be used? <app> owns the task in front
  owner.py tap <dump.xml> <x> <y> [<x2> <y2>]   may this point be touched?
  owner.py enter <dump.xml>             may Enter be pressed on what is chosen?
  owner.py type <dump.xml> <text>       may this be typed here?

Exit 0: yes. Exit 3: no, and the reason is printed. Standard library only.
"""
import hashlib
import os
import re
import sys
import unicodedata
import xml.etree.ElementTree as ET

LIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../app/res/raw/owner.txt")
R = {}
with open(LIST, encoding="utf-8") as f:
    for line in f:
        kind, _, value = line.strip().partition(" ")
        if value and not kind.startswith("#"):
            R.setdefault(kind, []).append(value)

APP_OPEN = "the 5dive app is the owner's to open"
APP_HERE = "the 5dive app is on the screen, and only the owner uses it: press home first"
PAGE_OPEN = "that 5dive page is the owner's to open"
PAGE_HERE = "a 5dive page is on the screen, and only the owner uses it: press home first"
NOTE_TAP = "a 5dive notification is the owner's to tap"
ANSWER = "only the owner taps Approve, Decline or Allow here"
BUTTON = "only the owner presses a button under a message here"
TASK = "only the owner answers a task in a chat: clear the text box, or press home"
CODE = "only the owner answers a permission request in a chat. If this is not one, end it with a full stop"
UNREAD = ("this page's address cannot be read, so a signed-in 5dive page here may not be recognised. "
          "If this is one, press home: it is the owner's. Approve, Decline and Allow are refused here")
BOUNDS = re.compile(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]")


def among(pkg, kind):
    """An entry ending in a dot is a family of apps, any other is one app and its variants."""
    return any(pkg.startswith(v) if v.endswith(".") else pkg == v or pkg.startswith(v + ".") for v in R[kind])


def words(text):
    text = unicodedata.normalize("NFC", text or "").lower()
    return " ".join(re.findall(r"[^\W_]+", text))


def is_yes(text):
    w = words(text)
    return bool(w) and len(w.split()) <= 6 and any(
        w == p or w.startswith(p + " ") or (p[0] >= "\u3000" and w.startswith(p)) for p in R["yes"])


TASKS = "(?:%s)" % "|".join(R["task"])
SAID = re.compile("%s ?[0-9]|(?:%s)$" % (TASKS, "|".join(s.replace("#", "(?:%s ?)?[0-9]+" % TASKS) for s in R["say"])))
NAMED = re.compile(TASKS + "-[0-9]", re.I)
ASKED = re.compile(r"[\s\ufeff]*(?:%s)[\s\ufeff]+[a-km-z]{5}[\s\ufeff]*" % "|".join(R["code"]), re.I)


def sent(text):
    """A text as it is, and as a chat app sends it: without the marks that only style it (**bold**)."""
    # Telegram drops these characters from a message; the rest of them cannot be seen.
    text = re.sub("[\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\u030a\u0333\u033f]", "", text or "")
    return text, re.sub("[*_~|`]", "", re.sub(r"\[([^\[\]]*)\]\([^()]*\)", r"\1", text))


def task(text):
    """A line that starts with a task's number, or a whole one from the list ("approve all"): sent to a bot, it answers a task."""
    return any(SAID.match(words(part)) for t in sent(text) for part in [t] + t.splitlines())


def answer(text):
    """Why this may not be sent to a chat, or "". A task's number anywhere counts: the message can be shown as the owner's answer to it."""
    if task(text) or any(NAMED.search(t) for t in sent(text)):
        return TASK
    return CODE if any(ASKED.fullmatch(part) for t in sent(text) for part in [t] + t.splitlines()) else ""


def ask(text):
    """The first line of an ask, as the bot writes it: [DIVE-12]."""
    return bool(re.search(r"\[(?:%s)-[0-9]+\]" % "|".join(R["task"]), text or "", re.I))


def split_address(text):
    """("my.5dive.ai", "/x") from what an address bar shows or a link holds; ("", "") when it is not an address."""
    t = re.sub(r"[\u200e\u200f\u202a-\u202e\u2066-\u2069]", "", text or "").strip().lower()
    t = re.sub(r"^[a-z][a-z0-9+.-]*:/+", "", t.replace("\\", "/"))
    m = re.match(r"^([^/?#]*)(.*)$", t, re.S)
    host = re.sub(r":\d*$", "", m.group(1).rsplit("@", 1)[-1]).rstrip(".")
    if not re.match(r"^[^\s.]+(\.[^\s.]+)+$", host):
        return "", ""
    return host[4:] if host.startswith("www.") else host, m.group(2)


def ours(text):
    host, path = split_address(text)
    if not host:
        return False
    if host in R["host"] or hashlib.sha256(host.encode()).hexdigest() in R["hash"]:
        return True
    return any(host == p.partition("/")[0] and re.match("/+%s(?![a-z0-9_-])" % re.escape(p.partition("/")[2]), path) for p in R["path"])


def vague(text):
    """A bar that shows only the name of a host whose signed-in part is a path."""
    host, path = split_address(text)
    return path in ("", "/") and any(host == p.partition("/")[0] for p in R["path"])


class Node:
    def __init__(self, e):
        g = e.get
        self.pkg, self.cls, self.id = g("package") or "", g("class") or "", (g("resource-id") or "").rsplit("/", 1)[-1]
        self.text, self.desc, self.link = g("text") or "", g("content-desc") or "", ""
        self.click = g("clickable") == "true"
        self.focus = g("focused") == "true"
        self.edit = "EditText" in self.cls or "AutoComplete" in self.cls
        m = BOUNDS.match(g("bounds") or "")
        self.box = [int(v) for v in m.groups()] if m else [0, 0, 0, 0]
        self.kids = [Node(c) for c in e if c.tag == "node"]

    def all(self):
        yield self
        for k in self.kids:
            yield from k.all()

    def holds(self, x, y):
        return self.box[0] <= x < self.box[2] and self.box[1] <= y < self.box[3]


def named(n):
    return any(words(t) in R["name"] or ours(t) for t in (n.text, n.desc) if t)


def screen(roots, front=""):
    """(why not, or "", and whether an address could not be read)"""
    if front in R["app"]:
        return APP_HERE, False
    unread = False
    for root in roots:
        nodes = list(root.all())
        if any(n.pkg in R["app"] for n in nodes):
            return APP_HERE, False
        bars = [n for n in nodes if n.id in R["bar"]]
        if any(ours(n.text) for n in bars):
            return PAGE_HERE, False
        # A bar being typed in shows what is typed, not the page behind it.
        read = any(split_address(n.text)[0] and not n.focus for n in bars)
        webs = [n for n in nodes if n.cls == "android.webkit.WebView"]
        if not read:
            # No address: the page's own title, or its links back to itself, tell.
            if any(re.search(r"(?<![\w.])5dive(?![\w.])", n.text + " " + n.desc, re.I) for n in webs):
                return PAGE_HERE, False
            if any(ours(n.link) for w in webs for n in w.all()):
                return PAGE_HERE, False
        if among(root.pkg, "browser") and (any(vague(n.text) for n in bars) or not read) and (webs or bars):
            unread = True
        elif webs and not read and among(root.pkg, "chat"):
            unread = True
    return "", unread


def answers_here(root):
    if among(root.pkg, "chat") or among(root.pkg, "shade"):
        return True
    if among(root.pkg, "browser"):
        return screen([root])[1] or any(split_address(n.text)[0] in R["chatsite"] for n in root.all() if n.id in R["bar"])
    return False


def boxes(root):
    """The text boxes, without a browser's address."""
    return [n for n in root.all() if n.edit and n.id not in R["bar"]]


def replying(root, box):
    """An ask is quoted in the line right over the text box: what is sent next answers it."""
    high = box.box[3] - box.box[1]
    return any(ask(n.text + " " + n.desc) and n.box[3] - n.box[1] <= high and box.box[1] - 3 * high <= n.box[1] and n.box[3] <= box.box[3]
               for n in root.all() if not n.edit)


def draft(roots):
    """Why what a text box on the screen holds, ready to send, is the owner's to send, or ""."""
    return next(filter(None, (answer(b.text) or (TASK if words(b.text) and replying(r, b) else "")
                              for r in roots if answers_here(r) for b in boxes(r))), "")


def under_message(under):
    """A button that is part of a control with words of its own: a message and its buttons."""
    return any(n.cls.endswith("Button") and any(m is not n and words(m.text + " " + m.desc) and m.cls != "android.webkit.WebView"
               and any(k is n for k in m.all()) for m in under) for n in under)


def path_to(root, x, y):
    """Every control under a point, outermost first."""
    out = [root] if root.holds(x, y) else []
    for k in root.kids:
        out += path_to(k, x, y)
    return out


def tap(roots, x, y):
    """roots: the windows, topmost first."""
    root = next((r for r in roots if r.holds(x, y)), None)
    if root is None:
        return ""
    under = path_to(root, x, y)
    if among(root.pkg, "shade"):
        for n in under:
            if n.id in R["row"] and any(named(m) for m in n.all()):
                return NOTE_TAP
            if n.id in R["row"] and any(ask(m.text + " " + m.desc) for m in n.all()) and any(m.cls.endswith("Button") for m in under):
                return BUTTON
    # The app's own icon, on the home screen or among the recent apps.
    if re.search(r"launcher|\.home|quickstep|trebuchet", root.pkg) or among(root.pkg, "shade"):
        if any(words(t) in R["name"] for n in under for t in (n.text, n.desc)):
            return APP_OPEN
    # The keyboard's own Send is in another window than the text.
    why = draft(roots)
    if why and not any(n.edit for n in under):
        return why
    if not answers_here(root):
        return ""
    if any(is_yes(n.text) or is_yes(n.desc) for n in under if not n.edit):
        return ANSWER
    hit = min((n for n in under if n.click and not n.edit), default=None,
              key=lambda n: (n.box[2] - n.box[0]) * (n.box[3] - n.box[1]))
    # A button whose words sit in a part of it; a message that holds buttons is not one.
    if hit and not any(n.click for n in hit.all() if n is not hit) and is_yes(" ".join(t for n in hit.all() if n is not hit for t in (n.text or n.desc,) if t)):
        return ANSWER
    if any(task(n.text) or task(n.desc) for n in under if not n.edit):
        return TASK
    if among(root.pkg, "chat") and under_message(under):
        return BUTTON
    if among(root.pkg, "browser") and any(ask(n.text + " " + n.desc) for n in root.all()) \
            and any(n.cls.endswith("Button") and words(n.text + " " + n.desc) for n in under):
        return BUTTON
    return ""


def swipe(roots, x, y, x2, y2):
    """A drag that stays on one button still presses it."""
    a, b = tap(roots, x, y), tap(roots, x2, y2)
    if not a or not b:
        return ""
    return a if a not in (BUTTON, TASK, CODE) or pressed(roots, x, y) is pressed(roots, x2, y2) else ""


def pressed(roots, x, y):
    """The smallest control under a point, or None."""
    root = next((r for r in roots if r.holds(x, y)), None)
    return min((n for n in (path_to(root, x, y) if root else []) if n.click), default=None,
               key=lambda n: (n.box[2] - n.box[0]) * (n.box[3] - n.box[1]))


def typing(roots, text):
    for root in roots:
        if answers_here(root):
            why = answer(text)
            for b in boxes(root):
                why = why or answer(b.text + text) or answer(text + b.text) or (TASK if replying(root, b) else "")
            if why:
                return why
    return ""


def enter(roots):
    why = draft(roots)
    if why:
        return why
    for root in roots:
        for n in root.all():
            if n.focus and not n.edit:
                x, y = (n.box[0] + n.box[2]) // 2, (n.box[1] + n.box[3]) // 2
                why = tap([root], x, y)
                if why:
                    return why
    return ""


def may_open(what):
    if what in R["app"]:
        return APP_OPEN
    if re.match(r"^(android-app|intent|market)\b", what, re.I) and any(a in what for a in R["app"]):
        return APP_OPEN
    # A link inside a link counts: a page that only sends the phone on to ours.
    from urllib.parse import unquote
    seen = unquote(unquote(what))
    if ours(what) or any(ours(m) for m in re.findall(r"(?=(https?:/+[^\s&\"'<>]+))", seen, re.I)):
        return PAGE_OPEN
    return ""


def load(path):
    try:
        return [Node(e) for e in ET.parse(path).getroot() if e.tag == "node"]
    except (ET.ParseError, OSError):
        return []


def main(a):
    if len(a) == 2 and a[0] == "open":
        why = may_open(a[1])
    elif len(a) in (2, 3) and a[0] == "screen":
        why = screen(load(a[1]), a[2] if len(a) == 3 else "")[0]
    elif len(a) == 4 and a[0] == "tap":
        why = tap(load(a[1]), int(a[2]), int(a[3]))
    elif len(a) == 6 and a[0] == "tap":
        why = swipe(load(a[1]), *map(int, a[2:]))
    elif len(a) == 2 and a[0] == "enter":
        why = enter(load(a[1]))
    elif len(a) == 3 and a[0] == "type":
        why = typing(load(a[1]), a[2])
    else:
        sys.exit(__doc__)
    if why:
        print(why)
        sys.exit(3)


if __name__ == "__main__":
    main(sys.argv[1:])
