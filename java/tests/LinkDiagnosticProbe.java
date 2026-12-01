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
    private static VirtualMultiplayerCable.Device ready(){
        VirtualMultiplayerCable.Device d=new VirtualMultiplayerCable.Device();
        d.permitted=d.paired=d.usbNetwork=d.usbAddress=true;return d;
    }
    private static void denied(VirtualMultiplayerCable.Transport type,VirtualMultiplayerCable.Device blocked,
                               VirtualMultiplayerCable.Admission reason){
        expect(blocked.admit(type)==reason,"wrong simulated admission reason "+type);
        try{
            new VirtualMultiplayerCable(type,ready(),blocked,2,3);
            throw new AssertionError("blocked device opened virtual cable "+type);
        }catch(IllegalStateException expected){}
    }
    private static void tick(VirtualMultiplayerCable cable,Game p,Game c){
        cable.tick();step(p);step(c);
    }
    private static void virtual(VirtualMultiplayerCable.Transport type,boolean cut){
        VirtualMultiplayerCable cable=new VirtualMultiplayerCable(type,ready(),ready(),2,3);
        Game p=new Game(new byte[0]),c=new Game(new byte[0]);
        p.attachMultiplayer(false,cable.parent);c.attachMultiplayer(true,cable.child);
        step(p);step(c);expect(color(p)==BLUE&&color(c)==BLUE,"waiting for guest role "+type);
        p.keys(1);c.keys(2);
        tick(cable,p,c);tick(cable,p,c);
        expect(color(p)==YELLOW&&color(c)==YELLOW,"transport open alone doesn't pass "+type);
        int ticks=0;
        for(;ticks<80;ticks++){
            tick(cable,p,c);
            if(cut&&cable.parent.partialBytes()>0&&
                (p.rh(0x04000128)&0x80)!=0&&(c.rh(0x04000128)&0x80)!=0)
                break; // response has started but is not a full framing message
            if(!cut&&color(p)==GREEN&&color(c)==GREEN)break;
        }
        expect(ticks<80,"virtual guest didn't reach expected stage "+type);
        if(cut){
            expect(color(p)!=GREEN&&color(c)!=GREEN,"fragment reported as complete "+type);
            cable.cut();
            for(int i=0;i<4;i++)tick(cable,p,c);
            expect(color(p)==RED&&color(c)==RED,"in-flight loss must turn both red "+type);
            expect(p.rw(0x02000000)==0&&c.rw(0x02000000)==0,"aborted guest wrote no success "+type);
        }else{
            result(p,0);result(c,4);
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
        for(VirtualMultiplayerCable.Transport type:VirtualMultiplayerCable.Transport.values()){
            VirtualMultiplayerCable.Device blocked=ready();blocked.permitted=false;
            denied(type,blocked,VirtualMultiplayerCable.Admission.PERMISSION);
            blocked=ready();
            if(type==VirtualMultiplayerCable.Transport.BLUETOOTH){
                blocked.paired=false;denied(type,blocked,VirtualMultiplayerCable.Admission.PAIRING);
            }else{
                blocked.usbNetwork=false;denied(type,blocked,VirtualMultiplayerCable.Admission.USB_NETWORK);
                blocked=ready();blocked.usbAddress=false;
                denied(type,blocked,VirtualMultiplayerCable.Admission.USB_ADDRESS);
            }
            virtual(type,true);virtual(type,false); // after loss, a fresh guest session
            System.out.println("PASS rendered diagnostic over virtual "+type+": admission, fragmented loss and fresh session");
        }
        System.out.println("PASS rendered link diagnostic: TCP both roles, guest MMIO, wrong-role and no-peer controls");
    }
}
