package ai.fivedive.phone;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * What on this phone is the owner's alone: the 5dive app, our signed-in pages, and an Approve / Decline / Allow
 * button in a chat or a notification. The server asks lib/owner.py the same thing before it sends a step; this
 * is the copy a changed server cannot get round. Same list (res/raw/owner.txt), same answers: tests/owner_unit.py
 * runs both over the same screens. Nothing of Android in here, so that it can.
 */
final class Rule {
    static final String APP_OPEN = "the 5dive app is the owner's to open";
    static final String APP_HERE = "the 5dive app is on the screen, and only the owner uses it: press home first";
    static final String PAGE_OPEN = "that 5dive page is the owner's to open";
    static final String PAGE_HERE = "a 5dive page is on the screen, and only the owner uses it: press home first";
    static final String NOTE_TAP = "a 5dive notification is the owner's to tap";
    static final String ANSWER = "only the owner taps Approve, Decline or Allow here";

    /** One control on the screen. */
    static final class Node {
        String pkg = "", cls = "", id = "", text = "", desc = "", link = "";
        boolean click, focus, edit;
        int l, t, r, b;
        final List<Node> kids = new ArrayList<>();
        boolean holds(int x, int y) { return l <= x && x < r && t <= y && y < b; }
        long area() { return (long) (r - l) * (b - t); }
        void all(List<Node> out) { out.add(this); for (Node k : kids) k.all(out); }
        List<Node> all() { List<Node> o = new ArrayList<>(); all(o); return o; }
    }

    private final Map<String, List<String>> list = new HashMap<>();

    Rule(InputStream in) throws IOException {
        BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        for (String s; (s = r.readLine()) != null; ) {
            s = s.trim();
            int i = s.indexOf(' ');
            if (i > 0 && !s.startsWith("#")) list.computeIfAbsent(s.substring(0, i), k -> new ArrayList<>()).add(s.substring(i + 1).trim());
        }
    }

    List<String> of(String kind) { return list.getOrDefault(kind, Collections.emptyList()); }
    boolean app(String pkg) { return of("app").contains(pkg); }
    boolean among(String pkg, String kind) {
        for (String v : of(kind)) if (v.endsWith(".") ? pkg.startsWith(v) : pkg.equals(v) || pkg.startsWith(v + ".")) return true;
        return false;
    }

