package ai.fivedive.phone;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/** One HTTPS call to the owner's server. The phone only ever calls out. */
final class Net {
    static final class Refused extends IOException {
        final int code;
        Refused(int code) { super("HTTP " + code); this.code = code; }
    }
    interface Opened { void on(HttpURLConnection c); }

    static JSONObject post(String url, String token, JSONObject body, int readMs, Opened opened) throws Exception {
        if (!url.startsWith("https://")) throw new IOException("not https");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            if (opened != null) opened.on(c);
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(8000);
            c.setReadTimeout(readMs);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            if (!token.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + token);
            byte[] b = body.toString().getBytes("UTF-8");
            c.setFixedLengthStreamingMode(b.length);   // and so never silently sent twice
            try (OutputStream o = c.getOutputStream()) { o.write(b); }
            int code = c.getResponseCode();
            if (code != 200) throw new Refused(code);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            }
            return new JSONObject(out.toString("UTF-8"));
        } finally {
            c.disconnect();
        }
    }
}
