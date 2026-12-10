package com.gba2apk.game;

/**
 * Experimental host-side adjacency gate, deliberately not part of Game state.
 * The caller verifies the translated instruction and edge independently. This
 * class only proves that an admitted block is the immediate next dispatch.
 */
final class VerifiedAotEdge {
    private final int entry;
    private boolean cold = true;
    private boolean active;
    private boolean open;
    private int source;
    private boolean privateEntry;
    private boolean privateRequired;
    private boolean pending;
    private int target;
    private int frame;
    private boolean carrying;

    VerifiedAotEdge(int entry) { this.entry = entry; }

    // Called only by the owning Game frame, never by generated guest blocks.
    void beginFrame(int frame, int key, boolean eligible) {
        boolean continuing = carrying && this.frame == frame && key == target && eligible;
        active = continuing || (cold && eligible && frame == 0 && key == entry);
        this.frame = frame;
        cold = carrying = open = privateEntry = privateRequired = false;
        pending = continuing;
    }

    // Only a normal frame return exactly one frame after a verified dispatch
    // can carry its next edge. The owner must also revalidate guest state,
    // timing and mode on resumption. Nothing here is serialized.
    void finishFrame(int nextFrame, int nextKey, boolean eligible) {
        if (!active || open || !pending || !eligible || nextFrame != frame + 1 || nextKey != target) {
            interrupt();
            return;
        }
        frame = nextFrame;
        carrying = true;
        active = open = pending = privateEntry = privateRequired = false;
    }

    // The permit, if any, is consumed even when the next key is not admitted.
    boolean beforeDispatch(int key, boolean needsProof, boolean eligible) {
        if (!active || open || !eligible) {
            interrupt();
            return !needsProof;
        }
        boolean allowed = !needsProof || (pending && key == target);
        pending = false;
        if (!allowed) {
            interrupt();
            return false;
        }
        privateRequired = privateEntry = needsProof;
        source = key;
        open = true;
        return true;
    }

    // Generated private blocks call this before effects. A nested invocation
    // or a repeated use of the same translated body gets no second permit.
    boolean enterBody(int key) {
        if (!active || !open || !privateEntry || source != key) {
            interrupt();
            return false;
        }
        privateEntry = false;
        return true;
    }

    void afterDispatch(int caller, int successor, boolean edgeVerified, boolean eligible) {
        if (!active || !open || source != caller || (privateRequired && privateEntry) || !eligible) {
            interrupt();
            return;
        }
        open = false;
        pending = edgeVerified;
        target = successor;
    }

    void interrupt() {
        cold = active = open = pending = privateEntry = privateRequired = carrying = false;
    }
}
