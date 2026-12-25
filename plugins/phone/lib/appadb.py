#!/usr/bin/env python3
"""`adb`, for a phone that runs the 5dive Phone app.

bin/phone drives a phone through a short list of adb calls. This answers exactly
those calls through the app instead, so the owner's approval policy, the action
log, routines and the screen reader are the SAME code on both roads. Anything
not on the list is refused: there is no shell on this road.
"""
import base64
import json
import os
import re
import shlex
import socket
import sys

HOME = os.environ.get("FIVEDIVE_PHONE_HOME") or os.path.join(os.environ.get("HOME", "/tmp"), ".5dive/phone")


def ask(op, **kw):
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(24)
    try:
        s.connect(os.environ.get("FIVEDIVE_PHONE_SOCK") or os.path.join(HOME, "app.sock"))
        s.sendall(json.dumps(dict(kw, op=op)).encode() + b"\n")
        res = json.loads(s.makefile("rb").readline() or b"{}")
    except (OSError, ValueError):
        res = {"ok": False, "err": "norelay"}
    finally:
        s.close()
    return res


def do(op, **kw):
    r = ask(op, **kw)
    if not r.get("ok"):
        sys.exit("phone app: %s" % r.get("err", "no answer"))
    return r


def shell(a):
    if a[0] == "5dive-type":
        do("type", text=base64.b64decode(a[1]).decode())
    elif a[0] == "getprop":
        r = ask("state")
        print({"ro.product.model": r.get("model", ""), "ro.build.version.release": r.get("android", "")}.get(a[1], ""))
    elif a[:2] == ["wm", "size"]:
        r = do("info")
        print("Physical size: %dx%d" % (r["w"], r["h"]))
    elif a[:2] == ["dumpsys", "power"]:
        print("mWakefulness=%s" % ("Awake" if do("info")["screen_on"] else "Asleep"))
    elif a[:2] == ["dumpsys", "window"]:
        r = do("info")
        print("mCurrentFocus=Window{0 u0 %s/}\nisKeyguardShowing=%s" % (r["app"], str(r["locked"]).lower()))
    elif a[:2] == ["dumpsys", "battery"]:
        b = do("info")["battery"]
        if 0 <= b <= 100:
            print("  level: %d" % b)
    elif a[:3] == ["pm", "list", "packages"]:
        print("\n".join("package:" + p for p in do("apps")["apps"]))
    elif a[:3] == ["cmd", "package", "resolve-activity"]:
        if a[-1] in do("apps")["apps"]:
            print("%s/launcher" % a[-1])
    elif a[:2] == ["am", "start"] and "-n" in a:
        do("open", app=a[a.index("-n") + 1].split("/")[0])
    elif a[:2] == ["am", "start"] and "-d" in a:
        do("open", url=a[a.index("-d") + 1])
    elif a[:2] == ["uiautomator", "dump"]:
        pass                                    # read by the exec-out cat that follows
    elif a[:2] == ["input", "tap"]:
        do("tap", x=int(a[2]), y=int(a[3]))
    elif a[:2] == ["input", "swipe"]:
        do("swipe", x1=int(a[2]), y1=int(a[3]), x2=int(a[4]), y2=int(a[5]), ms=int(a[6]) if len(a) > 6 else 300)
    elif a[:2] == ["input", "keyevent"]:
        keys = a[2:]
        if keys and all(k == "67" for k in keys):
            do("erase", n=len(keys))
        else:
            for k in keys:
                do("key", key=re.sub("^KEYCODE_", "", k).lower())
    else:
        sys.exit("phone app: not something the app does: %s" % " ".join(a[:2]))


def main(a):
    if a[:1] == ["-s"]:
        a = a[2:]
    if a[:1] == ["get-state"]:
        r = ask("state")
        print("device" if r.get("connected") else "stopped" if r.get("stopped") else r.get("err") or ("offline" if r.get("paired") else "unpaired"))
    elif a[:1] == ["shell"]:
        shell(shlex.split(" ".join(a[1:])))
    elif a[:2] == ["exec-out", "screencap"]:
        sys.stdout.buffer.write(base64.b64decode(do("shot")["png"]))
    elif a[:2] == ["exec-out", "cat"]:
        sys.stdout.write(do("ui")["xml"])
    elif a[:1] in (["connect"], ["disconnect"]):
        pass
    else:
        sys.exit("phone app: not something the app does: %s" % " ".join(a[:2]))


if __name__ == "__main__":
    main(sys.argv[1:])