    private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{Nd}]+");
    static String words(String text) {
        Matcher m = WORD.matcher(Normalizer.normalize(text, Normalizer.Form.NFC).toLowerCase(Locale.ROOT));
        StringBuilder b = new StringBuilder();
        while (m.find()) { if (b.length() > 0) b.append(' '); b.append(m.group()); }
        return b.toString();
    }

    boolean yes(String text) {
        if (text.isEmpty()) return false;
        String w = words(text);
        if (w.isEmpty() || w.split(" ").length > 6) return false;
        for (String p : of("yes")) if (w.equals(p) || w.startsWith(p + " ") || (p.charAt(0) >= '\u3000' && w.startsWith(p))) return true;
        return false;
    }

    /** {"my.5dive.ai", "/x"}, or two empty strings when it is not an address. */
    static String[] address(String text) {
        String t = text.replaceAll("[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]", "").trim().toLowerCase(Locale.ROOT);
        t = t.replace('\\', '/').replaceFirst("^[a-z][a-z0-9+.-]*:/+", "");
        int cut = 0;
        while (cut < t.length() && "/?#".indexOf(t.charAt(cut)) < 0) cut++;
        String host = t.substring(0, cut), path = t.substring(cut);
        host = host.substring(host.lastIndexOf('@') + 1).replaceFirst(":\\d*$", "").replaceFirst("\\.+$", "");
        if (!host.matches("[^\\s.]+(\\.[^\\s.]+)+")) return new String[] {"", ""};
        return new String[] {host.startsWith("www.") ? host.substring(4) : host, path};
    }

    boolean ours(String text) {
        if (text.isEmpty()) return false;
        String[] a = address(text);
        if (a[0].isEmpty()) return false;
        if (of("host").contains(a[0]) || of("hash").contains(sha(a[0]))) return true;
        for (String p : of("path")) {
            int i = p.indexOf('/');
            if (a[0].equals(p.substring(0, i)) && Pattern.compile("^/+" + Pattern.quote(p.substring(i + 1)) + "(?![a-z0-9_-])").matcher(a[1]).find()) return true;
        }
        return false;
    }
    private boolean vague(String text) {
        String[] a = address(text);
        for (String p : of("path")) if (a[0].equals(p.substring(0, p.indexOf('/'))) && (a[1].isEmpty() || a[1].equals("/"))) return true;
        return false;
    }
    private static String sha(String s) {
        try {
            StringBuilder b = new StringBuilder();
            for (byte x : MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8))) b.append(String.format("%02x", x));
            return b.toString();
        } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    private boolean named(Node n) {
        return of("name").contains(words(n.text)) || of("name").contains(words(n.desc)) || ours(n.text) || ours(n.desc);
    }

    private static final Pattern TITLE = Pattern.compile("(?<![\\w.])5dive(?![\\w.])", Pattern.CASE_INSENSITIVE);

    /** Why this screen may not be used, or "". `front` is the app the task in front belongs to, when known. */
    String screen(List<Node> roots, String front) {
        if (app(front)) return APP_HERE;
        for (Node root : roots) {
            List<Node> all = root.all();
            for (Node n : all) if (app(n.pkg)) return APP_HERE;
            boolean read = false;
            for (Node n : all) if (of("bar").contains(n.id)) {
                if (ours(n.text)) return PAGE_HERE;
                read |= !n.focus && !address(n.text)[0].isEmpty();     // while it is typed in, it is not the page's
            }
            if (read) continue;
            for (Node w : all) if (w.cls.equals("android.webkit.WebView")) {
                if (TITLE.matcher(w.text + " " + w.desc).find()) return PAGE_HERE;
                for (Node n : w.all()) if (ours(n.link)) return PAGE_HERE;
            }
        }
        return "";
    }

    /** A browser that does not show which page it is on (or shows only the name of a site with a signed-in part). */
    private boolean unread(Node root) {
        boolean read = false, bar = false, web = false, vague = false;
        for (Node n : root.all()) {
            if (n.cls.equals("android.webkit.WebView")) web = true;
            if (!of("bar").contains(n.id)) continue;
            bar = true;
            read |= !n.focus && !address(n.text)[0].isEmpty();
            vague |= vague(n.text);
        }
        return among(root.pkg, "browser") && (vague || !read) && (web || bar);
    }

    private boolean answersHere(Node root) {
        if (among(root.pkg, "chat") || among(root.pkg, "shade")) return true;
        if (!among(root.pkg, "browser")) return false;
        if (unread(root)) return true;
        for (Node n : root.all()) if (of("bar").contains(n.id) && of("chatsite").contains(address(n.text)[0])) return true;
        return false;
    }

    private static void under(Node n, int x, int y, List<Node> out) { if (n.holds(x, y)) out.add(n); for (Node k : n.kids) under(k, x, y, out); }

    private static final Pattern HOME = Pattern.compile("launcher|\\.home|quickstep|trebuchet");

    /** Why this point may not be touched, or "". The topmost window comes first. */
    String tap(List<Node> roots, int x, int y) {
        Node root = null;
        for (Node r : roots) if (r.holds(x, y)) { root = r; break; }
        if (root == null) return "";
        List<Node> under = new ArrayList<>();
        under(root, x, y, under);
        boolean shade = among(root.pkg, "shade");
        if (shade) for (Node n : under) if (of("row").contains(n.id)) for (Node m : n.all()) if (named(m)) return NOTE_TAP;
        if (shade || HOME.matcher(root.pkg).find())
            for (Node n : under) if (of("name").contains(words(n.text)) || of("name").contains(words(n.desc))) return APP_OPEN;
        if (!answersHere(root)) return "";
        Node hit = null;
        for (Node n : under) {
            if (n.edit) continue;
            if (yes(n.text) || yes(n.desc)) return ANSWER;
            if (n.click && (hit == null || n.area() < hit.area())) hit = n;
        }
        if (hit == null) return "";
        StringBuilder in = new StringBuilder();
        for (Node n : hit.all()) if (n != hit) {
            if (n.click) return "";      // a message that holds buttons is not one itself
            in.append(' ').append(n.text.isEmpty() ? n.desc : n.text);
        }
        return yes(in.toString()) ? ANSWER : "";
    }

    /** A drag that stays on one button still presses it. */
    String swipe(List<Node> roots, int x, int y, int x2, int y2) {
        String a = tap(roots, x, y);
        return a.isEmpty() || tap(roots, x2, y2).isEmpty() ? "" : a;
    }

    String enter(List<Node> roots) {
        for (Node root : roots) for (Node n : root.all()) if (n.focus && !n.edit) {
            String why = tap(Collections.singletonList(root), (n.l + n.r) / 2, (n.t + n.b) / 2);
            if (!why.isEmpty()) return why;
        }
        return "";
    }

    private static final Pattern LINK = Pattern.compile("(?=(https?:/+[^\\s&\"'<>]+))", Pattern.CASE_INSENSITIVE);
    private static final Pattern TO_APP = Pattern.compile("^(android-app|intent|market)\\b", Pattern.CASE_INSENSITIVE);

    String open(String what) {
        if (app(what)) return APP_OPEN;
        if (TO_APP.matcher(what).find()) for (String a : of("app")) if (what.contains(a)) return APP_OPEN;
        if (ours(what)) return PAGE_OPEN;
        Matcher m = LINK.matcher(plain(plain(what)));
        while (m.find()) if (ours(m.group(1))) return PAGE_OPEN;
        return "";
    }
    /** %-codes read back; one that is broken stays as it is. */
    private static String plain(String s) {
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
        byte[] in = s.getBytes(StandardCharsets.UTF_8);
        for (int i = 0; i < in.length; i++) {
            int h = i + 2 < in.length && in[i] == '%' ? Character.digit(in[i + 1], 16) : -1, l = h < 0 ? -1 : Character.digit(in[i + 2], 16);
            if (l >= 0) { o.write(h * 16 + l); i += 2; } else o.write(in[i]);
        }
        return new String(o.toByteArray(), StandardCharsets.UTF_8);
    }
}
