package com.gitsnup.mgbaandroid;

/** Player seam prototype. A picker-induced pause is not a new owner; Link is. */
final class EReaderPlayerBoundary {
    private final EReaderImportOwner handoff;
    private long admitted;
    private boolean foreground, busy, closed;

    EReaderPlayerBoundary(EReaderImportOwner owner) {
        if (owner==null) throw new NullPointerException("owner");
        handoff=owner;
    }
    synchronized void foreground(boolean active) {
        // DocumentsUI will pause the host. Preserve the read but do not hand
        // it to the core until this same Activity returns to foreground.
        if (!closed) foreground=active;
    }
    synchronized boolean mayOpen() {
        return !closed && foreground && !busy && admitted==0 &&
            handoff.state()==EReaderImportOwner.State.IDLE;
    }
    synchronized boolean opened(long token) {
        if (token<=0 || closed || !foreground || busy || admitted!=0 ||
            !handoff.picking(token)) return false;
        admitted=token;
        return true;
    }
    synchronized boolean acceptsResult(long token) {
        return !closed && !busy && token>0 && admitted==token && handoff.picking(token);
    }
    synchronized void busy(boolean now) {
        busy=now;
        if (now) retire();
    }
    synchronized void cancelled(long token) {
        if (token>0 && admitted==token) retire();
    }
    private void retire() {
        if (admitted==0) return;
        long token=admitted;
        admitted=0;
        handoff.cancel(token);
    }
    synchronized void close() {
        closed=true;
        foreground=false;
        retire();
        handoff.close();
    }
    /** Call only from the same core owner that runs the ordinary frame. */
    synchronized EReaderImportOwner.Result drain(EReaderImportOwner.Queue offer) {
        if (closed || busy || !foreground || admitted==0) return EReaderImportOwner.Result.NONE;
        EReaderImportOwner.Result result=handoff.drain(offer);
        if (result!=EReaderImportOwner.Result.NONE) admitted=0;
        return result;
    }
}
