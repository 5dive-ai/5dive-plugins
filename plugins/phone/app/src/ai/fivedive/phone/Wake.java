package ai.fivedive.phone;

import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

/** An empty page that turns the screen on and leaves: the second way, for a phone that refuses the first. */
public final class Wake extends Activity {
    static volatile boolean up;
    @Override protected void onCreate(Bundle b) { super.onCreate(b); up = true; }
    @Override protected void onResume() { super.onResume(); new Handler(Looper.getMainLooper()).postDelayed(this::finish, 300); }
    @Override protected void onDestroy() { up = false; super.onDestroy(); }
}
