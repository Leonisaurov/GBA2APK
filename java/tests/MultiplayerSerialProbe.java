package com.gba2apk.game;

public final class MultiplayerSerialProbe {
    static void check(boolean condition,String context){if(!condition)throw new AssertionError(context);}
    static void data(MultiplayerSerial p,int a,int b){
        check(p.readReceive(0)==a&&p.readReceive(1)==b&&p.readReceive(2)==0xffff&&p.readReceive(3)==0xffff,"receive slots");
    }
    public static void main(String[] args){
        final int mode=MultiplayerSerial.MODE|MultiplayerSerial.IRQ, start=MultiplayerSerial.BUSY;
        MultiplayerSerial parent=new MultiplayerSerial(false),child=new MultiplayerSerial(true);
        check(!parent.writeControl(mode|start|3),"parent waits for readiness");
        check(!child.writeControl(mode|3|start),"child cannot start");
        parent.setPeerReady(true);child.setPeerReady(true);
        check(parent.baudIndex()==3&&(parent.readControl()&MultiplayerSerial.READY)!=0,"config/ready");
        check((child.readControl()&MultiplayerSerial.CHILD)!=0&&(parent.readControl()&MultiplayerSerial.CHILD)==0,"roles");
        check(parent.writeControl(mode|start|3),"ready parent requests start");
        parent.writeReceive(0,0x1111);child.writeReceive(3,0x7654);
        parent.writeSend(0xface);child.writeSend(0x1337);
        int a=parent.begin(1),b=child.begin(1);
        check(a==0xface&&b==0x1337&&parent.busy()&&child.busy(),"latch send and enter busy");
        data(parent,0xffff,0xffff);data(child,0xffff,0xffff);
        parent.writeSend(0x8888);child.writeSend(0x9999);
        check(parent.begin(2)==-1&&!parent.writeControl(mode|start),"no nested round");
        check(!child.complete(2,a,b)&&!parent.complete(1,0x10000,b),"reject future/invalid data");
        check(!parent.complete(1,a^1,b)&&!child.complete(1,a,b^1),"local outgoing word cannot be overwritten by a peer");
        check(!parent.takeInterrupt()&&!child.takeInterrupt(),"no early IRQ");
        check(parent.complete(1,a,b)&&child.complete(1,a,b),"publish both receive sets");
        data(parent,0xface,0x1337);data(child,0xface,0x1337);
        check((child.readControl()&0x30)==0x10&&!parent.busy()&&!child.busy(),"ID and idle");
        check(parent.takeInterrupt()&&child.takeInterrupt()&&!parent.takeInterrupt()&&!child.takeInterrupt(),"each IRQ exactly once");
        check(parent.begin(1)==-1&&!parent.complete(1,0,0),"retired round cannot replay");
        check(parent.begin(2)==0x8888&&child.begin(2)==0x9999,"fresh round uses fresh send words");
        child.writeControl(MultiplayerSerial.MODE); // IRQ disabled before completion.
        parent.setPeerReady(false);child.setPeerReady(false);
        check((parent.readControl()&0xc8)==0x40&&(child.readControl()&0xc8)==0x40,"disconnect terminates active transfer with error");
        check(parent.takeInterrupt()&&!child.takeInterrupt(),"completion respects current IRQ enable");
        check(!parent.complete(2,1,2)&&!parent.writeControl(mode|start),"stale transfer ignored");
        parent.setPeerReady(true);check(parent.begin(3)==0x8888,"reconnect with new round");
        parent.writeRcnt(0x8000);
        check(!parent.enabled()&&!parent.busy()&&!parent.complete(3,0,0),"non-SIO mode ignores pending transfer");
        parent.writeRcnt(0);parent.writeControl(mode);
        check(!parent.ready()&&parent.begin(4)==-1,"mode re-entry needs explicit peer readiness");
        parent.setPeerReady(true);
        check(parent.begin(3)==-1&&parent.begin(4)==0x8888,"mode switch cannot revive previous sequence");
        System.out.println("PASS two GBA multiplayer register states, data latching, IRQ, stale frames and disconnect");
    }
}
