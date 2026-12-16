package com.gba2apk.game;

import java.lang.reflect.Method;
import java.util.ArrayDeque;

public final class BiosSerialResetProbe {
    private static final int IO=0x04000000, CTL=0x128, SEND=0x12a, RCNT=0x134;
    private static int checks;
    private static void need(boolean ok,String label,int mask){
        checks++;
        if(!ok)throw new AssertionError(label+" R0="+Integer.toHexString(mask));
    }
    private static int get(Game g,int off){return g.rh(IO+off);}
    private static void set(Game g,int off,int value){g.wh(IO+off,value);}
    private static final class Port implements MultiplayerSession.Mailbox {
        final ArrayDeque<byte[]> in=new ArrayDeque<>();
        int queued;
        public boolean isOpen(){return true;}
        public boolean offer(byte[] message){queued++;return true;}
        public byte[] poll(){return in.poll();}
        void receive(int kind,boolean child,int sequence,int word){
            in.add(new byte[]{1,(byte)kind,(byte)(child?1:0),0,0,0,0,(byte)sequence,(byte)(word>>>8),(byte)word});
        }
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached fixture required");
        final boolean thumb=args[0].equals("thumb");
        final int entry=thumb?0x08000282:0x08000220;
        Method poll=Game.class.getDeclaredMethod("pollMultiplayer");poll.setAccessible(true);
        int cases=0;
        for(int mask:new int[]{0,1,0x20,0x21,0x40,0x60,0x80,0xa0})
        for(boolean child:new boolean[]{false,true})for(boolean linked:new boolean[]{false,true}){
            cases++;
            Game g=new Game(new byte[0]);
            set(g,RCNT,0x0100); // Configure RCNT without trying to write the pin inputs.
            set(g,CTL,0x6001);
            set(g,SEND,0x1ace);
            set(g,0x82,0x030a);
            set(g,0x102,0x80);
            set(g,0x132,0x8013);
            g.keys(4);
            // Seed an already-latched serial IRQ for the unrelated IF-retention check.
            if(!linked)g.io[0x202]=(byte)0x80;
            g.wh(0x02001200,0xface);
            set(g,0x200,0x0180);
            Port wire=new Port();
            if(linked){
                g.attachMultiplayer(child,wire);
                wire.receive(1,!child,0,0);
                poll.invoke(g);
                need((get(g,CTL)&8)!=0,"initial peer ready",mask);
                if(child){
                    wire.receive(2,false,1,0xbeef);
                    poll.invoke(g);
                    wire.receive(4,false,1,0x1ace);
                }else{
                    set(g,CTL,0x6081);
                    wire.receive(3,true,1,0xbeef);
                }
                need((get(g,CTL)&0x80)!=0,"initial round busy",mask);
            }
            int queued=wire.queued;
            g.psr(0x1f|(thumb?32:0));g.R[0]=mask;g.R[15]=entry;
            need(Program.run(g,entry|(thumb?1:0))>0,"generated SWI entered",mask);
            boolean reset=(mask&0x20)!=0;
            // Driverless reset writes normal SIOCNT (disconnected input
            // high) before switching RCNT to GPIO. An attached multiplayer
            // transport still takes the modeled mode-exit path.
            need(get(g,CTL)==(reset?(linked?0:4):linked?child?0x608d:0x6089:0x600d),"SIOCNT selected",mask);
            need(get(g,RCNT)==(reset?0x8000:0x0100),"RCNT selected",mask);
            need(get(g,SEND)==(reset?0:0x1ace),"SIODATA8/SEND selected",mask);
            need(wire.queued==queued,"BIOS itself sends no wire messages",mask);
            need((get(g,0x202)&0x80)==(!linked&&(mask&0x80)==0?0x80:0),
                "mode exit neither raises nor acknowledges serial IF",mask);
            need(get(g,0)==0x80,"forced blank",mask);
            need(get(g,0x82)==((mask&0x40)!=0?0:0x030a),"sound separately selected",mask);
            need(g.rh(0x02001200)==((mask&1)!=0?0:0xface),"RAM separately selected",mask);
            need(get(g,0x200)==((mask&0x80)!=0?0:0x0180),"interrupt enable separately selected",mask);
            need(get(g,0x102)==((mask&0x80)!=0?0:0x80),"timer separately selected",mask);
            need(get(g,0x132)==0x8013&&get(g,0x130)==0x03fb,"keypad untouched",mask);
            if(linked){
                // Reset may be followed by a fresh mode selection before any frame pump.
                if(reset){set(g,RCNT,0);set(g,CTL,0x6001);}
                poll.invoke(g);
                need(g.multiplayerSessionLive()!=reset,"stale round rejected only after mode exit",mask);
                need((get(g,0x202)&0x80)==(reset?0:0x80),"genuine completion alone raises serial IF",mask);
                if(!reset){
                    need(get(g,0x120)==(child?0xbeef:0x1ace),"parent word completes",mask);
                    need(get(g,0x122)==(child?0x1ace:0xbeef),"child word completes",mask);
                }
            }
        }
        System.out.println("PASS "+cases+" "+args[0]+" detached RegisterRamReset serial scenarios, "+checks+" checks");
    }
}
