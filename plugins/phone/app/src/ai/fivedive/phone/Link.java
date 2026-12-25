package ai.fivedive.phone;

import java.net.HttpURLConnection;
import org.json.JSONObject;

/** The line to the owner's server: ask for the next command, do it, answer, ask again. */
final class Link extends Thread {
    private final PhoneService s;
    private volatile boolean off;
    private volatile HttpURLConnection live;
    private final Object nap = new Object();
    static volatile boolean online;

    Link(PhoneService s) { super("5dive-link"); this.s = s; }

    void end() { off = true; online = false; poke(); HttpURLConnection c = live; if (c != null) new Thread(c::disconnect).start(); }
    void poke() { synchronized (nap) { nap.notifyAll(); } }

    @Override public void run() {
        JSONObject answer = new JSONObject();
        int wait = 1;
        while (!off && !Store.stopped(s)) {
            String url = Store.url(s), token = Store.token(s);
            if (token.isEmpty()) break;
            s.holdAwakeWhilePlugged();
            try {
                if (!online) answer = new JSONObject().put("hello", true).put("app", Store.mine(s));
                JSONObject cmd = Net.post(url + "/v1/next", token, answer, 40000, c -> live = c);
                answer = new JSONObject();
                wait = 1;
                if (cmd.has("latest")) Store.latest(s, cmd.optInt("latest"));
                if (!online) { online = true; s.changed(); }
                if (off || Store.stopped(s)) break;
                if (cmd.has("op")) answer = s.hands.run(cmd);
            } catch (Net.Refused e) {
                if (e.code == 401) { Store.forget(s); break; }
                answer = new JSONObject();
                wait = nap(wait);
            } catch (Exception e) {
                // The answer to a command is not sent again: the server has given up on it.
                answer = new JSONObject();
                wait = nap(wait);
            }
        }
        online = false;
        s.changed();
    }

    private int nap(int wait) {
        if (online) { online = false; s.changed(); }
        synchronized (nap) { if (!off) try { nap.wait(wait * 1000L); } catch (InterruptedException e) { /* go on */ } }
        return Math.min(wait * 2, 20);
    }
}
