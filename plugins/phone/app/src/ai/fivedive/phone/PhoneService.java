package ai.fivedive.phone;

import android.accessibilityservice.AccessibilityService;
import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.BatteryManager;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityEvent;
import java.util.concurrent.Executor;
import org.json.JSONObject;

/**
 * The one switch. Android starts this when the owner turns it on, and again after
 * every restart, so the line to the server comes back without anyone touching the phone.
 */
public final class PhoneService extends AccessibilityService {
    static volatile PhoneService on;
    final Handler handler = new Handler(Looper.getMainLooper());
    final Executor main = handler::post;
    final Hands hands = new Hands(this);
    Sign sign;
    volatile long lastChange;
    Rule rule;
    /** The 5dive app is a web page inside the phone's browser: only the window it opened from says whose it is. */
    volatile boolean ownersApp;
    private Link link;
    private PowerManager.WakeLock awake;
    private final Runnable quiet = () -> { if (link != null && sign != null) sign.show(false); };
    private final ConnectivityManager.NetworkCallback net = new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network n) { Link l = link; if (l != null) l.poke(); }
    };

    @Override protected void onServiceConnected() {
        sign = new Sign(this);
        try (java.io.InputStream in = getResources().openRawResource(R.raw.owner)) { rule = new Rule(in); } catch (java.io.IOException e) { rule = null; }
        awake = ((PowerManager) getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "5dive:link");
        awake.setReferenceCounted(false);
        ((ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE)).registerDefaultNetworkCallback(net);
        on = this;
        start();
        if (MainActivity.sentToSwitch) {   // the owner just turned it on: show them it worked
            MainActivity.sentToSwitch = false;
            startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
    }

    /** Main thread. Connect, unless the owner said Stop or no server is known yet. */
    void start() {
        end();
        if (Store.stopped(this) || Store.token(this).isEmpty()) { MainActivity.refresh(); return; }
        link = new Link(this);
        link.start();
        sign.show(false);
        MainActivity.refresh();
    }

    private void end() {
        if (link != null) { link.end(); link = null; }
        handler.removeCallbacks(quiet);
        if (sign != null) sign.hide();
        if (awake != null && awake.isHeld()) awake.release();
    }

    /** The owner's Stop: remembered first, then the line is cut, then the server is told. */
    void stop() {
        Store.stopped(this, true);
        end();
        log(getString(R.string.log_stop));
        String url = Store.url(this), token = Store.token(this);
        new Thread(() -> {
            try { Net.post(url + "/v1/stopped", token, new JSONObject().put("stopped", true), 8000, null); } catch (Exception e) { /* it sees the line drop */ }
        }).start();
        MainActivity.refresh();
    }

    void busy() { main.execute(() -> { if (link == null) return; handler.removeCallbacks(quiet); sign.show(true); handler.postDelayed(quiet, 20000); }); }
    void changed() { main.execute(() -> { if (Store.token(this).isEmpty() && link != null) end(); MainActivity.refresh(); }); }
    void log(String line) { Store.log(this, line); MainActivity.refresh(); }

    /** On a charger the line stays up with the screen off; on battery the phone may sleep. */
    void holdAwakeWhilePlugged() {
        boolean plugged = ((BatteryManager) getSystemService(Context.BATTERY_SERVICE)).isCharging();
        if (plugged) awake.acquire(60000); else if (awake.isHeld()) awake.release();
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent e) {
        if (e.getPackageName() == null || !getPackageName().contentEquals(e.getPackageName())) lastChange = SystemClock.uptimeMillis();
        if (e.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && e.getPackageName() != null && rule != null) whose(e.getPackageName().toString(), String.valueOf(e.getClassName()));
    }
    private void whose(String pkg, String cls) {
        if (rule.app(pkg)) ownersApp = true;
        else if (rule.among(pkg, "browser")) { if (cls.contains("TabbedActivity") || cls.contains("LauncherActivity")) ownersApp = false; }
        else if (cls.endsWith("Activity") || cls.contains("auncher")) ownersApp = false;     // a dialog or the keyboard over it changes nothing
    }
    @Override public void onInterrupt() { }
    @Override public void onDestroy() {
        on = null;
        end();
        try { ((ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE)).unregisterNetworkCallback(net); } catch (RuntimeException e) { /* never registered */ }
        MainActivity.refresh();
        super.onDestroy();
    }
}
