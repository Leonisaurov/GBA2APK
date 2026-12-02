package com.gba2apk.game;

import java.io.*;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicBoolean;

/** Transport-neutral framing. Use on I/O workers, not the Android UI or game clock thread. */
public final class LinkConnection implements Closeable {
    private static final int MAGIC = 0x47424c31; // GBL1, including framing version
    public static final int MAX_PAYLOAD = 4096;
    private final DataInputStream input;
    private final DataOutputStream output;
    private final Closeable owner;
    private final AtomicBoolean closed = new AtomicBoolean();
    private final Object reading = new Object(), writing = new Object();

    private LinkConnection(InputStream input, OutputStream output, Closeable owner) {
        this.input = new DataInputStream(Objects.requireNonNull(input));
        this.output = new DataOutputStream(Objects.requireNonNull(output));
        this.owner = Objects.requireNonNull(owner);
    }

    /** Owner must close both streams and interrupt pending I/O when closed. */
    public static LinkConnection over(InputStream input, OutputStream output, Closeable owner) {
        return new LinkConnection(input, output, owner);
    }

    public void send(byte[] payload) throws IOException {
        Objects.requireNonNull(payload);
        if (payload.length == 0 || payload.length > MAX_PAYLOAD)
            throw new IllegalArgumentException("Longitud de mensaje de enlace");
        synchronized (writing) {
            checkOpen();
            try {
                output.writeInt(MAGIC);
                output.writeShort(payload.length);
                output.write(payload);
                output.flush();
            } catch (IOException failure) {
                fail(failure);
                throw failure;
            }
        }
    }

    /** Returns null only for clean remote EOF at a frame boundary. */
    public byte[] receive() throws IOException {
        synchronized (reading) {
            checkOpen();
            try {
                int first = input.read();
                if (first < 0) {
                    close();
                    return null;
                }
                if (first != (MAGIC >>> 24) ||
                    input.readUnsignedByte() != ((MAGIC >>> 16) & 255) ||
                    input.readUnsignedByte() != ((MAGIC >>> 8) & 255) ||
                    input.readUnsignedByte() != (MAGIC & 255))
                    throw new IOException("Versión de enlace incompatible");
                int length = input.readUnsignedShort();
                if (length == 0 || length > MAX_PAYLOAD)
                    throw new IOException("Longitud de enlace inválida");
                byte[] payload = new byte[length];
                input.readFully(payload);
                return payload;
            } catch (IOException failure) {
                fail(failure);
                throw failure;
            }
        }
    }

    /** Lock-free view; false as soon as logical close starts, before owner cleanup. */
    boolean isOpen(){return !closed.get();}

    private void checkOpen() throws IOException {
        if (closed.get()) throw new IOException("Enlace cerrado");
    }

    private void fail(IOException cause) {
        try { close(); } catch (IOException cleanup) { if (cleanup != cause) cause.addSuppressed(cleanup); }
    }

    @Override public void close() throws IOException {
        if (closed.compareAndSet(false, true)) owner.close();
    }
}
