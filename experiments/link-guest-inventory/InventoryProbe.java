package com.gba2apk.game;
import java.util.ArrayDeque;
public final class InventoryProbe {
    private static final int INV=0x02000000,CONFIRMED=INV+4,ERROR=INV+8,
        SIO=0x04000128,IF=0x04000202,MODE=MultiplayerSerial.MODE|MultiplayerSerial.IRQ;
    private static final class Lane implements MultiplayerSession.Mailbox {
        final ArrayDeque<byte[]> q=new ArrayDeque<>();
        Lane peer;
        boolean open=true;
        public boolean isOpen(){return open;}
        public boolean offer(byte[] bytes){return open&&peer.open&&peer.q.offer(bytes);}
        public byte[] poll(){return q.poll();}
    }
    private static void expect(boolean b,String why){if(!b)throw new AssertionError(why);}
    private static Game boot(int value,boolean child,Lane lane){
        Game g=new Game(new byte[0]);g.R[0]=value;g.R[2]=MODE;
        if(lane!=null)g.attachMultiplayer(child,lane);
        return g;
    }
    private static void frame(Game g){g.stepLogicFrame(350000);}
    private static void seed(Game a,Game b){
        for(int i=0;i<3;i++){frame(a);frame(b);}
        expect(a.rw(INV)==100&&b.rw(INV)==100,"guest initialized inventory");
    }
    private static void start(Game g){
        g.keys(1);frame(g);g.keys(0);
    }
    private static void control(Game g){
        expect(g.rw(INV)==100&&g.rw(CONFIRMED)==0,"unconfirmed input cannot modify inventory");
    }
    private static Game[] connected(Lane p,Lane c){
        p.peer=c;c.peer=p;
        Game host=boot(49,false,p),child=boot(34,true,c);seed(host,child);
        expect((host.rh(SIO)&8)!=0&&(child.rh(SIO)&8)!=0,"guest connection readiness");
        return new Game[]{host,child};
    }
    public static void main(String[] args){
        expect(Program.NO_CARTRIDGE,"no-cartridge output");
        Lane p=new Lane(),c=new Lane();Game[] pair=connected(p,c);
        start(pair[0]);control(pair[0]);control(pair[1]);
        for(int i=0;i<4;i++){frame(pair[1]);frame(pair[0]);}
        expect(pair[0].rw(INV)==134&&pair[1].rw(INV)==149&&
            pair[0].rw(CONFIRMED)==1&&pair[1].rw(CONFIRMED)==1,"guest consumed exact peer inventory payload");
        expect((pair[0].rh(IF)&128)==0&&(pair[1].rh(IF)&128)==0,"guest acknowledged IF");
        expect(pair[0].rw(ERROR)==0&&pair[1].rw(ERROR)==0,"positive was never an error path");
        frame(pair[0]);frame(pair[1]);
        expect(pair[0].rw(INV)==134&&pair[1].rw(INV)==149,"no duplicate apply");
        Game a=boot(49,false,null),b=boot(34,true,null);seed(a,b);start(a);
        for(int i=0;i<4;i++){frame(b);frame(a);}
        control(a);control(b);
        p=new Lane();c=new Lane();pair=connected(p,c);start(pair[0]);
        frame(pair[1]);control(pair[1]);
        expect((pair[1].rh(SIO)&MultiplayerSerial.BUSY)!=0,"cut targets in-flight round");
        p.open=c.open=false;
        for(int i=0;i<3;i++){frame(pair[0]);frame(pair[1]);}
        control(pair[0]);control(pair[1]);
        expect(pair[0].rw(ERROR)==0x2a&&pair[1].rw(ERROR)==0x2a,"guest observed aborted exchange");
        System.out.println("PASS guest consumed SIO slots: inventories 100→134/149; no-link/cut stayed 100; IF acknowledged, no duplicate");
    }
}
