package com.gitsnup.mgbaandroid;

import java.util.concurrent.atomic.AtomicBoolean;
import static com.gitsnup.mgbaandroid.ChatOwnerTest.Rig;
import static com.gitsnup.mgbaandroid.ChatOwnerTest.ok;

final class OwnerSeamTest {
    private static OwnerGate.Scope scope(long grant,long session,int content) {
        byte[] p=new byte[32];p[0]=(byte)content;
        return new OwnerGate.Scope(grant,session,p);
    }

    private static OwnerGate.Word witness(OwnerGate.Scope s,int role,int round,int content) {
        byte[] p=new byte[32];p[8]=(byte)content;
        return new OwnerGate.Word(s,round,role,2,p);
    }

    public static void main(String[] args)throws Exception {
        Rig r=new Rig(true,true);
        // Execute exactly the Owner pulse and consent flow we ship, with a synthetic Core/Link.
        r.ticks(3);
        ok(r.A.labWitnessGrant==0&&r.B.labWitnessGrant==0);
        r.a.choose(2,4);r.ticks(3);
        ok(r.A.labWitnessGrant==0&&r.B.labWitnessGrant==0);
        r.b.choose(1,1);r.ticks(36);
        long grant=r.A.labWitnessGrant;
        ok(grant>0&&grant==r.B.labWitnessGrant&&r.a.publishes>0&&r.b.publishes>0);
        // 71 is a deliberately synthetic separately negotiated transport epoch; never reuse chat epoch.
        OwnerGate.Scope scope=scope(grant,71,3);
        OwnerGate.Word a=witness(scope,0,5,9),b=witness(scope,1,5,9);
        OwnerGate first=new OwnerGate(scope,0);
        ok(!first.begin(grant,false,true,a)&&!first.begin(grant,true,false,a));
        ok(first.begin(grant,true,true,a)&&first.state()==OwnerGate.State.LOCKED);
        ok(!first.claimReady(true,true));
        ok(first.peer(b,true)&&first.claimReady(true,true)&&!first.claimReady(true,true));
        for(OwnerGate.Word wrong:new OwnerGate.Word[]{
                witness(scope(grant+1,71,3),1,5,9),witness(scope(grant,72,3),1,5,9),
                witness(scope(grant,71,4),1,5,9),witness(scope,1,4,9),
                witness(scope,1,5,8),witness(scope,0,5,9)}) {
            OwnerGate bad=new OwnerGate(scope,0);
            ok(bad.begin(grant,true,true,a)&&!bad.peer(wrong,true));
            ok(bad.state()==OwnerGate.State.FENCED&&!bad.peer(b,true)&&!bad.claimReady(true,true));
        }
        OwnerGate gate=new OwnerGate(scope,0);
        ok(gate.begin(grant,true,true,a)&&gate.peer(b,true));
        AtomicBoolean rejected=new AtomicBoolean();
        Thread worker=new Thread(()->{try{gate.claimReady(true,true);}catch(IllegalStateException denied){rejected.set(true);}});
        worker.start(); worker.join(); ok(rejected.get());
        r.x.closed=true;r.ticks(1);ok(r.A.retired()&&r.A.labWitnessGrant==0);
        gate.disconnect();ok(!gate.claimReady(true,true)&&gate.state()==OwnerGate.State.FENCED);

        // On current wire versions, invented checkpoint data never becomes negotiated.
        Rig ordinary=new Rig(true,true);ordinary.grant();
        byte[] invented=new byte[60];invented[0]=0x49;
        ok(!CoopChatFraming.valid(false,invented)&&!CoopChatFraming.valid(true,invented));
        // The legacy 16-byte transport may frame unknown payloads, but its Owner retires and cannot write it.
        byte[] legacy=new byte[16];legacy[0]=0x49;
        int before=ordinary.b.publishes;
        ordinary.y.incoming.add(legacy);ordinary.ticks(1);
        ok(ordinary.B.retired()&&ordinary.b.publishes==before&&ordinary.B.labWitnessGrant==0);
        System.out.println("PASS exact Maker Owner synthetic consent/HELLO seam, same-round two-sided witness, no replay/unilateral claim, existing wire remains closed");
    }
}
