package com.gitsnup.mgbaandroid;

import com.gitsnup.mgbaandroid.ChatOwnerTest.Rig;
import java.nio.ByteBuffer;

final class KeyboardOwnerTest {
    private static long generation=199;
    private static void ok(boolean value,String stage){if(!value)throw new AssertionError(stage);}
    private static Rig rig(){
        Rig r=new Rig(true,true);
        r.x.busy=r.y.busy=true;
        r.x.generation=r.y.generation=++generation;
        r.b.x=4;r.grant();r.ticks(12,16);
        return r;
    }
    private static void open(Rig r){
        r.a.stage=4;r.ticks(1,16);
        ok(r.x.busyCount==1&&r.y.busyCount==0,"OPEN");
        r.a.stage=5;r.a.frozen=true;
    }
    private static void overlappingKeyboards(boolean guestReturnsFirst){
        Rig r=rig();
        r.a.stage=r.b.stage=4;
        r.ticks(1,16);
        ok(r.x.busyCount==1&&r.y.busyCount==1,"both independent keyboard opens");
        r.a.stage=r.b.stage=5;
        r.a.frozen=r.b.frozen=true;
        r.ticks(140,16);
        ok(!r.A.retired()&&!r.B.retired(),"both local leases survive stopped heartbeats");
        int aPos=r.x.positions,bPos=r.y.positions;
        r.a.text(1);r.b.text(1);
        ChatOwnerTest.Native first=guestReturnsFirst?r.b:r.a, second=guestReturnsFirst?r.a:r.b;
        ChatOwnerTest.Wire firstWire=guestReturnsFirst?r.y:r.x, secondWire=guestReturnsFirst?r.x:r.y;
        first.stage=6;first.frozen=false;r.ticks(18,16);
        ok(firstWire.busyCount==2&&secondWire.busyCount==1,"only first keyboard returned");
        ok(r.x.positions==aPos&&r.y.positions==bPos&&r.x.sent==0&&r.y.sent==0,
                "first return cannot resume while other keyboard remains open");
        second.stage=6;second.frozen=false;r.ticks(1,16);
        ok(secondWire.busyCount==2&&r.x.sent==0&&r.y.sent==0,"second return still requires fresh field");
        r.a.stage=r.b.stage=0;r.ticks(36,16);
        ok(!r.A.retired()&&!r.B.retired()&&r.x.sent==1&&r.y.sent==1&&r.a.acks==1&&r.b.acks==1,
                "each confirmed outbox sent and ACKed exactly once");
        ok(ChatOwnerTest.hello(r.A.pollChatNotice())&&ChatOwnerTest.hello(r.B.pollChatNotice())
                &&r.A.pollChatNotice()==null&&r.B.pollChatNotice()==null,"both owners receive one message");
    }
    private static void stationaryPositionBeforeKeyboardOpen(boolean moved,boolean old) {
        Rig r=rig();
        ok(r.y.incoming.isEmpty(),"drained peer queue");
        for(int i=0;i<6&&r.y.incoming.isEmpty();i++)r.A.pulse(r.now+=16);
        ok(r.y.incoming.size()==1&&r.y.incoming.peek()[0]==3,"an earlier stationary position is queued");
        r.a.stage=4;r.A.pulse(r.now+=16);
        ok(r.y.incoming.size()==2&&r.x.busyCount==1,"start follows the stationary position in FIFO order");
        r.a.stage=5;r.a.frozen=true;
        if(moved)r.b.x=20;
        if(old){r.b.frozen=true;r.now+=251;}
        int prior=r.y.positions;
        r.B.pulse(r.now+=16);
        if(old)r.b.frozen=false;
        r.ticks(20,16);
        if(moved||old)ok(r.y.positions>prior,"no admission when contact has moved or expired");
        else{
            ok(r.y.positions==prior&&r.y.incoming.isEmpty(),
                "same-tile presence before START wrongly interrupted quiet admission");
            r.a.stage=6;r.a.frozen=false;
            r.ticks(1,16);r.a.stage=0;r.ticks(36,16);
            ok(r.x.busyCount==2&&r.y.positions>prior&&!r.A.retired()&&!r.B.retired(),
                "paired return and fresh field resume normally");
        }
    }

    private static void skippedKeyboardSample(){
        Rig r=rig();
        r.a.stage=4;r.ticks(1,16);
        ok(r.x.busyCount==1,"accepted exact opening");
        // No editor-stage heartbeat is observed. An ordinary field stage
        // does not establish the paired return; nor does a stale marker.
        r.a.stage=0;r.ticks(8,16);
        int aPos=r.x.positions,bPos=r.y.positions;
        ok(r.x.busyCount==1&&r.x.sent==0,"ordinary field is no return receipt");
        r.a.stage=6;r.a.frozen=true;r.ticks(3,16);
        ok(r.x.busyCount==1&&r.x.positions==aPos&&r.y.positions==bPos,
                "a stale exact return does not resume the field");
        r.a.frozen=false;r.ticks(1,16);
        ok(r.x.busyCount==2&&r.x.sent==0&&r.a.acks==0,"fresh explicit return emits exactly one close");
        r.a.stage=0;r.ticks(36,16);
        ok(!r.A.retired()&&!r.B.retired()&&r.x.busyCount==2&&r.x.positions>aPos&&r.y.positions>bPos,
                "rapid close with missed typing stage still resumes fresh presence");
        ok(r.A.pollChatNotice()==null&&r.B.pollChatNotice()==null,
                "resumption never invents a text receipt");
    }

