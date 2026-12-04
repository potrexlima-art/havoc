package com.havoc.topografia;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "HavocLocalSync")
public class LocalSyncPlugin extends Plugin {
    private volatile ServerSocket serverSocket;
    private volatile Thread acceptThread;
    private volatile String hostRoomCode = "";
    private volatile String hostPayloadJson = "{}";
    private final ConcurrentHashMap<String, String> photoSignals = new ConcurrentHashMap<>();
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

    private void writeCacheFile(File file, String content) throws IOException {
        try (FileOutputStream fos = new FileOutputStream(file)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
        }
    }

    private String readCacheFile(File file) throws IOException {
        byte[] buf = new byte[(int) file.length()];
        try (FileInputStream fis = new FileInputStream(file)) {
            int read = 0;
            while (read < buf.length) {
                int r = fis.read(buf, read, buf.length - read);
                if (r == -1) break;
                read += r;
            }
            return new String(buf, 0, read, StandardCharsets.UTF_8);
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
            acceptThread = new Thread(() -> {
                while (serverSocket != null && !serverSocket.isClosed()) {
                    try {
                        Socket client = serverSocket.accept();
                        new Thread(() -> handleClient(client)).start();
                    } catch (IOException ignored) {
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
    }

    private void handleClient(Socket client) {
        try (Socket sock = client) {
            sock.setSoTimeout(10000);
            InputStream in = sock.getInputStream();
            ByteArrayOutputStream headerBuf = new ByteArrayOutputStream();
            int prev = -1, cur, emptyCount = 0;
            byte[] one = new byte[1];
            int contentLength = 0;

            StringBuilder reqLineAndHeaders = new StringBuilder();
            while (in.read(one) != -1) {
                headerBuf.write(one[0]);
                char ch = (char) (one[0] & 0xFF);
                reqLineAndHeaders.append(ch);
                String s = reqLineAndHeaders.toString();
                if (s.endsWith("\r\n\r\n")) {
                    break;
                }
                if (headerBuf.size() > 32768) break;
            }

            String headerStr = headerBuf.toString(StandardCharsets.UTF_8.name());
            String[] lines = headerStr.split("\r\n");
            if (lines.length == 0) return;
            String[] parts = lines[0].split(" ");
            String method = parts.length > 0 ? parts[0] : "GET";
            String path = parts.length > 1 ? parts[1] : "/";

            for (String ln : lines) {
                if (ln.toLowerCase().startsWith("content-length:")) {
                    try {
                        contentLength = Integer.parseInt(ln.substring(15).trim());
                    } catch (NumberFormatException ignored) {
                    }
                }
            }

            String body = "";
            if (contentLength > 0 && contentLength < 25 * 1024 * 1024) {
                byte[] bodyBytes = new byte[contentLength];
                int readTotal = 0;
                while (readTotal < contentLength) {
                    int r = in.read(bodyBytes, readTotal, contentLength - readTotal);
                    if (r == -1) break;
                    readTotal += r;
                }
                body = new String(bodyBytes, 0, readTotal, StandardCharsets.UTF_8);
            }

            if ("OPTIONS".equalsIgnoreCase(method)) {
                sendResponse(sock.getOutputStream(), 204, "No Content", "");
                return;
            }

            String codeParam = "";
            int qIdx = path.indexOf("code=");
            if (qIdx >= 0) {
                codeParam = path.substring(qIdx + 5).split("&")[0];
            }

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
                    int sIdx = path.indexOf("since=");
                    if (sIdx >= 0) {
                        try {
                            since = Integer.parseInt(path.substring(sIdx + 6).split("&")[0]);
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

            if (path.startsWith("/photo")) {
                String photoId = "";
                int pIdx = path.indexOf("photoId=");
                if (pIdx >= 0) {
                    photoId = path.substring(pIdx + 8).split("&")[0];
                }
                if (photoId.isEmpty()) {
                    sendResponse(sock.getOutputStream(), 400, "Bad Request", "{\"error\":\"photoId ausente\"}");
                    return;
                }
                File photoFile = getPhotoCacheFile(photoId);
                if ("POST".equalsIgnoreCase(method)) {
                    writeCacheFile(photoFile, body);
                    photoSignals.put(photoId, body);
                    JSObject ev = new JSObject();
                    ev.put("photoId", photoId);
                    notifyListeners("photoSignalReceived", ev);
                    sendResponse(sock.getOutputStream(), 200, "OK", "{\"ok\":true}");
                    return;
                }
                if ("GET".equalsIgnoreCase(method)) {
                    if (photoFile.exists()) {
                        sendResponse(sock.getOutputStream(), 200, "OK", readCacheFile(photoFile));
                    } else {
                        sendResponse(sock.getOutputStream(), 404, "Not Found", "{\"error\":\"Foto não encontrada\"}");
                    }
                    return;
                }
            }

            sendResponse(sock.getOutputStream(), 404, "Not Found", "{\"error\":\"Not found\"}");
        } catch (Exception ignored) {
        }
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
