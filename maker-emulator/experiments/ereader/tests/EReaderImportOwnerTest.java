package com.gitsnup.mgbaandroid;

import java.io.ByteArrayInputStream;
import java.io.FileNotFoundException;
import java.io.UncheckedIOException;
import java.io.IOException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.atomic.AtomicInteger;

final class EReaderImportOwnerTest {
    private static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    public static void main(String[] args) throws Exception {
        Thread ui = Thread.currentThread();
        EReaderImportOwner h = new EReaderImportOwner(ui);
        byte[] raw = new byte[1872]; raw[21] = 6;
        AtomicReference<Runnable> task = new AtomicReference<>();
        Executor stage = r -> check(task.compareAndSet(null, r));
        EReaderImportOwner.Open valid = () -> new ByteArrayInputStream(raw);
        long id = h.beginPicker();
        check(id > 0 && h.beginPicker() == 0);
        h.cancel(id);
        h.selected(id, ui, valid, stage);
        check(task.get() == null);
        id = h.beginPicker(); h.selected(id, ui, valid, stage);
        Thread io = new Thread(task.getAndSet(null)); io.start(); io.join();
        check(h.state() == EReaderImportOwner.State.READY);
        AtomicReference<Throwable> foreign = new AtomicReference<>();
        Thread wrong = new Thread(() -> {
            try { h.drain(b -> { throw new AssertionError(); }); }
            catch (Throwable e) { foreign.set(e); }
        });
        wrong.start(); wrong.join();
        check(foreign.get() instanceof IllegalStateException);
        check(h.drain(b -> b != raw && b[21] == 6) == EReaderImportOwner.Result.QUEUED);
        check(h.drain(b -> false) == EReaderImportOwner.Result.NONE);

        for (EReaderImportOwner.Open bad : new EReaderImportOwner.Open[] {
                () -> { throw new FileNotFoundException("moved"); },
                () -> { throw new SecurityException("grant revoked"); },
                () -> { throw new IllegalArgumentException("provider no longer serves URI"); },
                () -> new ByteArrayInputStream(raw) {
                    @Override public synchronized int read(byte[] b, int off, int length) {
                        throw new IllegalStateException("provider died mid-read");
                    }
                },
                () -> new ByteArrayInputStream(raw) {
                    @Override public void close() {
                        throw new UncheckedIOException(new IOException("provider pipe closed"));
                    }
                },
                () -> new ByteArrayInputStream(new byte[1871]),
                () -> new ByteArrayInputStream(new byte[12288]),
                () -> null }) {
            id = h.beginPicker(); h.selected(id, ui, bad, stage);
            io = new Thread(task.getAndSet(null)); io.start(); io.join();
            check(h.drain(b -> { throw new AssertionError(); }) == EReaderImportOwner.Result.READ_FAILED);
        }
        id = h.beginPicker();
        h.selected(id, ui, () -> { throw new AssertionError(); }, Runnable::run);
        check(h.drain(b -> false) == EReaderImportOwner.Result.READ_FAILED);
        id = h.beginPicker();
        h.selected(id, ui, valid, r -> { throw new RejectedExecutionException(); });
        check(h.drain(b -> false) == EReaderImportOwner.Result.READ_FAILED);

        CountDownLatch opened = new CountDownLatch(1), release = new CountDownLatch(1);
        id = h.beginPicker(); h.selected(id, ui, () -> {
            opened.countDown();
            try { release.await(); } catch (InterruptedException e) { throw new AssertionError(e); }
            return new ByteArrayInputStream(raw);
        }, stage);
        io = new Thread(task.getAndSet(null)); io.start(); opened.await();
        h.cancel(id);
        check(h.state() == EReaderImportOwner.State.CANCELLED_READING && h.beginPicker() == 0);
        release.countDown(); io.join();
        check(h.drain(b -> false) == EReaderImportOwner.Result.NONE);

        // The cancelled read keeps one slot until the provider exits. An
        // exception from it is never posted to a newer picker or queued card.
        CountDownLatch failingOpen = new CountDownLatch(1), failNow = new CountDownLatch(1);
        long cancelled = h.beginPicker();
        check(cancelled > 0);
        h.selected(cancelled, ui, () -> {
            failingOpen.countDown();
            try { check(failNow.await(5, TimeUnit.SECONDS)); }
            catch (InterruptedException e) { throw new AssertionError(e); }
            throw new IllegalStateException("provider lost");
        }, stage);
        io = new Thread(task.getAndSet(null)); io.start();
        check(failingOpen.await(5, TimeUnit.SECONDS));
        h.cancel(cancelled);
        check(h.state() == EReaderImportOwner.State.CANCELLED_READING && h.beginPicker() == 0);
        failNow.countDown(); io.join(5000);
        check(!io.isAlive() && h.state() == EReaderImportOwner.State.IDLE);
        check(h.drain(b -> { throw new AssertionError(); }) == EReaderImportOwner.Result.NONE);
        id = h.beginPicker(); check(id > cancelled);
        h.selected(cancelled, ui, valid, stage);
        check(task.get() == null);
        h.selected(id, ui, valid, stage);
        io = new Thread(task.getAndSet(null)); io.start(); io.join();
        check(h.drain(b -> b[21] == 6) == EReaderImportOwner.Result.QUEUED);

        id = h.beginPicker(); h.selected(id, ui, valid, stage);
        io = new Thread(task.getAndSet(null)); io.start(); io.join();
        h.cancel(id);
        check(h.drain(b -> false) == EReaderImportOwner.Result.NONE);
        id = h.beginPicker(); h.selected(id, ui, valid, stage);
        io = new Thread(task.getAndSet(null)); io.start(); io.join();
        check(h.drain(b -> false) == EReaderImportOwner.Result.CORE_REFUSED);
        id = h.beginPicker(); h.selected(id, ui, () -> { throw new AssertionError(); }, stage);
        h.close();
        io = new Thread(task.getAndSet(null)); io.start(); io.join();
        check(h.beginPicker() == 0 && h.drain(b -> false) == EReaderImportOwner.Result.NONE);
        testRetiredStream(true, false);
        testRetiredStream(false, false);
        testRetiredStream(false, true);
        System.out.println("PASS local import owner, single-flight, cancellation, and refusal");
    }
    private static void testRetiredStream(boolean replaceActivity, boolean providerRevokes)
            throws Exception {
        Thread ui = Thread.currentThread();
        EReaderImportOwner old = new EReaderImportOwner(ui);
        byte[] stripe = new byte[1872]; stripe[0] = 2;
        CountDownLatch midRead = new CountDownLatch(1), release = new CountDownLatch(1);
        AtomicInteger calls = new AtomicInteger(), closes = new AtomicInteger();
        AtomicReference<Thread> worker = new AtomicReference<>();
        long token = old.beginPicker();
        old.selected(token, ui, () -> new ByteArrayInputStream(stripe) {
            @Override public synchronized int read(byte[] b, int off, int length) {
                int call = calls.incrementAndGet();
                if (call == 2) {
                    midRead.countDown();
                    try { check(release.await(5, TimeUnit.SECONDS)); }
                    catch (InterruptedException e) { throw new AssertionError(e); }
                    if (providerRevokes) throw new SecurityException("grant revoked after valid bytes");
                }
                return super.read(b, off, Math.min(length, 1000));
            }
            @Override public void close() { closes.incrementAndGet(); }
        }, task -> {
            Thread t = new Thread(task); worker.set(t); t.start();
        });
        check(midRead.await(5, TimeUnit.SECONDS));
        EReaderImportOwner current = old;
        if (replaceActivity) {
            old.close();
            current = new EReaderImportOwner(ui);
        } else if (!providerRevokes) {
            old.cancel(token);
            check(old.beginPicker() == 0);
        }
        release.countDown();
        worker.get().join(5000);
        check(!worker.get().isAlive() && calls.get() == 2 && closes.get() == 1);
        check(old.drain(b -> { throw new AssertionError(); }) ==
            (providerRevokes ? EReaderImportOwner.Result.READ_FAILED : EReaderImportOwner.Result.NONE));
        long fresh = current.beginPicker();
        check(fresh > 0);
        current.selected(fresh, ui, () -> new ByteArrayInputStream(stripe), task -> {
            Thread t = new Thread(task); worker.set(t); t.start();
        });
        worker.get().join(5000);
        check(!worker.get().isAlive());
        check(current.drain(b -> java.util.Arrays.equals(stripe, b)) == EReaderImportOwner.Result.QUEUED);
        check(current.drain(b -> false) == EReaderImportOwner.Result.NONE);
    }
}
