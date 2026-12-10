package app.gbamaker.player;

import static app.gbamaker.player.InputRouter.*;

public final class InputRouterTest {
    private static int checks;
    private static void eq(int expected,int actual) {
        checks++;
        if (expected != actual) throw new AssertionError("mask "+actual+" != "+expected+" check "+checks);
    }
    private static void yes(boolean value) { eq(1,value?1:0); }
    private static void no(boolean value) { eq(0,value?1:0); }
    private static void invalid(Runnable f) {
        checks++;
        try { f.run(); } catch (IllegalArgumentException expected) { return; }
        throw new AssertionError("invalid mapping accepted");
    }

    public static void main(String[] args) {
        InputRouter p=new InputRouter();
        eq(0,p.mask());
        eq(ALL,A|B|SELECT|START|RIGHT|LEFT|UP|DOWN|R|L);
        no(p.key(1,9,true));
        no(p.axis(1,0,1));
        p.bindKey(1,9,A);
        p.bindKey(2,9,B);
        p.bindKey(2,10,B);
        p.setTouch(33,A|UP);
        p.setTouch(34,RIGHT);
        yes(p.key(1,9,true));
        yes(p.key(1,9,true)); // Android key repeat cannot over-count.
        yes(p.key(2,9,true));
        yes(p.key(2,10,true));
        eq(A|B|UP|RIGHT,p.mask());
        p.setTouch(33,0); // Controller still holds A.
        eq(A|B|RIGHT,p.mask());
        yes(p.key(2,9,false)); // Another physical key still holds B.
        eq(A|B|RIGHT,p.mask());
        p.bindKey(1,9,A); // idempotent preference apply
        eq(A|B|RIGHT,p.mask());
        p.bindKey(1,9,START);
        eq(B|RIGHT,p.mask());
        yes(p.key(1,9,true));
        eq(B|RIGHT|START,p.mask());
        p.clearTouch();
        eq(B|START,p.mask());
        p.bindKey(2,10,0);
        no(p.key(2,10,true));
        eq(START,p.mask());
        p.bindAxis(1,0,LEFT,RIGHT,.5f,.3f);
        p.bindAxis(1,1,UP,DOWN,.5f,.3f);
        p.bindAxis(2,15,LEFT,RIGHT,.5f,.3f); // hat/D-pad input via same API
        yes(p.axis(1,0,-.49f));
        eq(START,p.mask());
        p.axis(1,0,-.5f);
        p.axis(1,1,-.6f);
        eq(START|UP|LEFT,p.mask());
        p.axis(1,0,-.31f);
        eq(START|UP|LEFT,p.mask());
        p.axis(2,15,1);
        eq(START|UP,p.mask());
        p.setTouch(4,DOWN);
        eq(START,p.mask());
        p.axis(1,0,-.3f);
        eq(START|RIGHT,p.mask());
        p.axis(1,0,-1);
        p.axis(1,0,1); // sign reversal with no neutral sample
        eq(START|RIGHT,p.mask());
        p.axis(1,0,Float.NaN);
        p.disconnect(2);
        no(p.axis(2,15,1));
        eq(START,p.mask());
        p.setTouch(4,0);
        eq(START|UP,p.mask());
        p.axis(1,1,Float.POSITIVE_INFINITY);
        eq(START,p.mask());
        p.bindAxis(1,2,0,R,.8f,.3f);
        p.axis(1,2,-1);
        eq(START,p.mask());
        p.axis(1,2,.81f);
        eq(START|R,p.mask());
        p.releaseAll();
        eq(0,p.mask());
        yes(p.key(1,9,true));
        yes(p.axis(1,2,1));
        eq(START|R,p.mask());
        p.bindAxis(1,2,0,0,.8f,.3f);
        no(p.axis(1,2,1));
        eq(START,p.mask());
        p.disconnect(1);
        no(p.key(1,9,true));
        eq(0,p.mask());
        invalid(() -> p.bindAxis(1,0,LEFT,RIGHT,.4f,.4f));
        invalid(() -> p.bindAxis(1,0,LEFT,RIGHT,Float.NaN,.3f));
        invalid(() -> p.bindKey(1,0,A|B));
        invalid(() -> p.setTouch(1,1024));
        System.out.println("PASS InputRouter: "+checks+" checks");
    }
}
