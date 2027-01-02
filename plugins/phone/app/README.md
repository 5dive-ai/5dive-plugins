# 5dive Phone, the Android app

The owner scans a code, installs one file and turns on one switch. No Tailscale, no developer mode,
and the phone comes back by itself after a restart. The other way to connect a phone, with no app of
ours on it, is in the [main README](../../README.md).

## What is here

- `src/`: plain Java, no libraries. `PhoneService` is the accessibility service, which Android starts
  again after every restart. `Link` asks the server for the next command over HTTPS. `Hands` is
  everything the app can do. `Sign` is the in-use sign with Stop on it.
- `../lib/relay.py`: the server half. It listens on 127.0.0.1 only, behind the server's own HTTPS.
- `../lib/appadb.py`: answers the calls `bin/phone` makes, so the owner's approvals, the log and
  routines are the same code as with a phone connected today's way.

## Build it

You need a JDK (11 or newer) and the Android SDK with `build-tools;35.0.0` and `platforms;android-35`.
Make your own signing key first, and keep it out of the repo:

```sh
export ANDROID_HOME=~/android-sdk
export KS_PASS='<a password>'
keytool -genkeypair -keystore ~/my-phone.jks -storepass:env KS_PASS -alias phone \
  -keyalg RSA -keysize 2048 -validity 10000 -dname CN=phone
bash phone/app/build.sh ~/5dive-phone.apk ~/my-phone.jks
```

Your build is signed with your key, so Android will not install it over ours. `test <ca.pem>` also
trusts your own test certificate: never give that build to anyone.

`release/` holds the build every server hands out, and `release.json` names its version and hash. An
app can only be updated by one signed with the same key.

## Turn it on

```sh
sudo 5dive phone app on       # a service of its own, behind the server's own HTTPS
sudo 5dive phone app link     # a one-time link: open it on the phone
5dive phone app status
sudo 5dive phone app off      # the phone's key stops working at once
```

Turn it off before you remove the plugin: removing the plugin does not take the service away.

The server half has its own test, with a pretend phone: `python3 tests/phone_app_unit.py`,
and so does the switch: `python3 tests/phone_control_unit.py`.

## What it keeps to

- It is off until the owner turns it on, on the phone.
- It asks for notifications only because some phones (Samsung) will not let it turn the screen on without
  them. It sends none.
- A setup link works once, for 30 minutes, and a new one ends the one before it. Opening a link only
  asks: the owner reads which server it is and taps Connect. On a connected phone it names both servers.
- One phone at a time. Pairing another one ends the first.
- Only the owner can connect a phone or drop it. Every AI employee on the server can use it.
- Stop works at once and survives a restart. Only the owner can start it again: the AI employee cannot
  open or tap this app.
- The 5dive app, our signed-in pages and an answer in a chat (a button under a message, a task or a permission request answered in words) are the owner's: `Rule.java` refuses them on the
  phone, whatever the server sends. Nothing the server can send turns that off.
- A command is handed to the phone once and never repeated.
