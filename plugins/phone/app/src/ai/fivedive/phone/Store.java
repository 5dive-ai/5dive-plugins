package ai.fivedive.phone;

import android.content.Context;
import android.content.SharedPreferences;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** What the app remembers: the server, its key, the owner's Stop, and the last steps. */
final class Store {
    private static SharedPreferences p(Context c) { return c.getSharedPreferences("phone", Context.MODE_PRIVATE); }
    static String url(Context c) { return p(c).getString("url", ""); }
    static String token(Context c) { return p(c).getString("token", ""); }
    static boolean stopped(Context c) { return p(c).getBoolean("stopped", false); }
    static void stopped(Context c, boolean on) { p(c).edit().putBoolean("stopped", on).commit(); }
    static void pair(Context c, String url, String token) {
        p(c).edit().putString("url", url).putString("token", token).putBoolean("stopped", false).commit();
    }
    /** The app version on the owner's server, and this one's. */
    static int latest(Context c) { return p(c).getInt("latest", 0); }
    static void latest(Context c, int v) { if (v != latest(c)) p(c).edit().putInt("latest", v).apply(); }
    static int mine(Context c) {
        try { return (int) c.getPackageManager().getPackageInfo(c.getPackageName(), 0).getLongVersionCode(); }
        catch (android.content.pm.PackageManager.NameNotFoundException e) { return 0; }
    }
    /** Android's own question about notifications: put to the owner once by itself, later only from the button. */
    static boolean asked(Context c) { return p(c).getBoolean("asked", false); }
    static void asked(Context c, boolean on) { p(c).edit().putBoolean("asked", on).commit(); }
    static boolean notes(Context c) { return c.getSystemService(android.app.NotificationManager.class).areNotificationsEnabled(); }
    static void forget(Context c) { p(c).edit().remove("url").remove("token").commit(); }
    static String log(Context c) { return p(c).getString("log", ""); }
    static synchronized void log(Context c, String line) {
        String s = new SimpleDateFormat("HH:mm", Locale.US).format(new Date()) + "  " + line + "\n" + log(c);
        String[] l = s.split("\n");
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < l.length && i < 40; i++) b.append(l[i]).append('\n');
        p(c).edit().putString("log", b.toString()).apply();
    }
}
