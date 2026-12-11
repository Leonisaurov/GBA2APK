package com.gitsnup.mgbaandroid;

final class FrameFenceTest {
    private static void ok(boolean v,String reason){if(!v)throw new AssertionError(reason);}
    private static FrameFence.Round round(long epoch,int turn,int role,int change) {
        byte[] h=new byte[32];h[4]=(byte)change;
        return new FrameFence.Round(epoch,4,turn,role,h);
    }
    private static DirectActivity rig() {
        DirectActivity a=new DirectActivity();
        a.fence.park(round(11,7,0,9),true,100,1000);
        return a;
    }
    private static void quiet(DirectActivity a,String why) {
        ok(a.nativeFrames==0&&a.nativeAudio==0&&a.nativeSaves==0&&a.nativeLoads==0&&
            a.motion.calls==0&&a.rumble.calls==0&&a.input.calls==0&&a.rewinds==0&&a.display.drawn==0,why);
    }
    public static void main(String[] args) {
        DirectActivity a=rig();
        for(int i=0;i<121;i++)a.at(100+i);
        quiet(a,"typed pump must not advance the game, standard owner or autosave while parked");
        ok(a.pump.polled==121&&a.verifyReads==0&&a.queue.delayed==121&&a.queue.normal==0,"over legacy 120-pulse timeout");
        a.retireOrdinaryCoop();
        a.at(300);
        a.trySaveOrLoad(false);a.trySaveOrLoad(true);a.tryRewind();
        quiet(a,"retire must not release controls");
        ok(a.fence.retired()&&a.linkControlsLocked(),"fence survives released ordinary co-op");
        a.pump.open=true;a.packet(new FrameFence.Peer(round(11,7,1,9),true));a.at(310);
        quiet(a,"no stale checkpoint after reconnect");

        for(FrameFence.Peer p:new FrameFence.Peer[]{
             new FrameFence.Peer(round(11,7,1,9),false),new FrameFence.Peer(round(12,7,1,9),true),
             new FrameFence.Peer(round(11,6,1,9),true),new FrameFence.Peer(round(11,7,0,9),true),
             new FrameFence.Peer(round(11,7,1,8),true)}) {
            DirectActivity b=rig();b.packet(p);b.at(110);
            quiet(b,"unconfirmed/wrong round must not start a frame");
            ok(b.fence.retired()&&b.verifyReads==0,"wrong scope cannot request native-readback");
        }
        DirectActivity stale=rig();
        stale.ownExact=false;stale.packet(new FrameFence.Peer(round(11,7,1,9),true));stale.at(111);
        quiet(stale,"peer agreement cannot replace local checkpoint evidence");
        ok(stale.verifyReads==1&&stale.fence.retired(),"stale local state closes fence");
        DirectActivity expired=rig();expired.at(1100);
        quiet(expired,"expiry doesn't unlock gameplay");
        ok(expired.fence.retired()&&expired.pump.polled==0,"bounded timeout rejects even before polling");

        DirectActivity conflict=rig();
        for(int i=0;i<4;i++)conflict.packet(new FrameFence.Peer(round(11,7,1,9),true));
        conflict.packet(new FrameFence.Peer(round(11,8,1,9),true));
        conflict.at(210);conflict.at(211);
        quiet(conflict,"conflict on the other side of the poll budget must not pass");
        ok(conflict.fence.retired()&&conflict.verifyReads==0,"budget does not bypass scope");

        DirectActivity elected=rig();
        for(int i=0;i<6;i++)elected.packet(new FrameFence.Peer(round(11,7,1,9),true));
        elected.at(280);
        quiet(elected,"do not resume through an unread typed queue backlog");
        ok(elected.pump.polled==4&&elected.verifyReads==0,"truncate pump work, not evidence");
        elected.at(281);
        ok(elected.pump.polled==7&&elected.verifyReads==1&&elected.nativeFrames==1&&
            elected.nativeAudio==1&&elected.display.drawn==1&&elected.nativeSaves==0,
            "bounded transport and one scoped local frame; no forced save");
        elected.retireOrdinaryCoop();elected.at(290);
        elected.trySaveOrLoad(false);elected.trySaveOrLoad(true);elected.tryRewind();
        ok(elected.nativeFrames==1&&elected.linkControlsLocked()&&elected.nativeSaves==0&&
            elected.nativeLoads==0&&elected.rewinds==0,"same permit cannot advance second frame or unlock after retire");
        System.out.println("PASS exact DirectActivity tick fragment: typed pump while engine stopped, first local frame only after mutual readback, post-retire slots/rewind remain locked");
    }
}