    private static void openingUsesCurrentFieldWhenAvailable(){
        for(int mode=0;mode<3;mode++){
            Rig r=rig();
            r.a.stage=4;
            if(mode==0)r.a.x=30;
            if(mode==1)r.a.map=8;
            if(mode==2)r.a.fieldHidden=true;
            r.ticks(1,16);
            if(mode==2)ok(r.x.busyCount==1,"the exact hidden opener can use recent adjacency");
            else{
                ok(r.x.busyCount==0,"live nonadjacent field must override remembered adjacency: "+mode);
                r.a.stage=0;r.ticks(12,16);
                ok(!r.A.retired()&&!r.B.retired(),"contradicted opening must not drop play");
            }
        }
    }

    static void check(){
        openingUsesCurrentFieldWhenAvailable();
        System.out.println("PASS actual field overrides remembered keyboard contact; hidden opener retains recent proof");
        skippedKeyboardSample();
        System.out.println("PASS fresh explicit keyboard return closes a lease even if typing was not sampled");
        stationaryPositionBeforeKeyboardOpen(false,false);
        stationaryPositionBeforeKeyboardOpen(true,false);
        stationaryPositionBeforeKeyboardOpen(false,true);
        System.out.println("PASS ordered stationary heartbeat before keyboard START preserves only fresh adjacency");
        overlappingKeyboards(false);
        overlappingKeyboards(true);
        System.out.println("PASS overlapping co-op keyboards stay quiet in either return order");
        Rig r=rig();open(r);
        byte[] start=r.x.lastBusy.clone();
        int aP=r.x.positions,bP=r.y.positions,aM=r.a.publishes,bM=r.b.publishes,reads=r.a.reads;
        r.ticks(220,16);
        ok(!r.A.retired()&&!r.B.retired(),"more than 120 frames and 2.5 seconds");
        ok(r.x.positions==aP&&r.y.positions==bP&&r.a.publishes==aM&&r.b.publishes==bM,"no position");
        r.a.text(1);
        r.y.incoming.add(start);
        r.ticks(20,16);
        ok(r.a.reads==reads&&r.a.acks==0&&r.x.sent==0,"no text or ack");
        r.a.stage=6;r.a.frozen=false;
        r.ticks(1,16);
        ok(r.x.busyCount==2&&r.x.sent==0,"return alone is not send");
        r.a.stage=0;r.ticks(36,16);
        ok(r.x.sent==1&&r.a.acks==1&&ChatOwnerTest.hello(r.B.pollChatNotice())&&r.B.pollChatNotice()==null,"fresh field and once");
        r.y.incoming.add(start);
        int previous=r.y.positions;
        r.ticks(18,16);
        ok(!r.B.retired()&&r.y.positions>previous&&r.x.sent==1,"replay after return");

        Rig expired=rig();open(expired);
        byte[] replay=expired.x.lastBusy.clone();
        expired.ticks(1000,19);expired.y.incoming.add(replay);expired.ticks(60,19);
        ok(expired.A.retired()&&expired.B.retired()&&expired.x.sent==0,"fixed deadline despite replay");
        Rig disconnected=rig();open(disconnected);
        disconnected.x.closed=true;disconnected.y.closed=true;
        disconnected.ticks(1,16);
        ok(disconnected.A.retired()&&disconnected.B.retired(),"close");
        Rig restored=rig();restored.y.incoming.add(start);
        int prior=restored.y.positions;
        restored.ticks(18,16);
        ok(!restored.A.retired()&&!restored.B.retired()&&restored.y.positions>prior,"old epoch denied");
        open(restored);restored.ticks(220,16);
        ok(!restored.A.retired()&&!restored.B.retired(),"new exact grant usable");

        Rig remoteOnly=rig();open(remoteOnly);remoteOnly.b.frozen=true;
        remoteOnly.ticks(125,16);ok(remoteOnly.B.retired(),"remote cannot waive local watchdog");
        Rig wrongEpoch=rig();
        byte[] forged=ByteBuffer.allocate(16).putInt(0x48010100).putInt(2).putInt(3)
            .putInt((int)(wrongEpoch.x.generation+1)).array();
        wrongEpoch.y.incoming.add(forged);
        int live=wrongEpoch.y.positions;
        wrongEpoch.ticks(18,16);
        ok(!wrongEpoch.B.retired()&&wrongEpoch.y.positions>live,"wrong epoch ignored");
        Rig distantOffer=rig();distantOffer.b.x=20;distantOffer.ticks(30,16);
        byte[] farStart=ByteBuffer.allocate(16).putInt(0x48010100).putInt(2).putInt(1)
            .putInt((int)distantOffer.x.generation).array();
        distantOffer.y.incoming.add(farStart);
        live=distantOffer.y.positions;
        distantOffer.ticks(18,16);
        ok(!distantOffer.B.retired()&&distantOffer.y.positions>live,"remote START also needs contact");
        Rig noNegotiation=rig();noNegotiation.x.busy=noNegotiation.y.busy=false;
        noNegotiation.a.stage=4;noNegotiation.ticks(1,16);noNegotiation.a.stage=5;
        noNegotiation.a.frozen=true;noNegotiation.ticks(220,16);
        ok(noNegotiation.A.retired()&&noNegotiation.x.busyCount==0,"requires dedicated negotiation");
        Rig far=rig();far.b.x=10;far.ticks(30,16);
        far.a.stage=4;far.ticks(1,16);far.a.stage=5;far.a.frozen=true;far.ticks(125,16);
        ok(far.A.retired()&&far.x.busyCount==0,"requires adjacent scene");
        System.out.println("PASS long keyboard pause, fresh scene return, one send, expiry/replay/disconnect and wrong peer");
    }
}
