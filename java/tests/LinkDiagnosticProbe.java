package com.gba2apk.game;

import java.net.InetAddress;

public final class LinkDiagnosticProbe {
    private static final int BLUE=0xff0000ff,YELLOW=0xffffff00,GREEN=0xff00ff00,RED=0xffff0000;
    private static void expect(boolean yes,String reason){if(!yes)throw new AssertionError(reason);}
    private static int color(Game g){return g.pixels()[0];}
    private static void step(Game g){g.stepFrame(350000);}
    private static void drive(Game first,Game second,int a,int b)throws Exception{
        long time=System.nanoTime()+4_000_000_000L;
        while(color(first)!=a||color(second)!=b){
            step(first);step(second);
            if(System.nanoTime()-time>=0)throw new AssertionError(String.format("colors %08x/%08x",color(first),color(second)));
            Thread.sleep(1);
        }
    }
    private static void result(Game g,int role){
        expect(g.rw(0x02000000)==0x7e19ca21&&g.rw(0x02000004)==-1,"guest captured all slots");
        expect((g.rw(0x02000008)&0xc4)==role&&(g.rw(0x0200000c)&0x80)!=0,"guest captured role, BUSY clear and IRQ");
    }
    private static void test(boolean reversed,boolean wrongRoles)throws Exception{
        InetAddress local=InetAddress.getByName("127.0.0.1");
        try(TcpLink.Listener listener=TcpLink.listen(local,0);
            LinkMailbox client=new LinkMailbox(TcpLink.connect(local,listener.port(),2000));
            LinkMailbox host=new LinkMailbox(listener.accept())){
            Game a=new Game(new byte[0]),b=new Game(new byte[0]);
            a.attachMultiplayer(reversed,reversed?client:host);
            b.attachMultiplayer(!reversed,reversed?host:client);
            drive(a,b,BLUE,BLUE);
            int keyA=reversed?2:1,keyB=reversed?1:2;
            if(wrongRoles){keyA=3-keyA;keyB=3-keyB;}
            a.keys(keyA);b.keys(keyB);
            drive(a,b,wrongRoles?RED:GREEN,wrongRoles?RED:GREEN);
            if(wrongRoles){
                expect(a.rw(0x02000000)==0&&b.rw(0x02000000)==0,"wrong roles did not record a valid transfer");
            }else{
                result(a,reversed?4:0);result(b,reversed?0:4);
            }
        }
    }
    public static void main(String[] args)throws Exception{
        expect(Program.NO_CARTRIDGE,"use translated program, no ROM");
        Game local=new Game(new byte[0]);step(local);step(local);
        expect(color(local)==BLUE,String.format("guest awaits explicit role %08x PAL=%04x DISP=%04x KEY=%04x pc=%08x",color(local),local.rh(0x05000000),local.rh(0x04000000),local.rh(0x04000130),local.pc()));
        local.keys(3);step(local);step(local);
        expect(color(local)==BLUE,"both buttons must not choose a role");
        local.keys(1);step(local);step(local);
        expect(color(local)==YELLOW&&local.rw(0x02000000)==0,"missing peer is not a green result");
        test(false,false);test(true,false);test(false,true);
        System.out.println("PASS rendered link diagnostic: TCP both roles, guest MMIO, wrong-role and no-peer controls");
    }
}
