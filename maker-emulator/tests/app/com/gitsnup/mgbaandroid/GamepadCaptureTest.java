package com.gitsnup.mgbaandroid;

public final class GamepadCaptureTest {
    private static int checks;
    private static void check(boolean b,String why){checks++;if(!b)throw new AssertionError(why);}
    private static final class Old {
        int pressed;
        void down(int code){pressed=code;}
        boolean up(int code,boolean canceled){return pressed==code&&!canceled;}
    }
    public static void main(String[] args){
        Old legacy=new Old();
        legacy.down(96);
        check(!legacy.up(96,true)&&legacy.up(96,false),"confirm old listener wrongly accepts orphan UP after cancellation");
        GamepadCapture s=new GamepadCapture();
        s.down(96,100,0,false);
        check(!s.up(96,100,true),"canceled UP accepted");
        check(!s.up(96,100,false),"late duplicate after cancel authorized");
        s.down(96,102,1,false);
        check(!s.up(96,102,false),"repeat with no original DOWN authorized");
        s.down(96,103,0,true);
        check(!s.up(96,103,false),"canceled DOWN authorized");
        s.down(96,104,0,false);
        check(!s.up(96,106,false),"orphan UP from different press authorized");
        check(!s.up(96,104,false),"abandoned DOWN revived");
        s.down(96,107,0,false);
        s.clear(); // Android dialog temporarily loses focus.
        check(!s.up(96,107,false),"press crossed window focus loss");
        s.down(96,109,0,false);
        check(!s.up(97,109,false),"different button completed press");
        s.down(96,109,1,false);
        check(s.up(96,109,false),"legitimate press with auto-repeat failed");
        s.down(96,110,0,false);
        check(!s.up(96,110,false),"dismissed chooser could commit twice");
        GamepadCapture reattached=new GamepadCapture();
        reattached.down(96,200,0,false);
        reattached.clear(); // The previous capture was invalidated by a focus/lifecycle cut.
        reattached.down(96,210,0,false);
        check(!reattached.up(96,200,false),"old release cannot authorize a new gesture");
        check(reattached.up(96,210,false),"old release discarded the fresh down");
        GamepadCapture canceledOld=new GamepadCapture();
        canceledOld.down(96,220,0,false);
        check(!canceledOld.up(96,219,true),"old canceled release cannot authorize a new gesture");
        check(canceledOld.up(96,220,false),"old canceled release discarded a current press");
        GamepadCapture crossed=new GamepadCapture();
        crossed.down(96,300,0,false);
        crossed.down(97,301,0,true);
        check(!crossed.up(97,301,false),"canceled second button cannot authorize");
        check(crossed.up(96,300,false),"canceled second button erased the eligible press");
        GamepadCapture sameKey=new GamepadCapture();
        sameKey.down(96,310,0,false);
        sameKey.down(96,309,0,true);
        sameKey.down(96,308,0,false);
        check(!sameKey.up(96,308,false),"delayed initial DOWN replaced a newer press");
        check(sameKey.up(96,310,false),"delayed DOWN erased newer press");
        GamepadCapture exactCancel=new GamepadCapture();
        exactCancel.down(96,320,0,false);
        exactCancel.down(96,320,1,true);
        check(!exactCancel.up(96,320,false),"exact canceled repeated DOWN did not retire press");
        System.out.println("PASS remap cancellation, orphan release, exact downTime, focus reset and one-shot; checks="+checks);
    }
}
