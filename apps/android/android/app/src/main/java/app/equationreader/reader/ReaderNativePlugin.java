package app.equationreader.reader;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.util.Log;
import android.view.WindowManager;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import android.content.ClipData;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * What the WebView can't do itself (mirrored by apps/android/src/native.ts): pick PDFs and keep
 * access to them where they are (books are never copied), receive PDFs from other apps, keep
 * the screen on and lock the rotation. The bytes are read by {@link DocRangeHandler}.
 */
@CapacitorPlugin(name = "ReaderNative")
public class ReaderNativePlugin extends Plugin {
    private static final String TAG = "ReaderNative";
    /** Provider queries can be slow (cloud documents): never on the UI thread. */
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
    public void pickPdf(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/pdf");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "onPicked");
    }

    @ActivityCallback
    private void onPicked(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        Uri uri = data != null ? data.getData() : null;
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.resolve(new JSObject()); // cancelled
            return;
        }
        io.execute(() -> {
            try {
                JSObject out = new JSObject();
                out.put("doc", describe(uri));
                call.resolve(out);
            } catch (IOException | SecurityException e) {
                call.reject("Couldn't open the chosen file", e);
            }
        });
    }

    /**
     * The picker with several documents allowed (adding to a folder, T2.4.3), of the given MIME
     * types. Each comes with a persistable read grant, like {@link #pickPdf}.
     */
    @PluginMethod
    public void pickDocs(PluginCall call) {
        String[] types = {"*/*"};
        try {
            JSArray given = call.getArray("mimeTypes", new JSArray());
            if (given.length() > 0) {
                List<String> list = given.toList();
                types = list.toArray(new String[0]);
            }
        } catch (JSONException e) {
            Log.w(TAG, "Bad mimeTypes, picking any type", e);
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(types.length == 1 ? types[0] : "*/*");
        if (types.length > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "onPickedMany");
    }

    @ActivityCallback
    private void onPickedMany(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        List<Uri> uris = new ArrayList<>();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
        }
        io.execute(() -> {
            JSArray docs = new JSArray();
            for (Uri uri : uris) {
                try {
                    docs.put(describe(uri));
                } catch (IOException | SecurityException e) {
                    Log.w(TAG, "Skipped an unreadable pick: " + uri, e); // the others still come
                }
            }
            JSObject out = new JSObject();
            out.put("docs", docs);
            call.resolve(out);
        });
    }

    /** Name and size, or no `doc` when the file is gone or access was lost. */
    @PluginMethod
    public void stat(PluginCall call) {
        Uri uri = Uri.parse(call.getString("uri", ""));
        io.execute(() -> {
            JSObject out = new JSObject();
            try {
                out.put("doc", describe(uri));
            } catch (IOException | SecurityException | IllegalArgumentException e) {
                Log.i(TAG, "Not reachable: " + uri, e);
            }
            call.resolve(out);
        });
    }

    @PluginMethod
    public void persist(PluginCall call) {
        Uri uri = Uri.parse(call.getString("uri", ""));
        JSObject out = new JSObject();
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            out.put("ok", true);
        } catch (SecurityException e) {
            // The sender (e.g. an "Open with" from another app) granted access for this session only.
            out.put("ok", false);
        }
        call.resolve(out);
    }

    @PluginMethod
    public void release(PluginCall call) {
        Uri uri = Uri.parse(call.getString("uri", ""));
        try {
            getContext().getContentResolver().releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException e) {
            Log.i(TAG, "No kept access to release: " + uri);
        }
        call.resolve();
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

    /**
     * Rotation lock (T2.2.4). The USER_ variants still honor the system rotation lock and allow
     * the upside-down flip of the chosen orientation; "auto" hands control back to the system.
     */
    @PluginMethod
    public void setOrientation(PluginCall call) {
        String lock = call.getString("lock", "auto");
        int requested;
        if ("portrait".equals(lock)) requested = ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT;
        else if ("landscape".equals(lock)) requested = ActivityInfo.SCREEN_ORIENTATION_USER_LANDSCAPE;
        else requested = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
        getActivity().runOnUiThread(() -> {
            getActivity().setRequestedOrientation(requested);
            call.resolve();
        });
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
                // Retained until the page subscribes: a launch intent arrives before the page loads.
                notifyListeners("incoming", describe(uri), true);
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

    private JSObject describe(Uri uri) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        String name = null;
        long size = -1;
        try (Cursor c = resolver.query(uri, new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                name = c.getString(0);
                if (!c.isNull(1)) size = c.getLong(1);
            }
        }
        // Also proves the file can still be read (throws when it's gone or access was revoked).
        try (ParcelFileDescriptor pfd = resolver.openFileDescriptor(uri, "r")) {
            if (pfd == null) throw new IOException("No file for " + uri);
            if (pfd.getStatSize() >= 0) size = pfd.getStatSize();
        }
        if (size < 0) throw new IOException("Unknown size for " + uri);
        if (name == null || name.isEmpty()) {
            String last = uri.getLastPathSegment();
            name = last != null && !last.isEmpty() ? last : "Book.pdf";
        }
        JSObject doc = new JSObject();
        doc.put("uri", uri.toString());
        doc.put("name", name);
        doc.put("size", size);
        return doc;
    }
}
