package com.gba2apk.game;

import java.io.Closeable;
import java.io.IOException;
import java.net.*;
import java.util.Objects;

/** TCP on an explicitly selected local interface. No discovery, relay or authentication. */
public final class TcpLink {
    private TcpLink() {}

    public static Listener listen(InetAddress local, int port) throws IOException {
        Objects.requireNonNull(local);
        if (local.isAnyLocalAddress() || local.isMulticastAddress())
            throw new IllegalArgumentException("Selecciona una interfaz local concreta");
        ServerSocket server = new ServerSocket();
        try {
            server.bind(new InetSocketAddress(local, port), 1);
            return new Listener(server);
        } catch (IOException | RuntimeException failure) {
            closeFailed(server, failure);
            throw failure;
        }
    }

    public static LinkConnection connect(InetAddress ip, int port, int timeoutMs) throws IOException {
        Objects.requireNonNull(ip);
        if (port < 1 || port > 65535 || timeoutMs <= 0)
            throw new IllegalArgumentException("Puerto o tiempo de espera inválido");
        Socket socket = new Socket();
        try {
            socket.connect(new InetSocketAddress(ip, port), timeoutMs);
        } catch (IOException | RuntimeException failure) {
            closeFailed(socket, failure);
            throw failure;
        }
        return wrap(socket);
    }

    private static LinkConnection wrap(Socket socket) throws IOException {
        try {
            socket.setTcpNoDelay(true);
            return LinkConnection.over(socket.getInputStream(), socket.getOutputStream(), socket);
        } catch (IOException | RuntimeException failure) {
            closeFailed(socket, failure);
            throw failure;
        }
    }

    private static void closeFailed(Closeable owner, Throwable failure) {
        try { owner.close(); } catch (IOException close) { failure.addSuppressed(close); }
    }

    static final class Incoming {
        final InetAddress peer;
        final LinkConnection connection;
        Incoming(InetAddress peer,LinkConnection connection){this.peer=peer;this.connection=connection;}
    }
    public static final class Listener implements Closeable {
        private final ServerSocket server;
        private Listener(ServerSocket server) { this.server = server; }
        public int port() { return server.getLocalPort(); }
        public LinkConnection accept() throws IOException { return wrap(server.accept()); }
        Incoming acceptPeer(int timeoutMs)throws IOException {
            if(timeoutMs<=0)throw new IllegalArgumentException("Tiempo de espera inválido");
            server.setSoTimeout(timeoutMs);
            Socket socket=server.accept();
            return new Incoming(socket.getInetAddress(),wrap(socket));
        }
        @Override public void close() throws IOException { server.close(); }
    }
}
