package ai.fivedive.phone;

import android.graphics.Rect;
import android.view.accessibility.AccessibilityNodeInfo;

/** The screen in the same shape uiautomator writes, so one reader serves both roads. */
final class Screen {
    static String xml(AccessibilityNodeInfo root) {
        StringBuilder b = new StringBuilder("<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation=\"0\">");
        if (root != null) node(b, root, 0, 0);
        return b.append("</hierarchy>").toString();
    }

    private static void node(StringBuilder b, AccessibilityNodeInfo n, int index, int depth) {
        if (!n.isVisibleToUser() || depth > 80 || b.length() > 3_000_000) return;
        Rect r = new Rect();
        n.getBoundsInScreen(r);
        b.append("<node index=\"").append(index).append('"');
        CharSequence text = n.isShowingHintText() ? "" : n.getText();
        at(b, "text", text); at(b, "hint", n.getHintText()); at(b, "resource-id", n.getViewIdResourceName());
        at(b, "class", n.getClassName()); at(b, "package", n.getPackageName()); at(b, "content-desc", n.getContentDescription());
        at(b, "checkable", n.isCheckable()); at(b, "checked", n.isChecked()); at(b, "clickable", n.isClickable());
        at(b, "enabled", n.isEnabled()); at(b, "focusable", n.isFocusable()); at(b, "focused", n.isFocused());
        at(b, "scrollable", n.isScrollable()); at(b, "long-clickable", n.isLongClickable());
        at(b, "password", n.isPassword()); at(b, "selected", n.isSelected());
        at(b, "bounds", "[" + r.left + "," + r.top + "][" + r.right + "," + r.bottom + "]");
        b.append('>');
        for (int i = 0; i < n.getChildCount(); i++) {
            AccessibilityNodeInfo c = n.getChild(i);
            if (c != null) node(b, c, i, depth + 1);
        }
        b.append("</node>");
    }

    private static void at(StringBuilder b, String k, boolean v) { b.append(' ').append(k).append("=\"").append(v).append('"'); }

    private static void at(StringBuilder b, String k, CharSequence v) {
        b.append(' ').append(k).append("=\"");
        if (v != null) for (int i = 0; i < v.length() && i < 4000; ) {
            int c = Character.codePointAt(v, i);
            i += Character.charCount(c);
            if (c == '&') b.append("&amp;"); else if (c == '<') b.append("&lt;"); else if (c == '>') b.append("&gt;");
            else if (c == '"') b.append("&quot;"); else if (c == '\n' || c == '\t' || c == '\r') b.append("&#").append(c).append(';');
            else if (c >= 0x20 && c != 0xFFFE && c != 0xFFFF && (c < 0xD800 || c > 0xDFFF)) b.appendCodePoint(c);
        }
        b.append('"');
    }
}
