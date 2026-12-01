package app.equationreader.reader;

import android.content.Context;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Serves byte ranges of a book where it lives (`/_reader_doc_?uri=<content uri>`, Range header),
 * so PDF.js reads only the pages it needs and nothing is copied or base64-encoded over the plugin
 * bridge (protects open and scroll time on 100+ MB books). Only documents the app already has
 * read access to can be opened: the content resolver enforces it.
 */
final class DocRangeHandler {
    static final String PATH = "/_reader_doc_";
    private static final String TAG = "DocRangeHandler";
    private static final Pattern RANGE = Pattern.compile("bytes=(\\d+)-(\\d*)");

    private DocRangeHandler() {}

    /**
     * A copy the app keeps in its own storage: books (T2.4.3b, files/books/...) and a folder's
     * images and files (T2.4.3c, files/files/...). Any other file: path is refused, so the page
     * can never read the app's other private files through this handler.
     */
    private static boolean isAppBook(Context context, Uri uri) {
        if (!"file".equals(uri.getScheme()) || uri.getPath() == null) return false;
        try {
            String path = new java.io.File(uri.getPath()).getCanonicalPath();
            for (String dir : new String[] {"books", "files"}) {
                String root = new java.io.File(context.getFilesDir(), dir).getCanonicalPath() + java.io.File.separator;
                if (path.startsWith(root)) return true;
            }
            return false;
        } catch (java.io.IOException e) {
            return false;
        }
    }

    static WebResourceResponse handle(Context context, WebResourceRequest request) {
        String raw = request.getUrl().getQueryParameter("uri");
        Uri uri = raw != null ? Uri.parse(raw) : null;
        if (uri == null || !("content".equals(uri.getScheme()) || isAppBook(context, uri))) {
            return error(400, "Bad Request");
        }

        ParcelFileDescriptor pfd;
        try {
            pfd = context.getContentResolver().openFileDescriptor(uri, "r");
            if (pfd == null) return error(404, "Not Found");
        } catch (FileNotFoundException e) {
            return error(404, "Not Found");
        } catch (SecurityException e) {
            return error(403, "Forbidden");
        }

        long size = pfd.getStatSize();
        String header = header(request, "Range");
        long start = 0;
        long end = size - 1;
        boolean partial = header != null;
        if (partial) {
            Matcher m = RANGE.matcher(header);
            if (!m.matches()) return closeWith(pfd, error(416, "Range Not Satisfiable"));
            start = Long.parseLong(m.group(1));
            String to = m.group(2);
            if (to != null && !to.isEmpty()) end = Math.min(Long.parseLong(to), size - 1);
        }
        if (size < 0 || start > end) return closeWith(pfd, error(416, "Range Not Satisfiable"));

        // The WebView applies the Range itself: it skips to `start` in the stream we return (an
        // lseek for a file), so the stream starts at byte 0 and only stops at the range's end.
        // Seeking here as well would skip twice (found on the Tab S6 Lite, WebView 157).
        FileInputStream in = new ParcelFileDescriptor.AutoCloseInputStream(pfd);
        long length = end - start + 1;
        Map<String, String> headers = new HashMap<>();
        headers.put("Accept-Ranges", "bytes");
        headers.put("Content-Length", Long.toString(length));
        headers.put("Cache-Control", "no-store");
        if (partial) headers.put("Content-Range", "bytes " + start + "-" + end + "/" + size);
        return new WebResourceResponse(
                "application/pdf",
                null,
                partial ? 206 : 200,
                partial ? "Partial Content" : "OK",
                headers,
                new Bounded(in, end + 1));
    }

    private static String header(WebResourceRequest request, String name) {
        for (Map.Entry<String, String> e : request.getRequestHeaders().entrySet()) {
            if (e.getKey().equalsIgnoreCase(name)) return e.getValue();
        }
        return null;
    }

    private static WebResourceResponse closeWith(ParcelFileDescriptor pfd, WebResourceResponse response) {
        try {
            pfd.close();
        } catch (IOException e) {
            Log.w(TAG, "Close failed", e);
        }
        return response;
    }

    private static WebResourceResponse error(int status, String reason) {
        return new WebResourceResponse("text/plain", "utf-8", status, reason, new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    /** Ends after `left` bytes, and closes the file with the stream. */
    private static final class Bounded extends InputStream {
        private final InputStream in;
        private long left;

        Bounded(InputStream in, long left) {
            this.in = in;
            this.left = left;
        }

        @Override
        public int read() throws IOException {
            if (left <= 0) return -1;
            int b = in.read();
            if (b >= 0) left--;
            return b;
        }

        @Override
        public int read(byte[] buf, int off, int len) throws IOException {
            if (left <= 0) return -1;
            int n = in.read(buf, off, (int) Math.min(len, left));
            if (n > 0) left -= n;
            return n;
        }

        @Override
        public void close() throws IOException {
            in.close();
        }
    }
}
