package ai.fivedive.phone;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Path;
import android.graphics.Point;
import android.graphics.Rect;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;
import android.view.Display;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.TreeSet;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/** Everything the app can do on the phone. There is nothing else: no shell, no files. */
final class Hands {
    private final PhoneService s;
    Hands(PhoneService s) { this.s = s; }

    static final class No extends Exception { No(String m) { super(m); } }

    JSONObject run(JSONObject cmd) {
        JSONObject r = new JSONObject();
        try {
            r.put("id", cmd.getLong("id"));
            String op = cmd.getString("op");
            boolean reads = op.equals("info") || op.equals("apps") || op.equals("ui") || op.equals("shot");
            if (!op.equals("info") && !op.equals("apps")) s.busy();
            if (!reads) mine(cmd);
            if (Store.stopped(s)) throw new No("stopped");
            boolean dark = op.equals("info") || op.equals("apps") || wakes(cmd);
            if (!dark && !lit(0)) throw new No("the screen is off");
            if (op.equals("ui")) settle();
            owners(cmd);
            switch (op) {
                case "info": info(r); break;
                case "apps": r.put("apps", new JSONArray(apps())); break;
                case "ui": r.put("xml", ui()); owners(cmd); s.log(s.getString(R.string.log_saw, name(pkg()))); break;
                case "shot": { String png = shot(); owners(cmd); r.put("png", png); } s.log(s.getString(R.string.log_shot, name(pkg()))); break;
                case "open": open(cmd); break;
                case "tap": swipe(cmd.getInt("x"), cmd.getInt("y"), cmd.getInt("x"), cmd.getInt("y"), 60); s.log(s.getString(R.string.log_tapped, name(pkg()))); break;
                case "swipe": swipe(cmd.getInt("x1"), cmd.getInt("y1"), cmd.getInt("x2"), cmd.getInt("y2"), Math.max(50, Math.min(5000, cmd.optInt("ms", 300)))); s.log(s.getString(R.string.log_swiped, name(pkg()))); break;
                case "type": type(cmd.getString("text")); s.log(s.getString(R.string.log_typed, name(pkg()))); break;
                case "erase": erase(cmd.getInt("n")); break;
                case "key": key(cmd.getString("key")); break;
                default: throw new No("unknown step " + op);
            }
            r.put("ok", true);
        } catch (No e) {
            put(r, e.getMessage());
        } catch (Exception e) {
            put(r, e.getClass().getSimpleName() + ": " + e.getMessage());
        }
        return r;
    }

    private static void put(JSONObject r, String err) { try { r.put("ok", false).put("err", err); } catch (Exception e) { /* never */ } }

    /** This app's own screen is the owner's: nobody else presses Start again. */
    private void mine(JSONObject cmd) throws Exception {
        String op = cmd.getString("op"), k = cmd.optString("key");
        if (s.getPackageName().equals(cmd.optString("app"))) throw new No("5dive Phone is the owner's to open");
        boolean leaves = op.equals("open") || (op.equals("key") && (k.equals("home") || k.equals("3") || k.equals("4") || wakes(cmd)));
        if (!leaves && s.getPackageName().equals(pkg())) throw new No("5dive Phone is on the screen, and only the owner uses it: press home first");
    }

    /**
     * The 5dive app, our signed-in pages and an answer in a chat are the owner's (Rule.java). This is asked here,
     * on the phone, whatever the server says, and there is nothing to send that turns it off.
     */
    private void owners(JSONObject cmd) throws Exception {
        Rule rule = s.rule;
        if (rule == null) throw new No("the app could not read its list of what is the owner's");
        String op = cmd.getString("op"), k = cmd.optString("key"), why = "";
        if (op.equals("info") || op.equals("apps") || wakes(cmd)) return;
        if (op.equals("open")) why = rule.open(cmd.optString("app").isEmpty() ? cmd.optString("url") : cmd.optString("app"));
        else if (!op.equals("key") || !(k.equals("home") || k.equals("3") || k.equals("4"))) {   // leaving is always allowed
            List<Rule.Node> on = windows();
            why = rule.screen(on, s.ownersApp ? rule.of("app").get(0) : "");
            if (why.isEmpty() && op.equals("tap")) why = rule.tap(on, cmd.getInt("x"), cmd.getInt("y"));
            if (why.isEmpty() && op.equals("swipe")) why = rule.swipe(on, cmd.getInt("x1"), cmd.getInt("y1"), cmd.getInt("x2"), cmd.getInt("y2"));
            if (why.isEmpty() && op.equals("key") && k.equals("66")) why = rule.enter(on);
            if (why.isEmpty() && op.equals("type")) why = rule.type(on, cmd.getString("text"));
        }
        if (!why.isEmpty()) { s.log(s.getString(R.string.log_owner)); throw new No(why); }
    }

