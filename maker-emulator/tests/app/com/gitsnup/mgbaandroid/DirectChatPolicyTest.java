package com.gitsnup.mgbaandroid;

final class DirectChatPolicyTest {
    private static void expect(boolean pass, String detail) {
        if (!pass) throw new AssertionError(detail);
    }

    public static void main(String[] args) {
        final DirectChatPolicy p = new DirectChatPolicy();
        final long t = 100, ttl = DirectChatPolicy.TTL;
        expect(p.open(1), "open");
        expect(!p.put(1, 1, "stale", t, t + ttl), "expired in UI queue");
        expect(!p.put(1, 1, "future", t, t - 1), "clock cannot precede dequeue");
        expect(!p.put(1, 1, "overflow", Long.MAX_VALUE, Long.MAX_VALUE), "deadline overflow");
        expect(p.read(t + ttl) == null, "stale chat never displayed");
        expect(p.put(1, 2, "fresh", t, t + ttl - 1), "valid at last millisecond");
        expect("fresh".equals(p.read(t + ttl - 1)), "visible for remaining lifetime");
        expect(p.read(t + ttl) == null, "original deadline not reset");
        expect(!p.put(1, 2, "duplicate", t + ttl, t + ttl), "duplicate cannot return");

        final long later = t + ttl;
        expect(p.put(1, 3, "current", later, later), "fresh caption");
        expect(!p.put(1, 4, "old", t, later), "stale cannot overwrite current caption");
        expect("current".equals(p.read(later)), "current caption retained");
        p.close();
        expect(p.open(2), "new scope");
        expect(!p.put(1, 5, "old scope", later, later), "old scope cannot reopen");
        expect(p.read(later) == null, "new scope starts empty");
        expect(p.put(2, 1, "new scope", later, later), "new scope accepts new IDs");
        System.out.println("COOP_CHAT_UI_DEQUEUE_DEADLINE_OK");
    }
}
