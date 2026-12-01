package com.gba2apk.game;

import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import javax.net.SocketFactory;

public final class WiredLinkSocketsProbe {
    public static void main(String[] args) throws Exception {
        InetAddress local = InetAddress.getByName("127.0.0.1");
        try (ServerSocket server = WiredLinkSockets.listen(local, 0)) {
            server.setSoTimeout(1500);
            try (Socket first = WiredLinkSockets.connect(SocketFactory.getDefault(), local, local,
                    server.getLocalPort(), 1500); Socket second = server.accept()) {
                first.setSoTimeout(1500);
                second.setSoTimeout(1500);
                if (!local.equals(server.getInetAddress()) || !local.equals(first.getLocalAddress()))
                    throw new AssertionError("explicit binding lost");
                first.getOutputStream().write(173);
                second.getOutputStream().write(42);
                if (second.getInputStream().read() != 173 || first.getInputStream().read() != 42)
                    throw new AssertionError("byte exchange failed");
                first.shutdownOutput();
                if (second.getInputStream().read() != -1) throw new AssertionError("missing EOF");
            }
        }
        try {
            WiredLinkSockets.listen(InetAddress.getByName("0.0.0.0"), 0);
            throw new AssertionError("wildcard permitted");
        } catch (IllegalArgumentException expected) {}
        try {
            WiredLinkSockets.connect(SocketFactory.getDefault(), local, local, 1234, 0);
            throw new AssertionError("unbounded connection timeout allowed");
        } catch (IllegalArgumentException expected) {}
        System.out.println("PASS wired TCP binding, bidirectional exchange, EOF and rejection paths (loopback, not USB hardware)");
    }
}