    /** Every window on the screen, topmost first, without this app's own sign. */
    private List<Rule.Node> windows() {
        List<Rule.Node> out = new ArrayList<>();
        for (AccessibilityWindowInfo w : s.getWindows()) {
            AccessibilityNodeInfo n = w.getType() == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY ? null : w.getRoot();
            if (n != null) out.add(node(n, 0));
        }
        if (out.isEmpty()) { AccessibilityNodeInfo n = root(); if (n != null) out.add(node(n, 0)); }
        return out;
    }
    private static Rule.Node node(AccessibilityNodeInfo n, int depth) {
        Rule.Node o = new Rule.Node();
        Rect r = new Rect();
        n.getBoundsInScreen(r);
        o.l = r.left; o.t = r.top; o.r = r.right; o.b = r.bottom;
        o.pkg = str(n.getPackageName()); o.cls = str(n.getClassName()); o.text = n.isShowingHintText() ? "" : str(n.getText()); o.desc = str(n.getContentDescription());
        String id = str(n.getViewIdResourceName());
        o.id = id.substring(id.lastIndexOf('/') + 1);
        o.link = str(n.getExtras().getCharSequence("AccessibilityNodeInfo.targetUrl"));   // where a link on a web page goes
        o.click = n.isClickable(); o.focus = n.isFocused(); o.edit = n.isEditable();
        for (int i = 0; i < n.getChildCount() && depth < 80; i++) {
            AccessibilityNodeInfo c = n.getChild(i);
            if (c != null && c.isVisibleToUser()) o.kids.add(node(c, depth + 1));
        }
        return o;
    }
    private static String str(CharSequence c) { return c == null ? "" : c.toString(); }

    private static boolean wakes(JSONObject cmd) { String k = cmd.optString("key"); return cmd.optString("op").equals("key") && (k.equals("wakeup") || k.equals("224")); }

    /** Is the screen on, now or within `ms`? */
    private boolean lit(long ms) {
        PowerManager p = (PowerManager) s.getSystemService(Context.POWER_SERVICE);
        for (long end = SystemClock.uptimeMillis() + ms; !p.isInteractive(); SystemClock.sleep(100)) if (SystemClock.uptimeMillis() >= end) return false;
        return true;
    }

