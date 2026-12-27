package app.nexora.global;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        int obsidian = Color.parseColor("#07060b");
        window.setStatusBarColor(obsidian);
        window.setNavigationBarColor(obsidian);
        window.getDecorView().setBackgroundColor(obsidian);

        // White status bar & navigation bar icons on obsidian dark background
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        // Apply safe-area + IME padding so Android 15 edge-to-edge NEVER overlaps status bar OR hides inputs behind the keyboard
        View root = findViewById(android.R.id.content);
        if (root != null) {
            root.setBackgroundColor(obsidian);
            final boolean[] lastKbOpen = { false };
            final int[] lastKbPx = { -1 };
            ViewCompat.setOnApplyWindowInsetsListener(root, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                int bottomPad = Math.max(bars.bottom, ime.bottom);
                v.setPadding(bars.left, bars.top, bars.right, bottomPad);

                boolean kbOpen = ime.bottom > bars.bottom;
                float density = getResources().getDisplayMetrics().density;
                int kbDp = Math.round(Math.max(0, ime.bottom - bars.bottom) / (density > 0 ? density : 1f));
                if (kbOpen != lastKbOpen[0] || kbDp != lastKbPx[0]) {
                    lastKbOpen[0] = kbOpen;
                    lastKbPx[0] = kbDp;
                    final String js = "document.documentElement.classList.toggle('kb-open'," + kbOpen + ");"
                        + "document.documentElement.style.setProperty('--kb-height','" + kbDp + "px');"
                        + (kbOpen ? "if(document.activeElement&&typeof document.activeElement.scrollIntoView==='function'){setTimeout(function(){try{document.activeElement.scrollIntoView({behavior:'smooth',block:'center'});}catch(e){}},60);}" : "");
                    v.post(() -> {
                        if (this.bridge != null && this.bridge.getWebView() != null) {
                            this.bridge.getWebView().evaluateJavascript(js, null);
                        }
                    });
                }
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(root);
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
            this.bridge.getWebView().setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
            this.bridge.getWebView().evaluateJavascript("window.NEXORA_IS_NATIVE = true;document.documentElement.classList.add('is-installed-app');", null);
        }
    }
}
