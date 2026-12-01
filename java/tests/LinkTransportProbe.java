package com.gba2apk.game;

import java.io.*;
import java.net.*;
import java.util.Arrays;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public final class LinkTransportProbe {
    private static void equal(byte[] a, byte[] b) {
        if (!Arrays.equals(a, b)) throw new AssertionError("payload mismatch");
    }

    private static void malformed(byte[] bytes) throws Exception {
        AtomicInteger closes = new AtomicInteger();
        LinkConnection connection = LinkConnection.over(
            new ByteArrayInputStream(bytes), new ByteArrayOutputStream(), () -> { closes.incrementAndGet(); });
        try {
            connection.receive();
            throw new AssertionError("accepted malformed message");
        } catch (IOException expected) {}
        connection.close();
        if (closes.get() != 1) throw new AssertionError("close is not terminal and idempotent");
    }

    private static void fragmented() throws Exception {
        byte[] payload = new byte[LinkConnection.MAX_PAYLOAD];
        Arrays.fill(payload, (byte)0x91);
        ByteArrayOutputStream wire = new ByteArrayOutputStream();
        try (LinkConnection writer = LinkConnection.over(new ByteArrayInputStream(new byte[0]), wire, () -> {})) {
            writer.send(payload);
            writer.send(new byte[]{(byte)0xff, 1});
            try {
                writer.send(new byte[LinkConnection.MAX_PAYLOAD + 1]);
                throw new AssertionError("accepted oversized local payload");
            } catch (IllegalArgumentException expected) {}
        }
        InputStream chunks = new FilterInputStream(new ByteArrayInputStream(wire.toByteArray())) {
            @Override public int read(byte[] b, int off, int len) throws IOException {
                return super.read(b, off, Math.min(1, len));
            }
        };
        try (LinkConnection reader = LinkConnection.over(chunks, new ByteArrayOutputStream(), chunks)) {
            equal(payload, reader.receive());
            equal(new byte[]{(byte)0xff, 1}, reader.receive());
            if (reader.receive() != null) throw new AssertionError("expected clean EOF");
        }
    }

    private static void inboundPeer() throws Exception{
        InetAddress local=InetAddress.getByName("127.0.0.1");
        try(TcpLink.Listener endpoint=TcpLink.listen(local,0)){
            try{endpoint.acceptPeer(30);throw new AssertionError("accept did not time out");}
            catch(SocketTimeoutException expected){}
            try(LinkConnection guest=TcpLink.connect(local,endpoint.port(),1500)){
                TcpLink.Incoming incoming=endpoint.acceptPeer(1500);
                try(LinkConnection host=incoming.connection){
                    if(!local.equals(incoming.peer))throw new AssertionError("accept lost peer address");
                    byte[] decision={'L','A','N',1};host.send(decision);
                    equal(decision,guest.receive());
                }
            }
        }
    }

    private static void tcp() throws Exception {
        InetAddress local = InetAddress.getByName("127.0.0.1");
        ExecutorService workers = Executors.newFixedThreadPool(2);
        try (TcpLink.Listener endpoint = TcpLink.listen(local, 0);
             LinkConnection client = TcpLink.connect(local, endpoint.port(), 1500);
             LinkConnection server = endpoint.accept()) {
            Future<?> first = workers.submit(() -> {
                for (int i = 0; i < 300; i++) client.send(new byte[]{(byte)i});
                return null;
            });
            Future<?> second = workers.submit(() -> {
                for (int i = 0; i < 300; i++) server.send(new byte[]{(byte)(i + 1)});
                return null;
            });
            for (int i = 0; i < 300; i++) {
                equal(new byte[]{(byte)(i + 1)}, client.receive());
                equal(new byte[]{(byte)i}, server.receive());
            }
            first.get(3, TimeUnit.SECONDS);
            second.get(3, TimeUnit.SECONDS);
            Future<byte[]> awaited = workers.submit(client::receive);
            server.close();
            if (awaited.get(3, TimeUnit.SECONDS) != null) throw new AssertionError("remote close");
            Future<?> accepting = workers.submit(() -> {
                try { endpoint.accept(); throw new AssertionError("listener not cancelled"); }
                catch (IOException expected) {}
            });
            endpoint.close();
            accepting.get(3, TimeUnit.SECONDS);
        } finally {
            workers.shutdownNow();
        }
    }

    public static void main(String[] args) throws Exception {
        fragmented();
        malformed(new byte[]{0x47, 0x42});
        malformed(new byte[]{0x47, 0x42, 0x4c, 0x32, 0, 1, 7});
        malformed(new byte[]{0x47, 0x42, 0x4c, 0x31, 0, 0});
        malformed(new byte[]{0x47, 0x42, 0x4c, 0x31, 16, 1});
        malformed(new byte[]{0x47, 0x42, 0x4c, 0x31, 0, 2, 7});
        inboundPeer();
        tcp();
        System.out.println("PASS trama fragmentada, versión y límites, 600 mensajes TCP locales y cierre");
    }
}
