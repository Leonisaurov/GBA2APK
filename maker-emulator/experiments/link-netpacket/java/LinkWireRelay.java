package app.gbamaker.linkexperiment;

import java.io.IOException;
import java.net.InetAddress;
import java.net.Socket;
import java.util.concurrent.locks.LockSupport;

/** Harness only: relay two real GBA cores through the Java framing adapter.
 * Never listens, and can connect only to 127.0.0.1. Not shipped in an APK.
 */
public final class LinkWireRelay {
    private static final class Side implements AutoCloseable {
        final Socket socket;
        final LinkPacketStream wire;
        Side(int port) throws IOException {
            socket=new Socket(InetAddress.getByName("127.0.0.1"),port);
            try {
                socket.setTcpNoDelay(true);
                wire=new LinkPacketStream(socket.getInputStream(),socket.getOutputStream(),socket);
            } catch (Exception e) {
                socket.close();
                throw e;
            }
        }
        @Override public void close() throws IOException { wire.close(); socket.close(); }
    }

    private static int forward(LinkPacketStream from,LinkPacketStream to,DisclosureWitness witness) {
        int n=0;
        while (n<32) {
            byte[] p=from.poll();
            if (p==null || !to.offer(p)) break;
            if (witness!=null) witness.receive(p);
            ++n;
        }
        return n;
    }

    public static void main(String[] args) throws Exception {
        if (args.length<1 || args.length>2) throw new IllegalArgumentException("Expected harness loopback port");
        int port=Integer.parseInt(args[0]);
        boolean disclosure=args.length==2 && "--synthetic-disclosure".equals(args[1]);
        boolean mismatch="yes".equals(System.getenv("MAKER_LINK_EXPECT_MISMATCH"));
        DisclosureWitness ab=disclosure?new DisclosureWitness():null;
        DisclosureWitness ba=disclosure?new DisclosureWitness():null;
        try (Side a=new Side(port); Side b=new Side(port)) {
            long aToB=0,bToA=0;
            while (!a.wire.isClosed() && !b.wire.isClosed()) {
                int left=forward(a.wire,b.wire,ab),right=forward(b.wire,a.wire,ba);
                aToB+=left; bToA+=right;
                if (left==0 && right==0) LockSupport.parkNanos(200_000L);
            }
            if (aToB==0 || bToA==0) throw new AssertionError("Relay lacked bidirectional packets");
            if (disclosure) {
                ab.finish(0,mismatch);
                ba.finish(1,mismatch);
                System.out.println(mismatch ? "PASS mismatched ROM emitted no replica" :
                    "PASS each synthetic peer transmitted its own complete 32768-byte SRAM and live WRAM marker");
            }
            System.out.println("PASS Java packet relay A→B="+aToB+" B→A="+bToA);
        }
    }
}
