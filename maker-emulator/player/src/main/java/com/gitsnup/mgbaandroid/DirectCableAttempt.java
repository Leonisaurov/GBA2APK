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

    synchronized boolean current(long expected) {
        return transport != null && epoch == expected;
    }

    synchronized boolean starting() { return starting; }

    synchronized void complete(long expected) {
        if (current(expected)) starting=false;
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
