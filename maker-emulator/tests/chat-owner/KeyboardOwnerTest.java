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
    static void check(){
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
        ok(r.x.sent==1&&r.a.acks==1&&"Hello".equals(r.B.pollChatNotice())&&r.B.pollChatNotice()==null,"fresh field and once");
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
