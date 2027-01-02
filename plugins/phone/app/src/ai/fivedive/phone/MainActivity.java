package ai.fivedive.phone;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;

/** One screen, one thing to do on it. */
public final class MainActivity extends Activity {
    private static MainActivity now;
    private String askUrl, askCode, problem;
    private boolean pairing;
    static boolean sentToSwitch;

    static void refresh() { MainActivity a = now; if (a != null) a.runOnUiThread(a::draw); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        // Without a channel Android greys out the switch the owner would need.
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel("use", getString(R.string.app), NotificationManager.IMPORTANCE_LOW));
        if (b == null) take(getIntent());
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); take(i); draw(); }
    @Override protected void onResume() { super.onResume(); now = this; draw(); askNotes(false); }
    @Override protected void onPause() { now = null; super.onPause(); }

    /** Opened straight from the installer: the page left its link on the clipboard. Android lets only the app in front read it. */
    @Override public void onWindowFocusChanged(boolean front) {
        super.onWindowFocusChanged(front);
        if (!front || askUrl != null || pairing || !Store.token(this).isEmpty()) return;
        ClipboardManager c = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        ClipData d = c.getPrimaryClip();
        CharSequence t = d == null || d.getItemCount() == 0 ? null : d.getItemAt(0).getText();
        if (t == null || !t.toString().startsWith("fivedive-phone://connect?")) return;
        c.clearPrimaryClip();
        take(new Intent(Intent.ACTION_VIEW, Uri.parse(t.toString())));
        draw();
    }

    /** Notifications let the app turn a sleeping screen on. Android asks once by itself, right after Connect; then there is a button. */
    private void askNotes(boolean tapped) {
        if (askUrl != null || Store.token(this).isEmpty() || Store.notes(this) || (!tapped && Store.asked(this))) return;
        if (Build.VERSION.SDK_INT >= 33 && (!Store.asked(this) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
            Store.asked(this, true);
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        } else if (tapped) startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
    }

    /** A scanned code only ASKS. Nothing connects until the owner taps Connect and has read whose server it is. */
    private void take(Intent i) {
        Uri u = i.getData();
        if (u == null || !u.isHierarchical() || !"fivedive-phone".equals(u.getScheme())) return;
        String url = u.getQueryParameter("u"), code = u.getQueryParameter("c");
        problem = null; askUrl = askCode = null;
        Uri s = Uri.parse(url == null ? "" : url);
        String host = s.getHost() == null ? "" : s.getHost(), path = s.getPath() == null ? "" : s.getPath();
        // The whole name, not its ending: getHost() decodes, so "evil.com%2F.5dive.com" would end right.
        // Plain letters only: a look-alike name shows as the xn-- it really is.
        if (!"https".equals(s.getScheme()) || s.getUserInfo() != null || !host.matches("([a-z0-9-]+\\.)+[a-z0-9-]+")
                || !path.matches("(/[a-z0-9-]+)*") || code == null) { problem = getString(R.string.bad_link); return; }
        askUrl = "https://" + host + (s.getPort() > 0 ? ":" + s.getPort() : "") + path;
        askCode = code;
    }

    private void connect() {
        pairing = true; problem = null; draw();
        String url = askUrl, code = askCode;
        new Thread(() -> {
            String token = null, bad = null;
            try {
                token = Net.post(url + "/v1/pair", "", new JSONObject().put("code", code).put("model", Build.MODEL)
                        .put("android", Build.VERSION.RELEASE).put("app", Store.mine(this)), 10000, null).getString("token");
            } catch (Net.Refused e) { bad = getString(e.code == 403 ? R.string.bad_code : R.string.no_net);
            } catch (Exception e) { bad = getString(R.string.no_net); }
            String t = token, p = bad;
            runOnUiThread(() -> {
                pairing = false; problem = p;
                if (t != null) { Store.pair(this, url, t); askUrl = null; if (PhoneService.on != null) PhoneService.on.start(); }
                draw();
                askNotes(false);
            });
        }).start();
    }

    /**
     * Android 13+ refuses the accessibility switch to an app from a website until the owner allows
     * it on the app's page, and offers that only after one refused try. An app may not read that
     * state, so this goes by steps: back from the switch and still off means it was refused.
     * The button goes through the list of apps: opened directly, Android 13's page of the app
     * looks it up under the wrong user id and shows no menu.
     */
    private void openApps() { sentToSwitch = false; startActivity(new Intent(Settings.ACTION_APPLICATION_SETTINGS)); }

    private void openSwitch() {
        sentToSwitch = true;
        // Samsung keeps installed apps one page deeper; this opens that page.
        if ("samsung".equalsIgnoreCase(Build.MANUFACTURER)) try {
            startActivity(new Intent("com.samsung.accessibility.installed_service"));
            return;
        } catch (RuntimeException e) { /* not on this one: the general page */ }
        // Android scrolls to and highlights our row; it has no public way to open it directly.
        String me = new ComponentName(this, PhoneService.class).flattenToString();
        Bundle b = new Bundle();
        b.putString(":settings:fragment_args_key", me);
        startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).putExtra(":settings:fragment_args_key", me).putExtra(":settings:show_fragment_args", b));
    }

    // ---- drawing
    private LinearLayout page;
    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private void text(String t, int size, int color, int gap, boolean bold) {
        TextView v = new TextView(this);
        v.setText(t); v.setTextSize(size); v.setTextColor(color); v.setLineSpacing(0, 1.15f); v.setPadding(0, 0, 0, dp(gap));
        if (bold) v.setTypeface(android.graphics.Typeface.create("sans-serif-medium", 0));
        page.addView(v);
    }
    private void button(int label, int bg, Runnable r) {
        TextView v = new TextView(this);
        v.setText(label); v.setTextSize(19); v.setTextColor(0xFFFFFFFF); v.setGravity(Gravity.CENTER); v.setPadding(0, dp(18), 0, dp(18));
        v.setTypeface(android.graphics.Typeface.create("sans-serif-medium", 0));
        GradientDrawable g = new GradientDrawable(); g.setColor(bg); g.setCornerRadius(dp(16)); v.setBackground(g);
        v.setClickable(true); v.setOnClickListener(x -> r.run());
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.bottomMargin = dp(12);
        page.addView(v, p);
    }
    private void screen(String title, String body) { text(title, 32, 0xFFF3F5F7, 12, true); text(body, 18, 0xFF9AA4B0, 28, false); }

    private void draw() {
        page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(24), dp(120), dp(24), dp(24));
        final int blue = 0xFF2F7CFF, red = 0xFFE5383B;
        boolean live = PhoneService.on != null;
        if (problem != null) text(problem, 17, 0xFFFFB020, 24, false);
        if (pairing) screen(getString(R.string.wait_title), "");
        else if (askUrl != null) {
            String host = Uri.parse(askUrl).getHost();
            // Every owner's server has an address of ours, so an address of ours does not make it this owner's.
            String had = Store.token(this).isEmpty() ? null : Uri.parse(Store.url(this)).getHost();
            if (had == null || had.equals(host)) screen(getString(R.string.other_title), getString(R.string.other_body, host));
            else screen(getString(R.string.replace_title), getString(R.string.replace_body, had, host));
            button(R.string.confirm_button, blue, this::connect);
        } else if (Store.token(this).isEmpty()) screen(getString(R.string.unpaired_title), getString(R.string.unpaired_body));
        else if (!live && sentToSwitch && Build.VERSION.SDK_INT >= 33) {
            screen(getString(R.string.blocked_title), getString(R.string.blocked_body));
            button(R.string.blocked_button, blue, this::openApps);
            button(R.string.switch_button, 0xFF2A3036, this::openSwitch);
        } else if (!live) {
            screen(getString(R.string.switch_title), getString(R.string.switch_body));
            button(R.string.switch_button, blue, this::openSwitch);
        } else if (Store.stopped(this)) {
            screen(getString(R.string.stopped_title), getString(R.string.stopped_body));
            button(R.string.start_button, blue, () -> { Store.stopped(this, false); if (PhoneService.on != null) PhoneService.on.start(); });
        } else {
            screen(getString(Link.online ? R.string.on_title : R.string.offline_title), getString(Link.online ? R.string.on_body : R.string.offline_body));
            button(R.string.stop_button, red, () -> { if (PhoneService.on != null) PhoneService.on.stop(); });
        }
        if (live && askUrl == null && !Store.token(this).isEmpty() && !Store.notes(this)) {
            text(getString(R.string.notes_body), 17, 0xFFFFB020, 12, false);
            button(R.string.notes_button, 0xFF2A3036, () -> askNotes(true));
        }
        // The new version is on the owner's own server; Android installs it over this one.
        if (askUrl == null && !Store.token(this).isEmpty() && Store.latest(this) > Store.mine(this))
            button(R.string.update_button, 0xFF2A3036, () -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(Store.url(this) + "/app.apk"))));
        String log = Store.log(this);
        if (live && !log.isEmpty()) {
            text(getString(R.string.lately), 15, 0xFF9AA4B0, 6, true);
            String[] l = log.split("\n"); StringBuilder b = new StringBuilder();
            for (int i = 0; i < l.length && i < 6; i++) b.append(l[i]).append('\n');
            text(b.toString(), 15, 0xFFC9D1D9, 0, false);
        }
        setContentView(page);
    }
}
