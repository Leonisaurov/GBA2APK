package com.gba2apk.game;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import javax.net.SocketFactory;

/** Socket mechanics shared by Android wired network selection and the host test. */
final class WiredLinkSockets {
    private WiredLinkSockets() {}

    static Socket connect(SocketFactory factory, InetAddress local, InetAddress peer, int port, int timeoutMs)
            throws IOException {
        if (timeoutMs <= 0 || port <= 0 || port > 65535) throw new IllegalArgumentException("port/timeout");
        checkAddress(local);
        checkAddress(peer);
        Socket socket = factory.createSocket();
        try {
            socket.bind(new InetSocketAddress(local, 0));
            socket.connect(new InetSocketAddress(peer, port), timeoutMs);
            socket.setTcpNoDelay(true);
            return socket;
        } catch (IOException | RuntimeException e) {
            try { socket.close(); } catch (IOException closing) { e.addSuppressed(closing); }
            throw e;
        }
    }

    static ServerSocket listen(InetAddress local, int port) throws IOException {
        if (port < 0 || port > 65535) throw new IllegalArgumentException("port");
        checkAddress(local);
        ServerSocket server = new ServerSocket();
        try {
            server.bind(new InetSocketAddress(local, port), 1);
            return server;
        } catch (IOException | RuntimeException e) {
            try { server.close(); } catch (IOException closing) { e.addSuppressed(closing); }
            throw e;
        }
    }

    private static void checkAddress(InetAddress address) {
        if (address == null || address.isAnyLocalAddress() || address.isMulticastAddress())
            throw new IllegalArgumentException("a concrete unicast address is required");
    }
}