    /** Two ways, because some phones refuse the first. The answer is what the screen did, not what was asked of it. */
    @SuppressWarnings("deprecation")
    private void wake() throws No {
        if (lit(0)) return;
        ((PowerManager) s.getSystemService(Context.POWER_SERVICE)).newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE, "5dive:wake").acquire(15000);
        if (lit(1500)) { Log.i("5dive", "screen on: wake lock"); return; }
        Wake.up = true;
        s.startActivity(new Intent(s, Wake.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION));
        boolean on = lit(2500);
        for (int i = 0; i < 20 && Wake.up; i++) SystemClock.sleep(100);      // our page is gone before the next step
        Wake.up = false;
        if (!on) throw new No("the screen did not turn on" + (Store.notes(s) ? "" : ": notifications are off"));
        Log.i("5dive", "screen on: page");
    }

    /**
     * The screen for the reader. Android 14 and newer keeps its own questions to the owner (may this app
     * see your contacts?) from an app like this one: it hands over an empty screen. That is said, not guessed around.
     */
    private String ui() {
        AccessibilityNodeInfo n = root();
        String x = Screen.xml(n), who = n == null || n.getPackageName() == null ? "" : n.getPackageName().toString();
        boolean asks = who.isEmpty() || who.endsWith(".permissioncontroller") || who.endsWith(".packageinstaller");
        boolean empty = !WORDS.matcher(x).find();
        boolean locked = ((KeyguardManager) s.getSystemService(Context.KEYGUARD_SERVICE)).isKeyguardLocked();
        return asks && empty && !locked ? x.replaceFirst("<hierarchy", "<hierarchy hidden=\"true\"") : x;
    }
    private static final Pattern WORDS = Pattern.compile(" (?:text|content-desc)=\"[^\"]");

    private AccessibilityNodeInfo root() {
        for (int i = 0; i < 8; i++) {
            AccessibilityNodeInfo n = s.getRootInActiveWindow();
            if (n != null) return n;
            SystemClock.sleep(150);
        }
        return null;
    }
    String pkg() { AccessibilityNodeInfo n = root(); return n == null || n.getPackageName() == null ? "" : n.getPackageName().toString(); }
    private String name(String pkg) {
        try { return s.getPackageManager().getApplicationLabel(s.getPackageManager().getApplicationInfo(pkg, 0)).toString(); }
        catch (Exception e) { return pkg.isEmpty() ? s.getString(R.string.the_screen) : pkg; }
    }

    /** Wait until the screen has been still for a moment, at most two seconds. */
    private void settle() {
        long end = SystemClock.uptimeMillis() + 2000;
        while (SystemClock.uptimeMillis() < end && SystemClock.uptimeMillis() - s.lastChange < 300) SystemClock.sleep(60);
    }

    private void info(JSONObject r) throws Exception {
        Point p = new Point();
        ((WindowManager) s.getSystemService(Context.WINDOW_SERVICE)).getDefaultDisplay().getRealSize(p);
        r.put("w", p.x).put("h", p.y).put("app", pkg());
        r.put("screen_on", ((PowerManager) s.getSystemService(Context.POWER_SERVICE)).isInteractive());
        r.put("locked", ((KeyguardManager) s.getSystemService(Context.KEYGUARD_SERVICE)).isKeyguardLocked());
        r.put("battery", ((BatteryManager) s.getSystemService(Context.BATTERY_SERVICE)).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY));
    }

    private TreeSet<String> apps() {
        TreeSet<String> t = new TreeSet<>();
        for (ResolveInfo i : s.getPackageManager().queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0))
            t.add(i.activityInfo.packageName);
        t.remove(s.getPackageName());
        if (s.rule != null) t.removeAll(s.rule.of("app"));
        return t;
    }

    private void open(JSONObject cmd) throws Exception {
        Intent i;
        String app = cmd.optString("app");
        if (!app.isEmpty()) {
            i = s.getPackageManager().getLaunchIntentForPackage(app);
            if (i == null) throw new No(app + " is not on this phone");
        } else {
            i = new Intent(Intent.ACTION_VIEW, Uri.parse(cmd.getString("url")));
            if ("fivedive-phone".equalsIgnoreCase(i.getScheme()) || "intent".equalsIgnoreCase(i.getScheme())) throw new No("not a link to open");
        }
        s.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        s.log(app.isEmpty() ? s.getString(R.string.log_link) : s.getString(R.string.log_opened, name(app)));
    }

    private void swipe(int x1, int y1, int x2, int y2, int ms) throws Exception {
        Path p = new Path();
        p.moveTo(x1, y1);
        if (x1 != x2 || y1 != y2) p.lineTo(x2, y2);
        boolean under = s.sign.covers(x1, y1);
        if (under) { s.sign.touchable(false); SystemClock.sleep(80); }   // the sign never takes the agent's tap
        try {
            if (Store.stopped(s)) throw new No("stopped");
            CountDownLatch done = new CountDownLatch(1);
            boolean[] ok = {false};
            GestureDescription g = new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(p, 0, ms)).build();
            s.dispatchGesture(g, new AccessibilityService.GestureResultCallback() {
                @Override public void onCompleted(GestureDescription d) { ok[0] = true; done.countDown(); }
                @Override public void onCancelled(GestureDescription d) { done.countDown(); }
            }, s.handler);
            if (!done.await(ms + 3000L, TimeUnit.MILLISECONDS) || !ok[0]) throw new No("the phone did not take the touch");
        } finally {
            if (under) s.sign.touchable(true);
        }
        s.lastChange = SystemClock.uptimeMillis();
    }

    private AccessibilityNodeInfo box() throws No {
        AccessibilityNodeInfo n = s.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (n == null || !n.isEditable()) throw new No("no text box is chosen: tap one first");
        return n;
    }
    private void set(AccessibilityNodeInfo n, CharSequence t) throws No {
        Bundle b = new Bundle();
        b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, t);
        if (!n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b)) throw new No("the text box did not take the text");
    }
    private void type(String text) throws No {
        box();
        for (int i = 0; i < 6 && Build.VERSION.SDK_INT >= 33; i++) { if (Editor.type(s, text)) return; SystemClock.sleep(100); }
        AccessibilityNodeInfo n = box();
        String had = n.isShowingHintText() || n.getText() == null || n.isPassword() ? "" : n.getText().toString();
        set(n, had + text);
    }
    private void erase(int count) throws No {
        if (Build.VERSION.SDK_INT >= 33 && Editor.erase(s, count)) return;
        set(box(), "");
    }

    @SuppressWarnings("deprecation")
    private void key(String k) throws No {
        int g = 0, code = 0;
        switch (k) {
            case "3": case "home": g = AccessibilityService.GLOBAL_ACTION_HOME; break;
            case "4": g = AccessibilityService.GLOBAL_ACTION_BACK; break;
            case "187": g = AccessibilityService.GLOBAL_ACTION_RECENTS; break;
            case "66":
                if (Build.VERSION.SDK_INT >= 33 && Editor.key(s, KeyEvent.KEYCODE_ENTER)) return;
                if (box().performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId())) return;
                throw new No("Enter did nothing here");
            case "move_end": return;                                      // erase works on both sides of the cursor
            case "61": code = KeyEvent.KEYCODE_TAB; break;
            case "19": case "20": case "21": case "22": code = Integer.parseInt(k); break;
            case "224": case "wakeup": wake(); return;
            case "82": case "menu": {                                     // a swipe-only lock opens on a swipe up
                Point p = new Point();
                ((WindowManager) s.getSystemService(Context.WINDOW_SERVICE)).getDefaultDisplay().getRealSize(p);
                try { swipe(p.x / 2, p.y * 4 / 5, p.x / 2, p.y / 5, 250); } catch (No e) { throw e; } catch (Exception e) { throw new No("could not swipe"); }
                return;
            }
            default: throw new No("the phone app has no key " + k);
        }
        if (g != 0) { if (!s.performGlobalAction(g)) throw new No("the phone refused that key"); s.lastChange = SystemClock.uptimeMillis(); return; }
        if (Build.VERSION.SDK_INT < 33 || !Editor.key(s, code)) throw new No("that key needs a chosen text box");
    }

    private String shot() throws Exception {
        String[] out = {null}; int[] err = {0};
        for (int t = 0; t < 4; t++) {
            CountDownLatch done = new CountDownLatch(1);
            s.takeScreenshot(Display.DEFAULT_DISPLAY, Runnable::run, new AccessibilityService.TakeScreenshotCallback() {
                @Override public void onSuccess(AccessibilityService.ScreenshotResult r) {
                    try (android.hardware.HardwareBuffer h = r.getHardwareBuffer()) {
                        Bitmap b = Bitmap.wrapHardwareBuffer(h, r.getColorSpace()).copy(Bitmap.Config.ARGB_8888, false);
                        ByteArrayOutputStream o = new ByteArrayOutputStream();
                        b.compress(Bitmap.CompressFormat.PNG, 100, o);
                        out[0] = Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP);
                    } catch (RuntimeException e) { err[0] = -1; }
                    done.countDown();
                }
                @Override public void onFailure(int e) { err[0] = e; done.countDown(); }
            });
            done.await(6, TimeUnit.SECONDS);
            if (out[0] != null) return out[0];
            SystemClock.sleep(400);                                       // Android allows about three a second
        }
        throw new No("no picture of this screen (" + err[0] + ")");
    }
}
