package app.gbamaker.linkexperiment;

import java.io.Closeable;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Objects;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.atomic.AtomicBoolean;

/** Framed reliable bytes over a transport that is already peer-authenticated.
 * This class does not discover, authorize, encrypt or interpret any peer data.
 * Treat all decoded packets as untrusted. Never expose this directly to the Internet.
 */
final class LinkPacketStream implements Closeable {
    static final int MAX_PACKET = 65536;
    private static final int QUEUE_PACKETS = 32;
    private final ArrayBlockingQueue<byte[]> rx = new ArrayBlockingQueue<>(QUEUE_PACKETS);
    private final ArrayBlockingQueue<byte[]> tx = new ArrayBlockingQueue<>(QUEUE_PACKETS);
    private final Closeable channel;
    private final DataInputStream in;
    private final DataOutputStream out;
    private final AtomicBoolean closed = new AtomicBoolean();
    private final Thread reader, writer;
    private volatile String reason;

    LinkPacketStream(InputStream in, OutputStream out, Closeable channel) {
        this.in = new DataInputStream(Objects.requireNonNull(in));
        this.out = new DataOutputStream(Objects.requireNonNull(out));
        this.channel = Objects.requireNonNull(channel);
        reader = new Thread(this::readLoop,"Link receiver");
        writer = new Thread(this::writeLoop,"Link sender");
        reader.setDaemon(true);
        writer.setDaemon(true);
        reader.start();
        writer.start();
    }

    /** Non-blocking, emulation owner only; no reliable packet is silently lost. */
    boolean offer(byte[] nativePacket) {
        if (closed.get()) return false;
        if (nativePacket == null || nativePacket.length == 0 || nativePacket.length > MAX_PACKET) {
            terminate("Tamaño de paquete local no válido");
            return false;
        }
        if (!tx.offer(nativePacket.clone())) {
            terminate("La conexión no acepta paquetes a tiempo");
            return false;
        }
        return !closed.get();
    }
    byte[] poll() { return closed.get() ? null : rx.poll(); }
    boolean isClosed() { return closed.get(); }
    String reason() { return reason; }

    private void readLoop() {
        try {
            while (!closed.get()) {
                int n = in.readInt(); // unsigned 32-bit network order; all negative values are invalid
                if (n <= 0 || n > MAX_PACKET) {
                    terminate("Longitud de paquete remoto no válida");
                    return;
                }
                byte[] packet = new byte[n];
                in.readFully(packet); // fragment/coalescing agnostic
                if (!rx.offer(packet)) {
                    terminate("La cola de recepción se llenó");
                    return;
                }
            }
        } catch (IOException e) {
            terminate("El otro dispositivo dejó de enviar paquetes");
        }
    }

    private void writeLoop() {
        try {
            while (!closed.get()) {
                byte[] packet = tx.take();
                if (closed.get()) return;
                out.writeInt(packet.length);
                out.write(packet);
                out.flush();
            }
        } catch (IOException e) {
            terminate("No se pudieron enviar los paquetes");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            terminate("Se cerró la conexión");
        }
    }

    private void terminate(String label) {
        // Closing a Bluetooth or USB transport can itself block in a driver.
        // Never close the stream synchronously on the emulation owner.
        synchronized (closed) {
            if (closed.get()) return;
            reason = label;
            closed.set(true);
        }
        rx.clear();
        tx.clear();
        reader.interrupt();
        writer.interrupt();
        Thread release = new Thread(() -> {
            try { channel.close(); } catch (IOException ignored) { }
        }, "Link transport teardown");
        release.setDaemon(true);
        release.start();
    }

    @Override public void close() { terminate("Conexión cerrada"); }
}
