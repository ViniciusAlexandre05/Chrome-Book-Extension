package app.equationreader.reader;

import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // App plugins must be registered before the bridge starts.
        registerPlugin(ReaderNativePlugin.class);
        registerPlugin(app.equationreader.reader.update.UpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        bridge.setWebViewClient(new ReaderWebViewClient(bridge));
        // Android 15 draws apps edge to edge: keep the reader clear of the status and navigation
        // bars (and camera cutouts) instead of drawing its toolbar under them.
        View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }

    /** Capacitor's client, plus the book range handler on the app's own origin. */
    private static final class ReaderWebViewClient extends BridgeWebViewClient {
        private final Bridge bridge;

        ReaderWebViewClient(Bridge bridge) {
            super(bridge);
            this.bridge = bridge;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (DocRangeHandler.PATH.equals(url.getPath()) && bridge.getHost().equals(url.getHost())) {
                return DocRangeHandler.handle(bridge.getContext(), request);
            }
            return super.shouldInterceptRequest(view, request);
        }
    }
}
