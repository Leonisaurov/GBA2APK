package com.gba2apk.game;

import java.io.*;
import java.lang.reflect.*;
import java.util.Arrays;

/** Fixture-specific, not a Game save format or a general loader. */
public final class Probe {
    static final int SRC=0x03001000,DST=0x03002000,DMA=0x040000c8,IF=0x04000202;
    static final int CONTROL=0xe000, START=1006, MAGIC=0x4f574e01;
    static Field field(Object object,String name)throws Exception{
        Field f=object.getClass().getDeclaredField(name);f.setAccessible(true);return f;
    }
    static int integer(Object o,String f)throws Exception{return field(o,f).getInt(o);}
    static Object value(Object o,String f)throws Exception{return field(o,f).get(o);}
    static void require(boolean valid,String message)throws IOException{
        if(!valid)throw new IOException(message);
    }
    static void check(boolean condition,String message){if(!condition)throw new AssertionError(message);}
    static TimedDma scheduler(Game g)throws Exception{return (TimedDma)value(g,"timedRamDma");}
    static void advance(Game g,int cycles)throws Exception{
        Method m=Game.class.getDeclaredMethod("advance",int.class);
        m.setAccessible(true);m.invoke(g,cycles);
    }
    static byte[] captureKnownFixture(Game g)throws Exception{
        require(Program.NO_CARTRIDGE&&g.frames()==0&&value(g,"activeRaster")==null&&
            value(g,"sioSession")==null&&value(g,"sioMultiplayer")==null&&value(g,"timedVideoArmCount")==null&&
            value(g,"checkpointProgram")==null,"not quiet detached fixture");
        byte[] scheduler=Codec.encode(scheduler(g));
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        try(DataOutputStream out=new DataOutputStream(bytes)){
            out.writeInt(MAGIC);out.writeInt(integer(g,"cycle"));
            out.writeShort(g.rh(SRC));out.writeShort(g.rh(DST));out.writeShort(g.rh(IF));
            out.writeInt(g.dmaSrc[2]);out.writeInt(g.dmaDst[2]);
            out.writeShort(g.rh(DMA+8));out.writeShort(g.rh(DMA+10));
            out.writeShort(((int[])value(g,"timedRamControl"))[2]);
            out.writeShort(scheduler.length);out.write(scheduler);
        }
        return bytes.toByteArray();
    }
    static Game stageKnownFixture(byte[] payload)throws Exception{
        require(payload.length<=256&&Program.NO_CARTRIDGE,"invalid fixture envelope");
        int cycle,srcValue,dstValue,iflags,src,dst,count,control,latched;
        byte[] bytes;
        try(DataInputStream in=new DataInputStream(new ByteArrayInputStream(payload))){
            require(in.readInt()==MAGIC,"invalid owner version");
            cycle=in.readInt();srcValue=in.readUnsignedShort();dstValue=in.readUnsignedShort();
            iflags=in.readUnsignedShort();src=in.readInt();dst=in.readInt();count=in.readUnsignedShort();
            control=in.readUnsignedShort();latched=in.readUnsignedShort();
            int n=in.readUnsignedShort();require(n>0&&n<=230,"scheduler bytes bound");
            bytes=new byte[n];in.readFully(bytes);require(in.read()==-1,"trailing owner bytes");
        }
        // Entire staged tuple must match this original, one-beat fixture.
        // The DMA-only codec validates its own general canonical RAM policy first.
        TimedDma d=Codec.decode(bytes);
        require((cycle==START+3||cycle==START+4)&&d.now()==cycle&&d.nextDeadline()==cycle+1,
            "cycle/phase mismatch");
        require(src==SRC&&dst==DST&&count==1&&control==CONTROL&&latched==control&&
            iflags==2&&dstValue==0xbadc,"unexpected controller or guest state");
        int phase=integer(d,"phase");
        require(phase==(cycle==START+3?1:2)&&integer(d,"selected")==2&&integer(d,"previousBeat")==-1,
            "wrong phase, selected or history");
        require(phase!=2||integer(d,"data")==0x3456,"wrong fixture read latch");
        Object[] cursors=(Object[])value(d,"channels");
        require(cursors[0]==null&&cursors[1]==null&&cursors[2]!=null&&cursors[3]==null,"unexpected contender");
        TimedDma.Transfer spec=(TimedDma.Transfer)value(cursors[2],"spec");
        require(spec.source==src&&spec.destination==dst&&spec.count==count&&spec.width==2&&
            spec.sourceStep==2&&spec.destinationStep==2&&!spec.reloadDestination,
            "controller and scheduler disagree");
        // No Game exists until scheduler and controller agree. There is no
        // caller-provided live Game or Bus; create both from a cold fixture.
        Game g=new Game(new byte[0]);
        g.enableExperimentalTimedRamDma();
        g.wh(SRC,srcValue);g.wh(DST,dstValue);
        g.ww(DMA,src);g.ww(DMA+4,dst);g.ww(DMA+8,(control<<16)|count);
        g.wh(0x04000004,0x10); // HBlank IRQ enabled in original fixture.
        byte[] io=(byte[])value(g,"io");
        io[0x202]=(byte)iflags;io[0x203]=(byte)(iflags>>>8);
        ((int[])value(g,"timedRamControl"))[2]=latched;
        field(g,"cycle").setInt(g,cycle);field(g,"timedRamDma").set(g,d);
        return g;
    }
    static Game original(int cut)throws Exception{
        Game g=new Game(new byte[0]);g.enableExperimentalTimedRamDma();
        g.wh(SRC,0x3456);g.wh(DST,0xbadc);g.wh(0x04000004,0x10);
        g.ww(DMA,SRC);g.ww(DMA+4,DST);g.ww(DMA+8,(CONTROL<<16)|1);
        advance(g,cut);
        // Game.advance includes tied events. The READ cut is immediately
        // before read at clock START+3, WRITE cut is after read at START+4.
        // Fixture clock/cycle is aligned to pending deadline only in model
        // tests; the actual owner uses a strict future deadline here.
        return g;
    }
    static void reject(byte[] bytes)throws Exception{
        try{stageKnownFixture(bytes);throw new AssertionError("accepted malformed owner");}
        catch(IOException expected){}
    }
    static void test(int cut,int result)throws Exception{
        Game running=original(cut);
        byte[] bytes=captureKnownFixture(running);
        Game fresh=stageKnownFixture(bytes);
        check(fresh!=running&&value(fresh,"timedRamBus")!=value(running,"timedRamBus"),"fresh owner-bound Bus");
        check(Arrays.equals(bytes,captureKnownFixture(fresh)),"external checkpoint exact round trip");
        byte[] bad=bytes.clone();bad[21]^=1;reject(bad);
        bad=bytes.clone();bad[7]^=1;reject(bad);
        reject(Arrays.copyOf(bytes,bytes.length-1));
        running.wh(SRC,0x789a);fresh.wh(SRC,0x789a);
        advance(fresh,12);
        check(running.rh(DST)==0xbadc&&running.rh(IF)==2,"new bus leaves old owner unchanged");
        advance(running,12);
        check(fresh.rh(DST)==result&&fresh.rh(DST)==running.rh(DST)&&
            fresh.rh(IF)==0x402&&fresh.rh(IF)==running.rh(IF)&&fresh.rh(DMA+10)==0x6000&&
            Arrays.equals(fresh.dmaSrc,running.dmaSrc)&&Arrays.equals(fresh.dmaDst,running.dmaDst)&&
            fresh.dmaSrc[2]==SRC+2&&fresh.dmaDst[2]==DST+2&&!scheduler(fresh).queued(2),
            "new owner RAM, real IF, enable and cursors exact");
    }
    public static void main(String[] args)throws Exception{
        test(START+3,0x789a);
        test(START+4,0x3456);
        System.out.println("PASS real Game cold READ and WRITE restore; RAM, IF and channel completion exact");
    }
}
