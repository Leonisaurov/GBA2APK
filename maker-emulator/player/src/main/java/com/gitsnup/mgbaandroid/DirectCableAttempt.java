package com.gitsnup.mgbaandroid;

/** UI reservation and core-owner publication share one transport generation. */
final class DirectCableAttempt {
    enum Transport { WIFI, BLUETOOTH }

    private Transport transport;
    private long epoch;
    private boolean starting;

    synchronized long reserve(Transport next) {
        if (next == null || starting) throw new IllegalStateException("Invalid cable reservation");
        transport=next;
        starting=true;
        return ++epoch;
    }

    void dispatch(long expected,java.util.function.Predicate<Runnable> post,Runnable admission,Runnable reject){
        if(post.test(admission))return;
        // Android Handler.post is allowed to refuse when its Looper exits.
        // Retire only the reservation whose exact owner did not queue it.
        synchronized(this){
            if(current(expected)&&starting){
                ++epoch;
                transport=null;
                starting=false;
            }
        }
        reject.run();
    }

    synchronized boolean current(long expected) {
        return transport != null && epoch == expected;
    }

    synchronized boolean starting() { return starting; }
    synchronized long ticket() { return transport==null?0:epoch; }

    /** UI thread: publish a snapshotted result only for the lease that generated it. */
    void reportIfCurrent(long expected,String message,java.util.function.Consumer<String> show) {
        if(current(expected))show.accept(message);
    }

    synchronized void complete(long expected) {
        if (current(expected)) starting=false;
    }

    /** UI reserves departure; true means the core-owner queue actually owns the close. */
    boolean depart(Transport only,java.util.function.Predicate<Runnable> post,Runnable close){
        if(!revoke(only))return false;
        return post.test(close);
    }

    /** A scoped revocation may not invalidate the other transport's generation. */
    synchronized boolean revoke(Transport only) {
        if (only != null && transport != only) return false;
        ++epoch;
        transport=null;
        starting=false;
        return true;
    }
}
