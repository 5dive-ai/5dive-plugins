package ai.fivedive.phone;

import android.content.Context;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The in-use sign with Stop on it. The accessibility switch is the only permission it needs. */
final class Sign {
    private final PhoneService s;
    private final WindowManager wm;
    private LinearLayout box;
    private TextView words;
    private WindowManager.LayoutParams lp;

    Sign(PhoneService s) { this.s = s; wm = (WindowManager) s.getSystemService(Context.WINDOW_SERVICE); }

    private int dp(int v) { return Math.round(v * s.getResources().getDisplayMetrics().density); }
    private static GradientDrawable pill(int color, int r) { GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(r); return g; }

    /** Main thread. */
    void show(boolean busy) {
        if (box == null) {
            box = new LinearLayout(s);
            box.setGravity(Gravity.CENTER_VERTICAL);
            box.setPadding(dp(14), dp(4), dp(4), dp(4));
            box.setElevation(dp(6));
            words = new TextView(s);
            words.setTextColor(0xFFFFFFFF); words.setTextSize(13); words.setPadding(0, 0, dp(10), 0);
            TextView stop = new TextView(s);
            stop.setText(R.string.stop_button); stop.setTextSize(14); stop.setTextColor(0xFFFFFFFF);
            stop.setTypeface(null, android.graphics.Typeface.BOLD);
            stop.setBackground(pill(0xFFE5383B, dp(18))); stop.setPadding(dp(16), dp(8), dp(16), dp(8));
            stop.setOnClickListener(v -> s.stop());
            box.addView(words); box.addView(stop);
            lp = new WindowManager.LayoutParams(-2, -2, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL, PixelFormat.TRANSLUCENT);
            lp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
            lp.setTitle("5dive in use");
            wm.addView(box, lp);
        }
        words.setText(busy ? R.string.sign_busy : R.string.sign_idle);
        box.setBackground(pill(busy ? 0xFF2F7CFF : 0xE6202428, dp(22)));
        box.setKeepScreenOn(busy);
    }

    void hide() { if (box != null) { wm.removeViewImmediate(box); box = null; } }

    boolean covers(int x, int y) {
        LinearLayout b = box;
        if (b == null) return false;
        int[] at = new int[2];
        b.getLocationOnScreen(at);
        return new Rect(at[0], at[1], at[0] + b.getWidth(), at[1] + b.getHeight()).contains(x, y);
    }

    void touchable(boolean on) {
        s.main.execute(() -> {
            if (box == null) return;
            if (on) lp.flags &= ~WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE; else lp.flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
            wm.updateViewLayout(box, lp);
        });
    }
}
