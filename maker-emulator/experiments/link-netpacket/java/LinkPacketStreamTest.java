package app.gbamaker.linkexperiment;

import java.io.*;
import java.net.*;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

public final class LinkPacketStreamTest {
    private static void require(boolean ok) { if (!ok) throw new AssertionError(); }
    private static void waitFor(BooleanSupplier condition) throws Exception {
        long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while (!condition.getAsBoolean()) {
            if (System.nanoTime()>end) throw new AssertionError("Timed out");
            Thread.sleep(1);
        }
    }
    private static byte[] packet(LinkPacketStream wire) throws Exception {
        byte[][] p={null};
        waitFor(() -> (p[0]=wire.poll()) != null);
        return p[0];
    }
    private static void localServer() throws Exception {
        InetAddress local=InetAddress.getLoopbackAddress();
        try (ServerSocket server=new ServerSocket(0,1,local);
             Socket a=new Socket(local,server.getLocalPort()); Socket b=server.accept();
             LinkPacketStream left=new LinkPacketStream(a.getInputStream(),a.getOutputStream(),a);
             LinkPacketStream right=new LinkPacketStream(b.getInputStream(),b.getOutputStream(),b)) {
            byte[] bytes=new byte[LinkPacketStream.MAX_PACKET]; bytes[123]=(byte)165;
            require(left.offer(bytes));
            bytes[123]=0;
            byte[] received=packet(right);
            require(received.length==65536 && received[123]==(byte)165);
            require(right.offer(new byte[]{7,8,9}));
            require(right.offer(new byte[]{1}));
            require(Arrays.equals(packet(left),new byte[]{7,8,9}));
            require(Arrays.equals(packet(left),new byte[]{1}));
            b.close();
            waitFor(left::isClosed);
        }
    }
    private static void fragmentation() throws Exception {
        PipedInputStream in=new PipedInputStream();
        try (PipedOutputStream feed=new PipedOutputStream(in);
             LinkPacketStream wire=new LinkPacketStream(in,new ByteArrayOutputStream(),in)) {
            byte[] frames={0,0,0,3,10,11,12,0,0,0,1,13};
            for (byte value:frames) { feed.write(value); feed.flush(); }
            require(Arrays.equals(packet(wire),new byte[]{10,11,12}));
            require(Arrays.equals(packet(wire),new byte[]{13}));
        }
    }
    private static void reject(int n,boolean incomplete) throws Exception {
        ByteArrayOutputStream payload=new ByteArrayOutputStream();
        DataOutputStream feed=new DataOutputStream(payload);
        feed.writeInt(n);
        if (incomplete) feed.writeByte(4);
        try (LinkPacketStream wire=new LinkPacketStream(new ByteArrayInputStream(payload.toByteArray()),new ByteArrayOutputStream(),() -> {})) {
            waitFor(wire::isClosed);
            require(wire.poll()==null && !wire.offer(new byte[]{1}));
            require(wire.reason()!=null);
        }
    }
    private static void overload() throws Exception {
        CountDownLatch close=new CountDownLatch(1);
        PipedInputStream in=new PipedInputStream();
        try (PipedOutputStream live=new PipedOutputStream(in);
             LinkPacketStream wire=new LinkPacketStream(in,new OutputStream() {
                 @Override public void write(int ignored) throws IOException {
                     try { close.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new IOException(e); }
                 }
             },() -> { close.countDown(); in.close(); })) {
            require(live!=null); // Keep blocking reader alive throughout test.
            int admitted=0;
            for (; admitted<100 && wire.offer(new byte[]{1,2,3}); ++admitted) { }
            require(admitted>=32 && admitted<=33);
            require(wire.isClosed());
            require(close.await(3,TimeUnit.SECONDS));
        }
    }
    public static void main(String[] args) throws Exception {
        localServer();
        fragmentation();
        for (int bad : new int[]{0,65537,-1,Integer.MIN_VALUE}) reject(bad,false);
        reject(8,true);
        overload();
        System.out.println("PASS stream: real TCP bidirectional, fragmented frames, length cap, EOF, bounded backpressure");
    }
}
