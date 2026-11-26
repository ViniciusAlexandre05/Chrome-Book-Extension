package app.equationreader.reader;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.util.Log;
import android.view.WindowManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The few things the WebView can't do itself (mirrored by apps/android/src/native.ts):
 * keep the screen on, and receive PDFs from other apps ("Open with", share).
 */
@CapacitorPlugin(name = "ReaderNative")
public class ReaderNativePlugin extends Plugin {
    private static final String TAG = "ReaderNative";
    private static final String INCOMING_DIR = "incoming";
    /** Copies run off the UI thread: a large book must not freeze the app while it arrives. */
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        handleIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleIntent(intent);
    }

    @PluginMethod
    public void setKeepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) {
                getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            call.resolve();
        });
    }

    /** Deletes a received file once the page has read it. Only files we made are touched. */
    @PluginMethod
    public void releaseIncoming(PluginCall call) {
        String path = call.getString("path", "");
        try {
            File dir = incomingDir().getCanonicalFile();
            File file = new File(path).getCanonicalFile();
            if (dir.equals(file.getParentFile()) && file.exists() && !file.delete()) {
                Log.w(TAG, "Couldn't delete " + file);
            }
            call.resolve();
        } catch (IOException e) {
            call.reject("Couldn't release the incoming file", e);
        }
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        Uri uri = incomingUri(intent);
        if (uri == null) return;
        // Handled once: an activity re-created with the same intent must not reopen the book.
        intent.setAction(Intent.ACTION_MAIN);
        intent.setData(null);
        intent.removeExtra(Intent.EXTRA_STREAM);
        io.execute(() -> {
            try {
                JSObject file = copyToCache(uri);
                // Retained until the page subscribes: a launch intent arrives before the page loads.
                notifyListeners("incoming", file, true);
            } catch (IOException | SecurityException e) {
                Log.e(TAG, "Couldn't receive " + uri, e);
            }
        });
    }

    private static Uri incomingUri(Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action)) return intent.getData();
        if (Intent.ACTION_SEND.equals(action)) {
            if (Build.VERSION.SDK_INT >= 33) return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
            return intent.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        return null;
    }

    private File incomingDir() {
        File dir = new File(getContext().getCacheDir(), INCOMING_DIR);
        if (!dir.exists() && !dir.mkdirs()) Log.w(TAG, "Couldn't create " + dir);
        return dir;
    }

    private JSObject copyToCache(Uri uri) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        String name = displayName(resolver, uri);
        String type = resolver.getType(uri);
        File out = new File(incomingDir(), UUID.randomUUID() + ".pdf");
        try (InputStream in = resolver.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
            if (in == null) throw new IOException("No data for " + uri);
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
        }
        JSObject file = new JSObject();
        file.put("path", out.getAbsolutePath());
        file.put("name", name);
        file.put("mimeType", type != null ? type : "application/pdf");
        return file;
    }

    private static String displayName(ContentResolver resolver, Uri uri) {
        try (Cursor c = resolver.query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String name = c.getString(0);
                if (name != null && !name.isEmpty()) return name;
            }
        } catch (RuntimeException e) {
            Log.w(TAG, "No display name for " + uri, e);
        }
        String last = uri.getLastPathSegment();
        return last != null && !last.isEmpty() ? last : "Book.pdf";
    }
}
