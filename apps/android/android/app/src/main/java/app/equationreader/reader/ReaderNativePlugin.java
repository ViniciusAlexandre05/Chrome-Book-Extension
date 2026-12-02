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

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import androidx.core.content.FileProvider;
import android.content.ContentValues;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.UUID;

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

    /** Whether "Move" can write into the shared Documents folder without a permission (API 29+). */
    @PluginMethod
    public void canMove(PluginCall call) {
        JSObject out = new JSObject();
        out.put("ok", Build.VERSION.SDK_INT >= 29);
        call.resolve(out);
    }

    /**
     * Keeps a picked PDF somewhere other than where it is (adding to a folder, T2.4.3b):
     * "copy" into the app's own storage (books/<sha256>/<name>; the same bytes are stored once),
     * or "move" into Documents/Reader/<folder>/, where the Files app sees it. A move checks the
     * copy's SHA-256 against the original's before deleting the original: the one path that may
     * delete a user's PDF, only on the user's explicit choice (user decision 2026-11-27).
     */
    @PluginMethod
    public void keep(PluginCall call) {
        Uri src = Uri.parse(call.getString("uri", ""));
        String mode = call.getString("mode", "copy");
        String folder = safeName(call.getString("folder", ""), "Reader");
        // "files": a folder's images and other files (T2.4.3c), kept apart from copied books.
        boolean files = "files".equals(call.getString("into", "books"));
        io.execute(() -> {
            try {
                JSObject out = "move".equals(mode) ? moveToDocuments(src, folder) : copyIntoApp(src, files);
                call.resolve(out);
            } catch (IOException | SecurityException | NoSuchAlgorithmException e) {
                Log.e(TAG, "Couldn't keep " + src, e);
                call.reject("Couldn't " + mode + " the file", e);
            }
        });
    }

    private JSObject copyIntoApp(Uri src, boolean files) throws IOException, NoSuchAlgorithmException {
        ContentResolver resolver = getContext().getContentResolver();
        String name = safeName(describe(src).getString("name"), files ? "File" : "Book.pdf");
        File books = new File(getContext().getFilesDir(), files ? "files" : "books");
        if (!books.isDirectory() && !books.mkdirs()) throw new IOException("No app storage");
        File tmp = new File(books, "tmp-" + UUID.randomUUID());
        String hash;
        try (InputStream in = resolver.openInputStream(src); OutputStream out = new FileOutputStream(tmp)) {
            if (in == null) throw new IOException("Can't read " + src);
            hash = copyHashing(in, out);
        }
        File dir = new File(books, hash);
        File[] existing = dir.listFiles();
        File dest;
        if (existing != null && existing.length > 0) {
            dest = existing[0]; // these bytes are already kept
            if (!tmp.delete()) Log.w(TAG, "Left a temp file: " + tmp);
        } else {
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("No app storage");
            dest = new File(dir, name);
            if (!tmp.renameTo(dest)) throw new IOException("Couldn't store the copy");
        }
        String check;
        try (InputStream in = new FileInputStream(dest)) {
            check = copyHashing(in, null);
        }
        if (!check.equals(hash)) throw new IOException("The copy doesn't match the original");
        JSObject out = new JSObject();
        out.put("doc", describe(Uri.fromFile(dest)));
        out.put("originalDeleted", false);
        out.put("hash", hash);
        return out;
    }

    private JSObject moveToDocuments(Uri src, String folder) throws IOException, NoSuchAlgorithmException {
        if (Build.VERSION.SDK_INT < 29) throw new IOException("Moving needs Android 10 or later");
        ContentResolver resolver = getContext().getContentResolver();
        String name = safeName(describe(src).getString("name"), "Book.pdf");
        String location = Environment.DIRECTORY_DOCUMENTS + "/Reader/" + folder;
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf");
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, location);
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri dest = resolver.insert(MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
        if (dest == null) throw new IOException("Couldn't create the file in Documents");
        try {
            String hash;
            try (InputStream in = resolver.openInputStream(src); OutputStream out = resolver.openOutputStream(dest)) {
                if (in == null || out == null) throw new IOException("Can't copy " + src);
                hash = copyHashing(in, out);
            }
            String check;
            try (InputStream in = resolver.openInputStream(dest)) {
                if (in == null) throw new IOException("Can't read the copy back");
                check = copyHashing(in, null);
            }
            if (!check.equals(hash)) throw new IOException("The copy doesn't match the original");
        } catch (IOException | RuntimeException e) {
            resolver.delete(dest, null, null); // never leave a half copy; the original is untouched
            throw e;
        }
        ContentValues done = new ContentValues();
        done.put(MediaStore.MediaColumns.IS_PENDING, 0);
        resolver.update(dest, done, null, null);
        // Verified: now (and only now) the original goes.
        boolean deleted = false;
        try {
            deleted = DocumentsContract.isDocumentUri(getContext(), src)
                ? DocumentsContract.deleteDocument(resolver, src)
                : resolver.delete(src, null, null) > 0;
        } catch (IOException | SecurityException | UnsupportedOperationException | IllegalArgumentException e) {
            Log.w(TAG, "The original couldn't be deleted; both copies are kept: " + src, e);
        }
        if (deleted) {
            try {
                resolver.releasePersistableUriPermission(src, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException e) {
                // No kept grant (e.g. an "Open with" document): nothing to release.
            }
        }
        JSObject out = new JSObject();
        out.put("doc", describe(dest));
        out.put("originalDeleted", deleted);
        out.put("location", location);
        return out;
    }

    /** Copies (when `out` isn't null) and returns the SHA-256 of what was read, hex. */
    private static String copyHashing(InputStream in, OutputStream out) throws IOException, NoSuchAlgorithmException {
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[1 << 16];
        int n;
        while ((n = in.read(buf)) > 0) {
            sha.update(buf, 0, n);
            if (out != null) out.write(buf, 0, n);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : sha.digest()) hex.append(String.format("%02x", b));
        return hex.toString();
    }

    /** A file or folder name without path characters. */
    private static String safeName(String raw, String fallback) {
        String s = raw == null ? "" : raw.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-").trim();
        if (s.length() > 80) s = s.substring(0, 80).trim();
        return s.isEmpty() || s.equals(".") || s.equals("..") ? fallback : s;
    }

    /**
     * Sends bytes made in the app (a snip, an export) out (T2.8.6): {mode: "share"} opens the
     * system share sheet (send a snip to an AI app), {mode: "copy"} puts it on the clipboard as
     * a content URI. The WebView has neither Web Share nor image clipboard writes. The file is
     * written to cache/shared/ (only the latest is kept) and read through the FileProvider.
     */
    @PluginMethod
    public void send(PluginCall call) {
        String name = safeName(call.getString("name", ""), "file");
        String mime = call.getString("mime", "application/octet-stream");
        String data = call.getString("data", "");
        boolean copy = "copy".equals(call.getString("mode", "share"));
        io.execute(() -> {
            try {
                byte[] bytes = android.util.Base64.decode(data, android.util.Base64.DEFAULT);
                File dir = new File(getContext().getCacheDir(), "shared");
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) if (!f.delete()) Log.i(TAG, "Couldn't delete " + f);
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("No folder " + dir);
                File out = new File(dir, name);
                try (FileOutputStream os = new FileOutputStream(out)) {
                    os.write(bytes);
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", out);
                if (copy) {
                    android.content.ClipboardManager clipboard = (android.content.ClipboardManager)
                        getContext().getSystemService(android.content.Context.CLIPBOARD_SERVICE);
                    clipboard.setPrimaryClip(ClipData.newUri(getContext().getContentResolver(), name, uri));
                    call.resolve();
                    return;
                }
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType(mime);
                intent.putExtra(Intent.EXTRA_STREAM, uri);
                intent.setClipData(ClipData.newRawUri(name, uri));
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().runOnUiThread(() -> {
                    try {
                        getActivity().startActivity(Intent.createChooser(intent, null));
                        call.resolve();
                    } catch (ActivityNotFoundException e) {
                        call.reject("Nothing can receive it", e);
                    }
                });
            } catch (IOException | IllegalArgumentException e) {
                call.reject("Couldn't send " + name, e);
            }
        });
    }

    /**
     * Hands a file the app keeps (files/<sha256>/<name>, T2.4.3c) to another app: the system
     * "Open with" chooser, with a read grant through the FileProvider. Resolves {opened: false}
     * when no installed app handles the type.
     */
    @PluginMethod
    public void view(PluginCall call) {
        Uri uri = Uri.parse(call.getString("uri", ""));
        String mime = call.getString("mime", "application/octet-stream");
        String path = uri.getPath();
        File stored = new File(getContext().getFilesDir(), "files");
        if (!"file".equals(uri.getScheme()) || path == null) {
            call.reject("Not a file the app keeps");
            return;
        }
        File file = new File(path);
        try {
            // Only files inside the app's own files/ folder are ever shared.
            if (!file.getCanonicalPath().startsWith(stored.getCanonicalPath() + File.separator)) {
                call.reject("Not a file the app keeps");
                return;
            }
        } catch (IOException e) {
            call.reject("Couldn't check the file", e);
            return;
        }
        Uri shared = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(shared, mime);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        JSObject out = new JSObject();
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(Intent.createChooser(intent, null));
                out.put("opened", true);
            } catch (ActivityNotFoundException e) {
                out.put("opened", false);
            }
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
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action)) {
            Uri uri = intent.getData();
            if (uri == null) return;
            markHandled(intent);
            io.execute(() -> {
                try {
                    // Retained until the page subscribes: a launch intent arrives before the page loads.
                    notifyListeners("incoming", describe(uri), true);
                } catch (IOException | SecurityException e) {
                    Log.e(TAG, "Couldn't receive " + uri, e);
                }
            });
        } else if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            // "Share → Add to folder…" (§9.2, T2.4.4): any files, one or many.
            List<Uri> uris = sharedUris(intent);
            markHandled(intent);
            io.execute(() -> {
                JSArray docs = new JSArray();
                int failed = 0;
                for (Uri uri : uris) {
                    try {
                        docs.put(describe(uri));
                    } catch (IOException | SecurityException e) {
                        Log.e(TAG, "Couldn't receive " + uri, e);
                        failed++;
                    }
                }
                JSObject out = new JSObject();
                out.put("docs", docs);
                out.put("failed", failed);
                notifyListeners("shared", out, true);
            });
        }
    }

    /** Handled once: an activity re-created with the same intent must not receive it again. */
    private static void markHandled(Intent intent) {
        intent.setAction(Intent.ACTION_MAIN);
        intent.setData(null);
        intent.removeExtra(Intent.EXTRA_STREAM);
        intent.setClipData(null);
    }

    /** The shared files; empty for a share without files (a link or text). */
    @SuppressWarnings("deprecation")
    private static List<Uri> sharedUris(Intent intent) {
        List<Uri> out = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            Uri uri = Build.VERSION.SDK_INT >= 33
                ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (uri != null) out.add(uri);
        } else {
            List<Uri> many = Build.VERSION.SDK_INT >= 33
                ? intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (many != null) for (Uri u : many) if (u != null) out.add(u);
        }
        return out;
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
        String mime = resolver.getType(uri);
        if (mime != null) doc.put("mime", mime);
        return doc;
    }
}
