package com.gitsnup.mgbaandroid;

/** Runs only after a displayed frame, on the owner of the core and save states. */
final class DirectAutoSaveSchedule {
    private static final long INTERVAL_MS=30_000L;
    private long next;

    boolean shouldSave(long now,boolean linkLocked) {
        if(next==0){
            next=now+INTERVAL_MS;
            return false;
        }
        // Retain a due save while Link owns the core. The first eligible
        // frame after teardown can save, with no burst of catch-up attempts.
        if(linkLocked || now<next)return false;
        next=now+INTERVAL_MS;
        return true;
    }
}
