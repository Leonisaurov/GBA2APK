package com.gitsnup.mgbaandroid;

import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;

/** One bounded, cancellable hand-off. The emulation owner polls at a safe boundary. */
final class EReaderImportOwner {
    interface Open { InputStream open() throws IOException; }
    interface Queue { boolean offer(byte[] bytes); } // owner thread only; copies or refuses
    enum State { IDLE, PICKING, READING, CANCELLED_READING, READY, FAILED, CLOSED }
    enum Result { NONE, READ_FAILED, QUEUED, CORE_REFUSED }
    private final Thread owner;
    private State state = State.IDLE;
    private long token;
    private byte[] ready;
    EReaderImportOwner(Thread owner) {
        if (owner == null) throw new NullPointerException("owner");
        this.owner = owner;
    }
    synchronized long beginPicker() {
        if (state != State.IDLE || token == Long.MAX_VALUE) return 0;
        state = State.PICKING;
        return ++token;
    }
    synchronized boolean picking(long id) { return id>0 && id==token && state==State.PICKING; }
    synchronized State state() { return state; }
    synchronized void cancel(long id) {
        if (id == 0 || token != id) return;
        if (state == State.READING) state = State.CANCELLED_READING;
        else if (state == State.PICKING || state == State.READY || state == State.FAILED) {
            ready = null;
            state = State.IDLE;
        }
    }
    synchronized void close() {
        ready = null;
        state = State.CLOSED;
    }
    void selected(long id, Thread ui, Open source, Executor io) {
        synchronized (this) {
            if (id == 0 || id != token || state != State.PICKING) return;
            if (source == null) {
                state = State.IDLE;
                return;
            }
            state = State.READING;
        }
        try {
            io.execute(() -> read(id, ui, source));
        } catch (RejectedExecutionException e) {
            complete(id, null);
        }
    }
    private void read(long id, Thread ui, Open source) {
        synchronized (this) {
            if (id != token || state != State.READING) {
                complete(id, null);
                return;
            }
        }
        if (Thread.currentThread() == owner || Thread.currentThread() == ui) {
            complete(id, null);
            return;
        }
        byte[] bytes;
        try (InputStream in = source.open()) {
            // Do not issue another provider read after observing retirement.
            // A blocked in-flight read may still need to return before close.
            bytes = EReaderRaw.read(in, () -> reading(id));
        } catch (IOException | RuntimeException e) {
            // A remote documents provider can fail on open, read, or
            // close with unchecked exceptions. Retire this ticket the
            // same way as an I/O failure, without publishing any bytes.
            bytes = null;
        }
        complete(id, bytes);
    }
    private synchronized boolean reading(long id) {
        return id == token && state == State.READING;
    }
    private synchronized void complete(long id, byte[] bytes) {
        if (id != token) return;
        if (state == State.CANCELLED_READING) state = State.IDLE;
        else if (state == State.READING) {
            ready = bytes;
            state = bytes == null ? State.FAILED : State.READY;
        }
    }
    synchronized Result drain(Queue queue) {
        if (Thread.currentThread() != owner) throw new IllegalStateException("not emulation owner");
        if (state == State.FAILED) {
            state = State.IDLE;
            return Result.READ_FAILED;
        }
        if (state != State.READY) return Result.NONE;
        byte[] bytes = ready;
        ready = null;
        state = State.IDLE;
        return queue.offer(bytes) ? Result.QUEUED : Result.CORE_REFUSED;
    }
}
