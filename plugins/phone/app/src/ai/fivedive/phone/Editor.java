package ai.fivedive.phone;

import android.accessibilityservice.InputMethod;
import android.annotation.TargetApi;
import android.view.KeyEvent;

/** Android 13+: type where the cursor is, in any language, next to the owner's own keyboard. */
@TargetApi(33)
final class Editor {
    private static InputMethod.AccessibilityInputConnection at(PhoneService s) {
        InputMethod m = s.getInputMethod();
        return m != null && m.getCurrentInputStarted() ? m.getCurrentInputConnection() : null;
    }
    static boolean type(PhoneService s, String text) {
        InputMethod.AccessibilityInputConnection c = at(s);
        if (c == null) return false;
        c.commitText(text, 1, null);
        return true;
    }
    static boolean erase(PhoneService s, int n) {
        InputMethod.AccessibilityInputConnection c = at(s);
        if (c == null) return false;
        c.deleteSurroundingText(n, n);
        return true;
    }
    static boolean key(PhoneService s, int code) {
        InputMethod.AccessibilityInputConnection c = at(s);
        if (c == null) return false;
        c.sendKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code));
        c.sendKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, code));
        return true;
    }
}
