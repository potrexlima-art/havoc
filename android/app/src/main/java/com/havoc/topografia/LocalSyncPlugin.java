package com.havoc.topografia;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "HavocLocalSync")
public class LocalSyncPlugin extends Plugin {
    private static final int MAX_BODY_BYTES = 15 * 1024 * 1024;
    private static final int STREAM_CHUNK_SIZE = 16 * 1024;

    private volatile ServerSocket serverSocket;
    private volatile Thread acceptThread;
    private volatile ExecutorService clientPool;
    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();
    private volatile String hostRoomCode = "";
    private volatile String hostPayloadJson = "{}";
    private final AtomicInteger deltaSeq = new AtomicInteger(0);
    private final List<DeltaEntry> deltaLog = Collections.synchronizedList(new ArrayList<>());

    private static class DeltaEntry {
        final int seq;
        final JSONObject json;

        DeltaEntry(int seq, JSONObject json) {
            this.seq = seq;
            this.json = json;
        }
    }

    private File getPhotoCacheDir() {
        File dir = new File(getContext().getFilesDir(), "havoc_sync_photos");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private File getPhotoCacheFile(String photoId) {
        String safeId = photoId.replaceAll("[^a-zA-Z0-9._-]", "_");
        return new File(getPhotoCacheDir(), safeId + ".json");
    }

    private File resolveSafeFilesDirChild(String relativePath) {
        if (relativePath == null || relativePath.trim().isEmpty()) return null;
        String clean = relativePath.replace("\\", "/").replaceAll("^/+", "");
        if (clean.contains("..")) return null;
        File baseDir = getContext().getFilesDir();
        File candidate = new File(baseDir, clean);
        try {
            String baseCanonical = baseDir.getCanonicalPath();
            String candCanonical = candidate.getCanonicalPath();
            if (!candCanonical.startsWith(baseCanonical + File.separator)) {
                return null;
            }
            return candidate;
        } catch (IOException ignored) {
            return null;
        }
    }

    private void writeCacheBytes(File file, byte[] data) throws IOException {
        try (FileOutputStream fos = new FileOutputStream(file)) {
            fos.write(data);
        }
    }

    private byte[] readFileBytes(File file) throws IOException {
        int len = (int) Math.min(Integer.MAX_VALUE, file.length());
        byte[] buf = new byte[len];
        try (FileInputStream fis = new FileInputStream(file)) {
            int read = 0;
            while (read < buf.length) {
                int r = fis.read(buf, read, buf.length - read);
                if (r == -1) break;
                read += r;
            }
            if (read != buf.length) {
                byte[] trimmed = new byte[read];
                System.arraycopy(buf, 0, trimmed, 0, read);
                return trimmed;
            }
            return buf;
        }
    }

    private String resolveLanIpv4() {
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            for (NetworkInterface nif : Collections.list(ifaces)) {
                if (!nif.isUp() || nif.isLoopback()) continue;
                Enumeration<InetAddress> addrs = nif.getInetAddresses();
                for (InetAddress addr : Collections.list(addrs)) {
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String host = addr.getHostAddress();
                        if (host != null && (host.startsWith("192.168.") || host.startsWith("10.") || host.startsWith("172."))) {
                            return host;
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return "192.168.43.1";
    }

    @PluginMethod
    public void getLocalIp(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ip", resolveLanIpv4());
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadPhotoToDisk(PluginCall call) {
        String urlStr = call.getString("url", "");
        String relativePath = call.getString("relativePath", "");
        if (urlStr == null || urlStr.trim().isEmpty() || relativePath == null || relativePath.trim().isEmpty()) {
            call.reject("Parâmetros url/relativePath inválidos.");
            return;
        }
        File targetFile = resolveSafeFilesDirChild(relativePath);
        if (targetFile == null) {
            call.reject("Caminho relativePath inválido.");
            return;
        }
        downloadExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                File parent = targetFile.getParentFile();
                if (parent != null && !parent.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    parent.mkdirs();
                }
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(12000);
                conn.setReadTimeout(20000);
                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    call.reject("HTTP " + status);
                    return;
                }
                String ct = conn.getContentType();
                String lowerCt = ct != null ? ct.toLowerCase() : "";
                if (lowerCt.contains("application/json")) {
                    ByteArrayOutputStream jsonBuf = new ByteArrayOutputStream();
                    byte[] chunk = new byte[STREAM_CHUNK_SIZE];
                    try (InputStream is = new BufferedInputStream(conn.getInputStream(), STREAM_CHUNK_SIZE)) {
                        int r;
                        int total = 0;
                        while ((r = is.read(chunk)) != -1) {
                            total += r;
                            if (total > MAX_BODY_BYTES) {
                                call.reject("Foto excede limite de tamanho.");
                                return;
                            }
                            jsonBuf.write(chunk, 0, r);
                        }
                    }
                    JSONObject obj = new JSONObject(jsonBuf.toString(StandardCharsets.UTF_8.name()));
                    String b64 = obj.optString("dataUrl", "");
                    if (b64.isEmpty()) {
                        call.reject("JSON sem dataUrl.");
                        return;
                    }
                    int commaIdx = b64.indexOf(',');
                    if (commaIdx >= 0) b64 = b64.substring(commaIdx + 1);
                    byte[] jpeg = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                    writeCacheBytes(targetFile, jpeg);
                } else {
                    byte[] chunk = new byte[STREAM_CHUNK_SIZE];
                    try (
                        InputStream is = new BufferedInputStream(conn.getInputStream(), STREAM_CHUNK_SIZE);
                        FileOutputStream fos = new FileOutputStream(targetFile)
                    ) {
                        int r;
                        int total = 0;
                        while ((r = is.read(chunk)) != -1) {
                            total += r;
                            if (total > MAX_BODY_BYTES) {
                                call.reject("Foto excede limite de tamanho.");
                                return;
                            }
                            fos.write(chunk, 0, r);
                        }
                        fos.flush();
                    }
                }

                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("uri", Uri.fromFile(targetFile).toString());
                ret.put("relativePath", relativePath);
                call.resolve(ret);
            } catch (Throwable err) {
                call.reject("Erro ao baixar foto em streaming: " + (err.getMessage() != null ? err.getMessage() : "falha de rede"));
            } finally {
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Throwable ignored) {
                    }
                }
            }
        });
    }

    @PluginMethod
    public void savePhotoToGallery(PluginCall call) {
        String rawName = call.getString("fileName", "Havoc_" + System.currentTimeMillis() + ".jpg");
        String safeName = rawName == null
                ? "Havoc_" + System.currentTimeMillis() + ".jpg"
                : rawName.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!safeName.toLowerCase().endsWith(".jpg") && !safeName.toLowerCase().endsWith(".jpeg") && !safeName.toLowerCase().endsWith(".png")) {
            safeName = safeName + ".jpg";
        }
        String relativePath = call.getString("relativePath");
        String base64 = call.getString("base64", "");

        try {
            byte[] jpegBytes = null;
            if (relativePath != null && !relativePath.trim().isEmpty()) {
                File diskFile = resolveSafeFilesDirChild(relativePath);
                if (diskFile != null && diskFile.exists() && diskFile.isFile()) {
                    jpegBytes = readFileBytes(diskFile);
                }
            }
            if ((jpegBytes == null || jpegBytes.length == 0) && base64 != null && !base64.trim().isEmpty()) {
                String cleanB64 = base64.trim();
                int commaIdx = cleanB64.indexOf(',');
                if (commaIdx >= 0) {
                    cleanB64 = cleanB64.substring(commaIdx + 1);
                }
                jpegBytes = android.util.Base64.decode(cleanB64, android.util.Base64.DEFAULT);
            }
            if (jpegBytes == null || jpegBytes.length == 0) {
                call.reject("Imagem vazia ou não encontrada para salvar na Galeria.");
                return;
            }

            String publicRelative = "Pictures/Havoc/" + safeName;
            String savedUriStr = "";

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, safeName);
                values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Havoc");
                values.put(MediaStore.Images.Media.IS_PENDING, 1);

                Uri itemUri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (itemUri == null) {
                    call.reject("Falha ao criar entrada no MediaStore da Galeria.");
                    return;
                }
                try {
                    try (OutputStream os = resolver.openOutputStream(itemUri)) {
                        if (os == null) {
                            throw new IOException("OutputStream indisponível para MediaStore.");
                        }
                        os.write(jpegBytes);
                        os.flush();
                    }
                    ContentValues publishValues = new ContentValues();
                    publishValues.put(MediaStore.Images.Media.IS_PENDING, 0);
                    resolver.update(itemUri, publishValues, null, null);
                    savedUriStr = itemUri.toString();
                } catch (Throwable writeErr) {
                    try {
                        resolver.delete(itemUri, null, null);
                    } catch (Throwable ignored) {
                    }
                    throw writeErr;
                }
            } else {
                File picsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
                File havocDir = new File(picsDir, "Havoc");
                if (!havocDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    havocDir.mkdirs();
                }
                File outFile = new File(havocDir, safeName);
                writeCacheBytes(outFile, jpegBytes);
                savedUriStr = Uri.fromFile(outFile).toString();
                MediaScannerConnection.scanFile(
                        getContext(),
                        new String[]{outFile.getAbsolutePath()},
                        new String[]{"image/jpeg"},
                        null
                );
            }

            JSObject ret = new JSObject();
            ret.put("saved", true);
            ret.put("path", publicRelative);
            ret.put("uri", savedUriStr);
            call.resolve(ret);
        } catch (Throwable err) {
            call.reject("Erro ao salvar foto na Galeria: " + (err.getMessage() != null ? err.getMessage() : "falha de permissão"));
        }
    }

    @PluginMethod
    public void startHost(PluginCall call) {
        int port = call.getInt("port", 8765);
        hostRoomCode = call.getString("roomCode", "123456");
        hostPayloadJson = call.getString("payloadJson", "{}");
        deltaSeq.set(0);
        synchronized (deltaLog) {
            deltaLog.clear();
        }
        stopServerInternal();

        try {
            serverSocket = new ServerSocket(port);
            clientPool = Executors.newFixedThreadPool(4);
            acceptThread = new Thread(() -> {
                while (serverSocket != null && !serverSocket.isClosed()) {
                    try {
                        Socket client = serverSocket.accept();
                        ExecutorService pool = clientPool;
                        if (pool != null && !pool.isShutdown()) {
                            pool.execute(() -> handleClient(client));
                        } else {
                            try {
                                client.close();
                            } catch (IOException ignored) {
                            }
                        }
                    } catch (Throwable ignored) {
                        break;
                    }
                }
            }, "HavocLocalSyncServer");
            acceptThread.start();

            JSObject ret = new JSObject();
            ret.put("ip", resolveLanIpv4());
            ret.put("port", port);
            ret.put("roomCode", hostRoomCode);
            call.resolve(ret);
        } catch (IOException e) {
            call.reject("Falha ao iniciar servidor Wi-Fi local: " + e.getMessage());
        }
    }

    @PluginMethod
    public void updateHostPayload(PluginCall call) {
        String json = call.getString("payloadJson");
        if (json != null) {
            hostPayloadJson = json;
        }
        call.resolve();
    }

    @PluginMethod
    public void publishHostDelta(PluginCall call) {
        String deltaJson = call.getString("deltaJson");
        int seq = deltaSeq.get();
        if (deltaJson != null) {
            try {
                JSONObject obj = new JSONObject(deltaJson);
                seq = deltaSeq.incrementAndGet();
                obj.put("seq", seq);
                synchronized (deltaLog) {
                    deltaLog.add(new DeltaEntry(seq, obj));
                    while (deltaLog.size() > 500) {
                        deltaLog.remove(0);
                    }
                }
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("seq", seq);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopHost(PluginCall call) {
        stopServerInternal();
        call.resolve();
    }

    private void stopServerInternal() {
        try {
            if (serverSocket != null) {
                serverSocket.close();
                serverSocket = null;
            }
        } catch (IOException ignored) {
        }
        try {
            if (clientPool != null) {
                clientPool.shutdownNow();
                clientPool = null;
            }
        } catch (Throwable ignored) {
        }
    }

    private void handleClient(Socket client) {
        try (Socket sock = client) {
            sock.setSoTimeout(15000);
            BufferedInputStream in = new BufferedInputStream(sock.getInputStream(), 8192);
            ByteArrayOutputStream headerBuf = new ByteArrayOutputStream();
            int b;
            int matchState = 0;

            while ((b = in.read()) != -1) {
                headerBuf.write(b);
                if (b == '\r' && (matchState == 0 || matchState == 2)) {
                    matchState++;
                } else if (b == '\n' && (matchState == 1 || matchState == 3)) {
                    matchState++;
                    if (matchState == 4) break;
                } else {
                    matchState = (b == '\r') ? 1 : 0;
                }
                if (headerBuf.size() > 32768) break;
            }

            String headerStr = headerBuf.toString(StandardCharsets.UTF_8.name());
            String[] lines = headerStr.split("\r\n");
            if (lines.length == 0) return;
            String[] parts = lines[0].split(" ");
            String method = parts.length > 0 ? parts[0] : "GET";
            String path = parts.length > 1 ? parts[1] : "/";

            int contentLength = 0;
            for (String ln : lines) {
                if (ln.toLowerCase().startsWith("content-length:")) {
                    try {
                        contentLength = Integer.parseInt(ln.substring(15).trim());
                    } catch (NumberFormatException ignored) {
                    }
                }
            }

            if (contentLength > MAX_BODY_BYTES) {
                sendResponse(sock.getOutputStream(), 413, "Payload Too Large", "{\"error\":\"Payload excede limite seguro\"}");
                return;
            }

            if ("OPTIONS".equalsIgnoreCase(method)) {
                sendResponse(sock.getOutputStream(), 204, "No Content", "");
                return;
            }

            String codeParam = extractQueryParam(path, "code");

            if (path.startsWith("/ping")) {
                sendResponse(sock.getOutputStream(), 200, "OK", "{\"ok\":true,\"roomCode\":\"" + hostRoomCode + "\"}");
                return;
            }

            if (!hostRoomCode.isEmpty() && !hostRoomCode.equals(codeParam)) {
                sendResponse(sock.getOutputStream(), 403, "Forbidden", "{\"error\":\"Código da sala inválido\"}");
                return;
            }

            if (path.startsWith("/package")) {
                sendResponse(sock.getOutputStream(), 200, "OK", hostPayloadJson);
                return;
            }

            if (path.startsWith("/photo") && !path.startsWith("/photo-signal")) {
                String photoId = extractPhotoIdFromPath(path);
                if (photoId.isEmpty()) {
                    sendResponse(sock.getOutputStream(), 400, "Bad Request", "{\"error\":\"photoId ausente\"}");
                    return;
                }
                File photoFile = getPhotoCacheFile(photoId);
                if ("POST".equalsIgnoreCase(method)) {
                    streamInputToFile(in, contentLength, photoFile);
                    JSObject ev = new JSObject();
                    ev.put("photoId", photoId);
                    notifyListeners("photoSignalReceived", ev);
                    sendResponse(sock.getOutputStream(), 200, "OK", "{\"ok\":true}");
                    return;
                }
                if ("GET".equalsIgnoreCase(method)) {
                    String relParam = extractQueryParam(path, "relativePath");
                    File relFile = resolveSafeFilesDirChild(relParam);
                    if (relFile != null && relFile.exists() && relFile.isFile()) {
                        sendFileResponse(sock.getOutputStream(), 200, "OK", "image/jpeg", relFile);
                        return;
                    }
                    String safeId = photoId.replaceAll("[^a-zA-Z0-9._-]", "_");
                    File legacyPhoto = resolveSafeFilesDirChild("havoc_photos/" + safeId + ".jpg");
                    if (legacyPhoto != null && legacyPhoto.exists() && legacyPhoto.isFile()) {
                        sendFileResponse(sock.getOutputStream(), 200, "OK", "image/jpeg", legacyPhoto);
                        return;
                    }
                    if (photoFile.exists() && photoFile.isFile()) {
                        sendFileResponse(sock.getOutputStream(), 200, "OK", "application/json; charset=utf-8", photoFile);
                        return;
                    }
                    sendResponse(sock.getOutputStream(), 404, "Not Found", "{\"error\":\"Foto não encontrada\"}");
                    return;
                }
            }

            byte[] bodyBytes = new byte[0];
            if (contentLength > 0) {
                bodyBytes = new byte[contentLength];
                int readTotal = 0;
                while (readTotal < contentLength) {
                    int r = in.read(bodyBytes, readTotal, contentLength - readTotal);
                    if (r == -1) break;
                    readTotal += r;
                }
                if (readTotal != contentLength) {
                    byte[] trimmed = new byte[readTotal];
                    System.arraycopy(bodyBytes, 0, trimmed, 0, readTotal);
                    bodyBytes = trimmed;
                }
            }

            String body = "";
            if (bodyBytes.length > 0 && !path.startsWith("/media/upload")) {
                body = new String(bodyBytes, StandardCharsets.UTF_8);
            }

            if (path.startsWith("/push") && "POST".equalsIgnoreCase(method)) {
                JSObject ev = new JSObject();
                ev.put("json", body);
                notifyListeners("syncPayloadReceived", ev);
                sendResponse(sock.getOutputStream(), 200, "OK", "{\"ok\":true}");
                return;
            }

            if (path.startsWith("/delta")) {
                if ("POST".equalsIgnoreCase(method)) {
                    try {
                        JSONObject obj = new JSONObject(body);
                        int seq = deltaSeq.incrementAndGet();
                        obj.put("seq", seq);
                        synchronized (deltaLog) {
                            deltaLog.add(new DeltaEntry(seq, obj));
                            while (deltaLog.size() > 500) {
                                deltaLog.remove(0);
                            }
                        }
                        JSObject ev = new JSObject();
                        ev.put("json", obj.toString());
                        notifyListeners("syncDeltaReceived", ev);
                        sendResponse(sock.getOutputStream(), 200, "OK", "{\"ok\":true,\"seq\":" + seq + "}");
                    } catch (Exception ex) {
                        sendResponse(sock.getOutputStream(), 400, "Bad Request", "{\"error\":\"Delta JSON inválido\"}");
                    }
                    return;
                }
                if ("GET".equalsIgnoreCase(method)) {
                    int since = 0;
                    String sinceParam = extractQueryParam(path, "since");
                    if (!sinceParam.isEmpty()) {
                        try {
                            since = Integer.parseInt(sinceParam);
                        } catch (NumberFormatException ignored) {
                        }
                    }
                    JSONArray arr = new JSONArray();
                    synchronized (deltaLog) {
                        for (DeltaEntry entry : deltaLog) {
                            if (entry.seq > since) {
                                arr.put(entry.json);
                            }
                        }
                    }
                    JSONObject resp = new JSONObject();
                    try {
                        resp.put("latestSeq", deltaSeq.get());
                        resp.put("deltas", arr);
                    } catch (Exception ignored) {
                    }
                    sendResponse(sock.getOutputStream(), 200, "OK", resp.toString());
                    return;
                }
            }

            if (path.startsWith("/photo-signal") && "POST".equalsIgnoreCase(method)) {
                JSObject ev = new JSObject();
                ev.put("signal", body);
                notifyListeners("photoSignalReceived", ev);
                sendResponse(sock.getOutputStream(), 200, "OK", "{\"ok\":true}");
                return;
            }

            if (path.startsWith("/media/upload") && "POST".equalsIgnoreCase(method)) {
                String serviceIdParam = extractQueryParam(path, "serviceId").replaceAll("[^a-zA-Z0-9_-]", "_");
                String fileNameParam = extractQueryParam(path, "fileName").replaceAll("[^a-zA-Z0-9._-]", "_");
                String subParam = extractQueryParam(path, "sub").replaceAll("[^a-zA-Z0-9_-]", "_");
                if (serviceIdParam.isEmpty() || fileNameParam.isEmpty()) {
                    sendResponse(sock.getOutputStream(), 400, "Bad Request", "{\"error\":\"serviceId ou fileName ausente\"}");
                    return;
                }
                File serviceMediaDir = new File(new File(getContext().getFilesDir(), "havoc_media"), serviceIdParam);
                File mediaDir = "podas".equals(subParam) ? new File(serviceMediaDir, "podas") : serviceMediaDir;
                if (!mediaDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    mediaDir.mkdirs();
                }
                File targetFile = new File(mediaDir, fileNameParam);
                byte[] bytesToWrite = bodyBytes;
                // Se vier como Base64 em texto (ex.: browser/JSON fallback), decodifica antes de salvar
                if (bytesToWrite.length > 0 && bytesToWrite[0] == '{') {
                    String asJson = new String(bytesToWrite, StandardCharsets.UTF_8);
                    JSONObject obj = new JSONObject(asJson);
                    String b64 = obj.optString("base64", "");
                    if (!b64.isEmpty()) {
                        int commaIdx = b64.indexOf(',');
                        if (commaIdx >= 0) b64 = b64.substring(commaIdx + 1);
                        bytesToWrite = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                    }
                }
                try (FileOutputStream fos = new FileOutputStream(targetFile)) {
                    fos.write(bytesToWrite);
                }
                String relPath = "podas".equals(subParam)
                        ? "havoc_media/" + serviceIdParam + "/podas/" + fileNameParam
                        : "havoc_media/" + serviceIdParam + "/" + fileNameParam;
                JSObject ev = new JSObject();
                ev.put("serviceId", serviceIdParam);
                ev.put("fileName", fileNameParam);
                ev.put("relativePath", relPath);
                notifyListeners("mediaFileReceived", ev);
                sendResponse(sock.getOutputStream(), 200, "OK", "{\"ok\":true,\"relativePath\":\"" + relPath + "\"}");
                return;
            }

            if (path.startsWith("/media/download/") && "GET".equalsIgnoreCase(method)) {
                String cleanPath = path.split("\\?")[0];
                String suffix = cleanPath.substring("/media/download/".length());
                String[] segs = suffix.split("/");
                String subParam = extractQueryParam(path, "sub").replaceAll("[^a-zA-Z0-9_-]", "_");
                if (segs.length >= 2) {
                    String safeService = segs[0].replaceAll("[^a-zA-Z0-9_-]", "_");
                    String safeFile = segs[1].replaceAll("[^a-zA-Z0-9._-]", "_");
                    File serviceDir = new File(new File(getContext().getFilesDir(), "havoc_media"), safeService);
                    File targetFile = "podas".equals(subParam)
                            ? new File(new File(serviceDir, "podas"), safeFile)
                            : new File(serviceDir, safeFile);
                    if (!targetFile.exists()) {
                        File podaFallback = new File(new File(serviceDir, "podas"), safeFile);
                        if (podaFallback.exists()) {
                            targetFile = podaFallback;
                        }
                    }
                    if (targetFile.exists() && targetFile.isFile()) {
                        sendFileResponse(sock.getOutputStream(), 200, "OK", "image/jpeg", targetFile);
                        return;
                    }
                }
                sendResponse(sock.getOutputStream(), 404, "Not Found", "{\"error\":\"Arquivo de mídia não encontrado\"}");
                return;
            }

            sendResponse(sock.getOutputStream(), 404, "Not Found", "{\"error\":\"Not found\"}");
        } catch (Throwable ignored) {
        }
    }

    private String extractPhotoIdFromPath(String path) {
        String cleanPath = path.split("\\?")[0];
        if (cleanPath.startsWith("/photo/")) {
            String seg = cleanPath.substring("/photo/".length());
            if (!seg.isEmpty()) {
                try {
                    return URLDecoder.decode(seg, StandardCharsets.UTF_8.name());
                } catch (Exception ignored) {
                    return seg;
                }
            }
        }
        return extractQueryParam(path, "photoId");
    }

    private void streamInputToFile(InputStream in, int contentLength, File targetFile) throws IOException {
        byte[] chunk = new byte[STREAM_CHUNK_SIZE];
        int remaining = Math.max(0, contentLength);
        try (FileOutputStream fos = new FileOutputStream(targetFile)) {
            while (remaining > 0) {
                int toRead = Math.min(chunk.length, remaining);
                int r = in.read(chunk, 0, toRead);
                if (r == -1) break;
                fos.write(chunk, 0, r);
                remaining -= r;
            }
            fos.flush();
        }
    }

    private String extractQueryParam(String path, String key) {
        int qMark = path.indexOf('?');
        if (qMark < 0) return "";
        String query = path.substring(qMark + 1);
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) {
                String k = pair.substring(0, eq);
                if (key.equals(k)) {
                    String rawVal = pair.substring(eq + 1);
                    try {
                        return URLDecoder.decode(rawVal, StandardCharsets.UTF_8.name());
                    } catch (Exception ignored) {
                        return rawVal;
                    }
                }
            }
        }
        return "";
    }

    private void sendFileResponse(OutputStream out, int status, String statusText, String contentType, File file) throws IOException {
        long totalLen = file.length();
        String headers =
            "HTTP/1.1 " + status + " " + statusText + "\r\n" +
            "Content-Type: " + contentType + "\r\n" +
            "Access-Control-Allow-Origin: *\r\n" +
            "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
            "Access-Control-Allow-Headers: Content-Type\r\n" +
            "Content-Length: " + totalLen + "\r\n" +
            "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.UTF_8));
        byte[] chunk = new byte[STREAM_CHUNK_SIZE];
        try (FileInputStream fis = new FileInputStream(file)) {
            int r;
            while ((r = fis.read(chunk)) != -1) {
                out.write(chunk, 0, r);
            }
        }
        out.flush();
    }

    private void sendResponse(OutputStream out, int status, String statusText, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        String headers =
            "HTTP/1.1 " + status + " " + statusText + "\r\n" +
            "Content-Type: application/json; charset=utf-8\r\n" +
            "Access-Control-Allow-Origin: *\r\n" +
            "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
            "Access-Control-Allow-Headers: Content-Type\r\n" +
            "Content-Length: " + bytes.length + "\r\n" +
            "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.UTF_8));
        if (bytes.length > 0) out.write(bytes);
        out.flush();
    }
}
