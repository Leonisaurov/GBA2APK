package com.gba2apk.game;

import java.net.InetAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.ArrayDeque;
import java.util.function.BooleanSupplier;

public final class MultiplayerGameProbe {
    private static final int DATA=0x04000120, CTRL=0x04000128, SEND=0x0400012a, RCNT=0x04000134, IF=0x04000202;
    private static final int MODE=MultiplayerSerial.MODE|MultiplayerSerial.IRQ, BUSY=MultiplayerSerial.BUSY,
        READY=MultiplayerSerial.READY, ERROR=MultiplayerSerial.ERROR, IRQ=1<<7;
    private static final int START_PC=0x080000d0;
    private static final int P=0xca21,C=0x7e19;
    private static void expect(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    private static final class Queue implements MultiplayerSession.Mailbox {
        final ArrayDeque<byte[]> data=new ArrayDeque<>();
        Queue peer;
        boolean open=true;
        @Override public boolean isOpen(){return open;}
        @Override public boolean offer(byte[] message){return open&&peer.open&&peer.data.offer(message);}
        @Override public byte[] poll(){return data.poll();}
    }
    private static Game game(boolean child,MultiplayerSession.Mailbox mailbox,int word){
        Game g=new Game(new byte[0]);g.R[0]=word;g.R[2]=MODE;
        g.attachMultiplayer(child,mailbox);
        return g;
    }
    private static void frame(Game g){g.stepLogicFrame(350000);}
    private static void drive(Game a, Game b, BooleanSupplier done) throws Exception {
        long limit=System.nanoTime()+4_000_000_000L;
        while(!done.getAsBoolean()){
            frame(a);frame(b);
            if(System.nanoTime()-limit>=0)throw new AssertionError("game-thread session timed out");
            Thread.sleep(1);
        }
    }
    private static void start(Game p){
        p.R[2]=MODE|BUSY;p.R[15]=START_PC;frame(p);
        expect((p.rh(CTRL)&BUSY)!=0,"translated STRH starts serial transfer");
        expect((p.rh(IF)&IRQ)==0,"IRQ not asserted in soliciting block");
    }
    private static void done(Game g,int p,int c){
        expect(g.rw(DATA)==(c<<16|p)&&g.rw(DATA+4)==-1,"completed receive slots and empty participants");
        expect(g.rb(DATA)==(p&255)&&g.rb(DATA+1)==(p>>>8),"byte view");
        expect((g.rh(CTRL)&BUSY)==0&&(g.rh(IF)&IRQ)!=0,"busy cleared and SIO IF asserted");
    }
    private static void raw(){
        Game g=new Game(new byte[0]);
        g.ww(DATA,0x85a1ebea);g.wh(CTRL,MODE|BUSY);g.wb(SEND+1,0x7d);
        expect(g.rw(DATA)==0x85a1ebea&&g.rh(CTRL)==(MODE|BUSY|0x000c)&&g.rh(SEND)==0x7d00&&g.rh(IF)==0,
            "unconnected status without completing a bus transfer");
        Queue here=new Queue(),there=new Queue();here.peer=there;there.peer=here;
        g.attachMultiplayer(false,here);g.wh(RCNT,0x8000);
        g.ww(DATA,0x7567c3ff);g.wh(CTRL,0x1000|BUSY);g.wh(SEND,0x98a2);
        expect(g.rw(DATA)==0x7567c3ff&&g.rh(CTRL)==0x1080&&g.rh(SEND)==0x98a2&&g.rh(RCNT)==0x8000,
            "other SIO modes retain raw bus");
        frame(g);
        expect(there.data.isEmpty(),"no network messages in other modes");
        g.detachMultiplayer();
    }
    private static void memory() throws Exception {
        Queue pm=new Queue(),cm=new Queue();pm.peer=cm;cm.peer=pm;
        Game p=game(false,pm,P),c=game(true,cm,C);
        drive(p,c,()->(p.rh(CTRL)&READY)!=0&&(c.rh(CTRL)&READY)!=0);
        expect(p.rw(CTRL)==(P<<16|MODE|READY),"word view includes send and dynamic control");
        expect((c.rb(CTRL)&MultiplayerSerial.CHILD)!=0,"child role bit");
        c.wh(CTRL,MODE|BUSY);expect((c.rh(CTRL)&BUSY)==0&&pm.data.isEmpty(),"guest child cannot start");
        c.wh(DATA,0x1234);c.wb(DATA+1,0x9f);
        expect(c.rh(DATA)==0x9f34,"multi receive writes and byte merge");
        start(p);p.wh(SEND,0xffff);
        frame(c);expect((c.rh(CTRL)&BUSY)!=0&&c.rw(DATA)==-1,"child latches and clears slots");
        c.wb(SEND,0x51);
        expect((c.rh(IF)&IRQ)==0,"read/write cannot deliver IRQ without boundary");
        frame(p);frame(c);done(p,P,C);done(c,P,C);
        p.wb(IF,IRQ);c.wb(IF,IRQ);
        p.wh(SEND,P+1);start(p);
        cm.open=false;pm.open=false;frame(p);frame(c);
        expect((p.rh(CTRL)&(READY|BUSY|ERROR))==ERROR&&(p.rh(IF)&IRQ)!=0,"disconnect is visible, pending round aborted");
        p.wh(CTRL,0x1000);p.ww(DATA,0x87654321);
        expect(p.rw(DATA)==0x87654321&&p.rh(CTRL)==0x1000,"leaving mode restores default IO");
    }
    private static void controlAfterDetach()throws Exception{
        Queue pm=new Queue(),cm=new Queue();pm.peer=cm;cm.peer=pm;
        Game p=game(false,pm,P),c=game(true,cm,C);
        drive(p,c,()->(p.rh(CTRL)&READY)!=0&&(c.rh(CTRL)&READY)!=0);
        start(p);frame(c);frame(p);frame(c);done(c,P,C);
        int live=c.rh(CTRL);
        expect((live&(READY|MultiplayerSerial.CHILD|0x10))==(READY|MultiplayerSerial.CHILD|0x10),
            "child has wire readiness, role and ID before detach");
        c.wh(CTRL,live|2); // guest read-modify-write to change the baud bits
        expect((c.rh(CTRL)&3)==2&&(c.rh(CTRL)&READY)!=0,"connected baud change preserves live status");
        c.detachMultiplayer();cm.open=false;
        expect(c.rh(CTRL)==(MODE|2)&&(c.rw(CTRL)&0xffff)==(MODE|2),
            "raw MMIO after detach contains configuration but not stale READY, role or ID");
        expect((c.rh(IF)&IRQ)!=0,"already published guest IRQ remains readable");
        c.wh(IF,IRQ);
        Queue again=new Queue(),peer=new Queue();again.peer=peer;peer.peer=again;
        c.attachMultiplayer(false,again);
        expect(c.rh(CTRL)==(MODE|2)&&(c.rh(IF)&IRQ)==0,"reconnect starts as new role with no old status");
        c.detachMultiplayer();p.detachMultiplayer();
    }
    private static void mixedWidthControl()throws Exception{
        Queue pm=new Queue(),cm=new Queue();pm.peer=cm;cm.peer=pm;
        Game p=new Game(new byte[0]),c=new Game(new byte[0]);
        p.R[15]=0x080000e0;c.R[15]=0x080000e0; // translated status loop, no SIO writes
        p.wh(CTRL,0x1000);c.wh(CTRL,0x1000); // attach before multiplayer
        p.attachMultiplayer(false,pm);c.attachMultiplayer(true,cm);
        p.ww(DATA,0x325489ab);p.wb(CTRL,BUSY|2);
        p.wb(SEND,0x91);p.wb(SEND+1,0x82);
        c.wb(SEND,0x33);c.wb(SEND+1,0x44);
        expect(p.rw(DATA)==0x325489ab&&p.rh(CTRL)==0x1082&&p.rh(SEND)==0x8291,
            "before multiplayer the byte writes only affect raw registers");
        p.wb(CTRL+1,MODE>>>8);c.wb(CTRL+1,MODE>>>8);
        expect(p.rw(DATA)==-1&&(p.rh(CTRL)&BUSY)==0&&(p.rh(CTRL)&3)==2&&(p.rh(IF)&IRQ)==0,
            "enter by high byte: no inherited normal data, start bit or IRQ");
        drive(p,c,()->(p.rh(CTRL)&READY)!=0&&(c.rh(CTRL)&READY)!=0);
        expect(pm.data.isEmpty()&&cm.data.isEmpty()&&(p.rh(CTRL)&BUSY)==0,
            "entering multiplayer does not defer old normal-mode start");
        c.ww(CTRL,(0x5577<<16)|MODE|BUSY);
        expect(c.rh(SEND)==0x5577&&(c.rh(CTRL)&BUSY)==0&&pm.data.isEmpty(),
            "child word write changes send but cannot initiate transfer");
        // Game's word write uses its two ordered halfword bus operations.
        p.ww(CTRL,(0x6a5b<<16)|MODE|BUSY|2);
        expect((p.rh(CTRL)&BUSY)!=0&&p.rh(SEND)==0x6a5b&&cm.data.size()==1,
            "parent starts once and updates SEND for subsequent transfers");
        p.wb(CTRL+1,0x20); // turn off parent IRQ without reissuing start
        expect((p.rh(CTRL)&(BUSY|READY))==(BUSY|READY)&&cm.data.size()==1,
            "high byte changes IRQ enable without touching in-flight transfer");
        frame(c);frame(p);frame(c);
        expect(p.rw(DATA)==0x55778291&&c.rw(DATA)==0x55778291&&
            (p.rh(IF)&IRQ)==0&&(c.rh(IF)&IRQ)!=0,
            "first round consumes old send latch and IRQ uses current high byte");
        c.wb(IF,IRQ);
        p.wb(CTRL+1,MODE>>>8);p.wb(CTRL,BUSY|2);
        expect(cm.data.size()==1&&(p.rh(CTRL)&BUSY)!=0,"low-byte start initiates next round");
        frame(c);frame(p);frame(c);
        done(p,0x6a5b,0x5577);done(c,0x6a5b,0x5577);
        p.detachMultiplayer();c.detachMultiplayer();
    }
    private static void translatedErrorFeedback()throws Exception{
        final int marker=0x020004a0;
        Queue pm=new Queue(),cm=new Queue();pm.peer=cm;cm.peer=pm;
        Game p=game(false,pm,P),c=game(true,cm,C);
        drive(p,c,()->(p.rh(CTRL)&READY)!=0&&(c.rh(CTRL)&READY)!=0);
        start(p);frame(c);frame(p);frame(c);done(p,P,C);done(c,P,C);
        expect(p.rb(marker)==0&&c.rb(marker)==0,"successful guest paths do not report error");
        p.wb(IF,IRQ);c.wb(IF,IRQ);
        start(p);frame(c);
        expect((p.rh(CTRL)&BUSY)!=0&&(c.rh(CTRL)&BUSY)!=0&&p.rb(marker)==0&&c.rb(marker)==0,
            "guest must not confuse pending transfer with error");
        pm.open=cm.open=false;
        frame(p);frame(c);
        for(Game player:new Game[]{p,c}){
            expect(player.rb(marker)==0x2a&&player.rw(DATA)==-1&&(player.rh(IF)&IRQ)!=0,
                "translated ARM guest consumed SIOCNT error and did not publish receive data");
            player.wb(IF,IRQ);player.detachMultiplayer();frame(player);
            expect(player.rb(marker)==0x2a&&(player.rh(IF)&IRQ)==0,
                "guest observed the failure before teardown; disconnect does not raise it again");
        }
    }
    private static void tcp() throws Exception {
        InetAddress local=InetAddress.getByName("127.0.0.1");
        try(TcpLink.Listener listener=TcpLink.listen(local,0);
            LinkMailbox pm=new LinkMailbox(TcpLink.connect(local,listener.port(),2000));
            LinkMailbox cm=new LinkMailbox(listener.accept())){
            Game p=game(false,pm,P),c=game(true,cm,C);
            drive(p,c,()->(p.rh(CTRL)&READY)!=0&&(c.rh(CTRL)&READY)!=0);
            start(p);
            drive(p,c,()->(p.rh(IF)&IRQ)!=0&&(c.rh(IF)&IRQ)!=0);
            done(p,P,C);done(c,P,C);
        }
    }
    private static void virtual(VirtualMultiplayerCable.Transport transport){
        VirtualMultiplayerCable.Device admitted=new VirtualMultiplayerCable.Device();
        admitted.permitted=admitted.paired=admitted.usbNetwork=admitted.usbAddress=true;
        VirtualMultiplayerCable cable=new VirtualMultiplayerCable(transport,admitted,admitted,3,3);
        Game p=game(false,cable.parent,P),c=game(true,cable.child,C);
        frame(p);frame(c);
        for(int i=0;i<10;i++){cable.tick();frame(p);frame(c);}
        expect((p.rh(CTRL)&READY)!=0&&(c.rh(CTRL)&READY)!=0,"two Game HELLO "+transport);
        start(p);
        for(int i=0;i<3;i++){cable.tick();frame(p);frame(c);}
        expect(cable.child.partialBytes()==3&&(c.rh(CTRL)&BUSY)==0&&(c.rh(IF)&IRQ)==0,
            "fragment not yet visible to guest");
        for(int i=0;i<29;i++){cable.tick();frame(p);frame(c);}
        done(p,P,C);done(c,P,C);
        p.wb(IF,IRQ);c.wb(IF,IRQ);
        start(p);
        for(int i=0;i<11;i++){cable.tick();frame(p);frame(c);}
        expect(cable.parent.partialBytes()>0&&(c.rh(CTRL)&BUSY)!=0,"cut during a response");
        cable.cut();frame(p);frame(c);
        for(Game g:new Game[]{p,c})
            expect((g.rh(CTRL)&(READY|BUSY|ERROR))==ERROR&&(g.rh(IF)&IRQ)!=0&&g.rw(DATA)==-1,
                "guest sees cut/error/IRQ and no completed data");
    }
    private static void batteryAcrossReconnect(Path workspace)throws Exception{
        final int battery=0x0e000000,work=0x02000500;
        VirtualMultiplayerCable.Device d=new VirtualMultiplayerCable.Device();
        d.permitted=d.paired=d.usbNetwork=d.usbAddress=true;
        VirtualMultiplayerCable original=new VirtualMultiplayerCable(VirtualMultiplayerCable.Transport.BLUETOOTH,d,d,1,16);
        Game p=game(false,original.parent,P),c=game(true,original.child,C);
        p.wb(battery+17,0x31);c.wb(battery+17,0x84);
        p.ww(work,0x20010109);c.ww(work,0x20020109);
        Path hostFile=workspace.resolve("synthetic-host.sav"),guestFile=workspace.resolve("synthetic-guest.sav");
        byte[] initialHost=p.save(),initialGuest=c.save();
        Files.write(hostFile,initialHost);Files.write(guestFile,initialGuest);
        frame(p);frame(c);original.tick();frame(p);frame(c);
        expect((p.rh(CTRL)&READY)!=0&&(c.rh(CTRL)&READY)!=0,"virtual pair established");
        // A normal cartridge write while linked changes only its owner's
        // battery buffer; the exported copies are independently owned.
        c.wb(battery+29,0xb7);
        byte[] savedGuest=c.save();
        expect(initialGuest[29]==(byte)0xff&&savedGuest[29]==(byte)0xb7&&p.rb(battery+29)==0xff,"ordinary guest save is isolated");
        Files.write(guestFile,savedGuest);
        start(p);original.tick();frame(c);
        expect((c.rh(CTRL)&BUSY)!=0,"guest latched before removal");
        original.cut();frame(p);frame(c);
        p.detachMultiplayer();c.detachMultiplayer();
        expect(Arrays.equals(p.save(),initialHost)&&Arrays.equals(c.save(),savedGuest),"drop/detach did not change battery");

        VirtualMultiplayerCable next=new VirtualMultiplayerCable(VirtualMultiplayerCable.Transport.USB_IP,d,d,1,16);
        p.attachMultiplayer(false,next.parent);c.attachMultiplayer(true,next.child);
        p.wh(CTRL,MODE);c.wh(CTRL,MODE);
        p.wh(SEND,0x568a);c.wh(SEND,0xc388);
        p.wb(IF,IRQ);c.wb(IF,IRQ);
        frame(p);frame(c);next.tick();frame(p);frame(c);
        expect((p.rh(CTRL)&READY)!=0&&(c.rh(CTRL)&READY)!=0,"fresh link on the same game objects");
        start(p);
        for(int i=0;i<4;i++){next.tick();frame(p);frame(c);}
        done(p,0x568a,0xc388);done(c,0x568a,0xc388);
        expect(p.rw(work)==0x20010109&&c.rw(work)==0x20020109,"warm reconnect preserved live game state");
        expect(Arrays.equals(p.save(),initialHost)&&Arrays.equals(c.save(),savedGuest),"new round leaves both battery images unchanged");
        expect(Arrays.equals(Files.readAllBytes(hostFile),initialHost)&&Arrays.equals(Files.readAllBytes(guestFile),savedGuest),"separate persisted images preserved");

        Game coldHost=new Game(new byte[0]),coldGuest=new Game(new byte[0]);
        coldHost.loadSave(Files.readAllBytes(hostFile));coldGuest.loadSave(Files.readAllBytes(guestFile));
        expect(coldHost.rb(battery+17)==0x31&&coldGuest.rb(battery+17)==0x84&&coldGuest.rb(battery+29)==0xb7,"independent cold battery reloads");
        for(Game g:new Game[]{coldHost,coldGuest})
            expect(g.rw(work)==0&&g.rh(CTRL)==0&&g.rh(IF)==0&&!g.multiplayerSessionLive(),"battery reload does not restore volatile link or work RAM");
    }
    private static void restoreAcrossLink(java.nio.file.Path dir)throws Exception{
        final int address=0x02000020,background=0x5432ab01;
        Queue pm=new Queue(),cm=new Queue();pm.peer=cm;cm.peer=pm;
        Game p=game(false,pm,P),c=game(true,cm,C);
        drive(p,c,()->(p.rh(CTRL)&READY)!=0&&(c.rh(CTRL)&READY)!=0);
        p.ww(address,background);
        start(p);frame(c);
        expect((c.rh(CTRL)&BUSY)!=0&&(p.rh(IF)&IRQ)==0&&!pm.data.isEmpty(),
            "round pending with child reply not yet consumed");
        java.nio.file.Path state=dir.resolve("checkpoint.state");
        Headless.checkpoint(p,state,true);
        InstantSlots slots=new InstantSlots(dir,Program.ROM_SHA256,1);
        slots.save(1,java.nio.file.Files.readAllBytes(state));
        java.nio.file.Files.write(state,slots.load(1).payload());
        Game cold=new Game(new byte[0]);
        Headless.checkpoint(cold,state,false);
        expect(cold.rw(address)==background&&!cold.multiplayerSessionLive()&&
            (cold.rh(CTRL)&(READY|BUSY|ERROR))==0&&(cold.rh(IF)&IRQ)==0,
            "cold pending checkpoint loses active link and does not model an abort");

        p.ww(address,0xfedc0987);
        Headless.checkpoint(p,state,false);
        expect(p.rw(address)==background&&p.multiplayerSessionLive()&&
            (p.rh(CTRL)&BUSY)!=0&&!pm.data.isEmpty(),
            "warm checkpoint rewinds RAM but leaves the live transport and its queued reply");

        p.detachMultiplayer();c.detachMultiplayer();pm.open=cm.open=false;
        expect(!p.multiplayerSessionLive()&&(p.rh(CTRL)&(READY|BUSY|ERROR))==0&&
            (p.rh(IF)&IRQ)!=0,"detach pending round first, producing a guest-visible IRQ");
        int rawData=p.rw(DATA),rawSend=p.rh(SEND),rawControl=p.rh(CTRL);
        Headless.checkpoint(p,state,true);
        slots.save(2,java.nio.file.Files.readAllBytes(state));
        java.nio.file.Files.write(state,slots.load(2).payload());
        Headless.checkpoint(cold,state,false);
        expect(!cold.multiplayerSessionLive()&&cold.rw(address)==background&&
            cold.rh(CTRL)==rawControl&&cold.rw(DATA)==rawData&&cold.rh(SEND)==rawSend&&
            (cold.rh(IF)&IRQ)!=0,"post-detach snapshot carries guest I/O/IF but not an epoch");
        cold.wb(IF,IRQ);frame(cold);
        expect((cold.rh(IF)&IRQ)==0&&!cold.multiplayerSessionLive(),"no stale link IRQ reassertion");
        System.out.println("PASS detached Link snapshot; KNOWN LIMIT checkpoint crosses live session without preserving it");
    }
    public static void main(String[] args) throws Exception{
        expect(Program.NO_CARTRIDGE,"detached output required");
        if(args.length==2&&args[0].equals("--checkpoint")){restoreAcrossLink(Paths.get(args[1]));return;}
        raw();memory();translatedErrorFeedback();mixedWidthControl();controlAfterDetach();tcp();batteryAcrossReconnect(Paths.get(args[0]));
        for(VirtualMultiplayerCable.Transport transport:VirtualMultiplayerCable.Transport.values())virtual(transport);
        System.out.println("PASS translated SIO MMIO in two Game instances, IRQ boundary, and in-memory/TCP/virtual rounds with warm reconnect/cold SRAM reload without ROM");
    }
}
