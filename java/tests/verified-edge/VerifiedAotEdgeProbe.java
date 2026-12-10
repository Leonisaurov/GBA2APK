package com.gba2apk.game;

final class VerifiedAotEdgeProbe {
    private static final int START = 0x08000100, ARM = 0x08000200, THUMB = ARM | 1, NEXT = 0x08000204;
    private static int checks;
    private static void expect(boolean got, boolean want) {
        if (got != want) throw new AssertionError("check " + checks + ": " + got);
        checks++;
    }

    private static VerifiedAotEdge started() {
        VerifiedAotEdge g = new VerifiedAotEdge(START);
        g.beginFrame(0, START, true);
        expect(g.beforeDispatch(START, false, true), true);
        return g;
    }

    public static void main(String[] args) {
        VerifiedAotEdge g = started();
        g.afterDispatch(START, ARM, true, true);
        expect(g.beforeDispatch(ARM, true, true), true);
        expect(g.enterBody(ARM), true);
        g.afterDispatch(ARM, NEXT, true, true);
        expect(g.beforeDispatch(NEXT, true, true), true);
        expect(g.enterBody(NEXT), true);
        g.afterDispatch(NEXT, ARM, false, true);
        expect(g.beforeDispatch(ARM, true, true), false);

        for (int i = 0; i < 8; i++) {
            g = started();
            switch (i) {
                case 0: g.afterDispatch(START, ARM, false, true); break;
                case 1: g.afterDispatch(NEXT, ARM, true, true); break;
                case 2: g.afterDispatch(START, ARM, true, false); break;
                default: g.afterDispatch(START, ARM, true, true); break;
            }
            if (i == 3) { expect(g.beforeDispatch(THUMB, true, true), false); }
            if (i == 4) { expect(g.beforeDispatch(NEXT, false, true), true); g.afterDispatch(NEXT, ARM, false, true); }
            if (i == 5) { expect(g.beforeDispatch(ARM, true, false), false); }
            if (i == 6) { g.interrupt(); }  // Restore, exception, or interrupted guest.
            if (i == 7) { g.beginFrame(0, START, true); } // Cannot rearm cold admission.
            expect(g.beforeDispatch(ARM, true, true), false);
        }

        for (int i = 0; i < 4; i++) {
            g = started();
            g.afterDispatch(START, ARM, true, true);
            if (i != 0) expect(g.beforeDispatch(ARM, true, true), true);
            if (i == 0) expect(g.enterBody(ARM), false); // No top-level arrival.
            if (i == 1) expect(g.enterBody(NEXT), false); // Nested wrong body.
            if (i == 2) { expect(g.enterBody(ARM), true); expect(g.enterBody(ARM), false); }
            g.afterDispatch(ARM, NEXT, true, true); // i==3 never entered body.
            expect(g.beforeDispatch(NEXT, true, true), false);
        }

        // Restore into a new Game must revoke cold admission before dispatch.
        g = new VerifiedAotEdge(START);
        g.interrupt();
        g.beginFrame(0, START, true);
        expect(g.beforeDispatch(START, false, true), true);
        g.afterDispatch(START, ARM, true, true);
        expect(g.beforeDispatch(ARM, true, true), false);
        g = new VerifiedAotEdge(START);
        g.beginFrame(0, ARM, true);
        expect(g.beforeDispatch(ARM, true, true), false);
        g = new VerifiedAotEdge(START);
        g.beginFrame(0, START, false);
        expect(g.beforeDispatch(ARM, true, true), false);
        for (int i = 0; i < 7; i++) {
            g = started();
            g.afterDispatch(START, ARM, true, true);
            g.finishFrame(i==1?2:1, i==2?NEXT:ARM, i!=3);
            if (i==4) g.interrupt();
            g.beginFrame(i==5?0:1, ARM, i!=6);
            expect(g.beforeDispatch(ARM, true, true), i==0);
            if (i==0) expect(g.enterBody(ARM), true);
        }
        System.out.println("Verified AOT edge adjacency: " + checks + " checks");
    }
}
