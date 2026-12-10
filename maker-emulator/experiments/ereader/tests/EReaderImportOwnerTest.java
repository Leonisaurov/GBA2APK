package com.gitsnup.mgbaandroid;

import java.io.ByteArrayInputStream;
import java.io.FileNotFoundException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicReference;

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
        System.out.println("PASS local import owner, single-flight, cancellation, and refusal");
    }
}
