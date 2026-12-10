package com.gba2apk.game;
import java.io.*;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicReference;

/** Exact admitted fixture, Mode3/OBJ + PSG frame-boundary slice. No reflection. */
final class SubsetState {
    private static final int VERSION=4,MAGIC=0x47533431,MAX=280000;
    private final InstantSlots slots;
    private final GamePlayback lease;
    private final AtomicReference<Game> current;
    private final Thread owner=Thread.currentThread();
    SubsetState(Path privatePath,GamePlayback lease,AtomicReference<Game> current){
        this.lease=lease;this.current=current;
        slots=new InstantSlots(privatePath,Program.ROM_SHA256,VERSION);
    }
    private static InstantSlots.CorruptSlotException bad(String msg){return new InstantSlots.CorruptSlotException(msg);}
    private static void verify(Game g)throws IOException{
        if(!Program.NO_CARTRIDGE||Program.SAVE_KIND!=0||
            !Program.ROM_SHA256.equals(SubsetFixture.ROM))
            throw new InstantSlots.IncompatibleSlotException("outside exact fixture program");
        final Game cold=new Game(new byte[0]);
        if(!g.subsetIdle()||g.serial<1||g.serial>60||g.cycle<0||g.cycle>=64||
            g.R[15]!=SubsetFixture.LOOP||g.R[13]!=cold.R[13]||g.CPSR!=0x1f&&g.CPSR!=0x4000001f||
            g.R[8]!=0x02000000||g.R[9]!=0x04000100||g.R[10]!=0x06000000||g.pendingShift!=0||
            g.timers[0]<0xf9a7||g.timers[0]>0xffff||g.timerTicks[0]<0||g.timerTicks[0]>=64||
            g.blocks<1||g.blocks>1000000||g.traceCount<1||g.traceCount>1000000)
            throw bad("unsupported slice capability or CPU/timer phase");
        for(int i=1;i<4;i++)if(g.timers[i]!=0||g.timerTicks[i]!=0)throw bad("other timer");
        for(boolean running:g.dmaRunning)if(running)throw bad("active DMA");
        if(!Arrays.equals(g.dmaSrc,cold.dmaSrc)||!Arrays.equals(g.dmaDst,cold.dmaDst)||
            !Arrays.equals(g.sp,cold.sp)||!Arrays.equals(g.lr,cold.lr)||!Arrays.equals(g.spsr,cold.spsr)||
            !Arrays.equals(g.fiq,cold.fiq)||!Arrays.equals(g.nonFiq,cold.nonFiq)||
            !Arrays.equals(g.iwram,cold.iwram)||
            !Arrays.equals(g.save,cold.save))throw bad("unsupported memory/save/video capability");
        for(int i=8;i<g.ewram.length;i++)if(g.ewram[i]!=0)throw bad("EWRAM outside audited cells");
        for(int i=0;i<g.io.length;i++)
            if(i!=0&&i!=1&&i!=4&&i!=6&&i!=0x100&&i!=0x101&&i!=0x102&&i!=0x130&&i!=0x131&&i!=0x68&&i!=0x69&&i!=0x6c&&i!=0x6d&&i!=0x80&&i!=0x81&&i!=0x84&&g.io[i]!=cold.io[i])
                throw bad("unsupported MMIO offset "+Integer.toHexString(i));
        if((g.io[0]&255)!=3||(g.io[1]&255)!=0x14||(g.io[4]&~7)!=0||(g.io[6]&255)>227||
            (g.io[0x100]&255)!=0xa7||(g.io[0x101]&255)!=0xf9||(g.io[0x102]&255)!=0x81||
            (g.io[0x131]&~3)!=0)throw bad("malformed allowed MMIO");
        // Known exact visual scheme. Mutable Mode3 first pixel (BGR555) and
        // immutable nonzero object palette/attribute/tile must all be valid.
        if((g.vram[0]&~31)!=0||g.vram[1]!=4)throw bad("invalid Mode3 pixel");
        for(int i=2;i<g.vram.length;i++)
            if((g.vram[i]&255)!=(i>=0x14000&&i<0x14020?0x11:0))throw bad("invalid VRAM outside mutable pixel");
        for(int i=0;i<g.palette.length;i++)
            if((g.palette[i]&255)!=(i==0x202?31:0))throw bad("invalid palette");
        for(int i=0;i<g.oam.length;i++)
            if((g.oam[i]&255)!=(i==0||i==2?40:i==5?2:0))throw bad("invalid OAM");
        for(int i=0;i<g.rgb.length;i++){
            int x=i%240,y=i/240,pixel=g.rgb[i];
            boolean sprite=x>=40&&x<48&&y>=40&&y<48;
            if((pixel&0xff000000)!=0xff000000)throw bad("invalid cached alpha "+Integer.toHexString(pixel));
            pixel&=0xffffff;
            if(sprite&&pixel!=0xff0000)throw bad("missing sprite in released scanout "+Integer.toHexString(pixel)+" at "+i);
            if(!sprite&&i!=0&&pixel!=0)throw bad("invalid released scanout outside witnessed region");
        }
    }
    private static byte[] encode(Game g)throws IOException{
        verify(g);
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        try(DataOutputStream out=new DataOutputStream(bytes)){
            out.writeInt(MAGIC);out.writeInt(VERSION);out.writeUTF(SubsetFixture.ROM);out.writeUTF(SubsetFixture.BUILD);
            out.writeInt(g.serial);out.writeInt(g.cycle);out.writeInt(g.CPSR);
            out.writeInt(g.blocks);out.writeInt(g.traceCount);out.writeInt(g.key);
            out.writeInt(g.timers[0]);out.writeInt(g.timerTicks[0]);
            for(int r:g.R)out.writeInt(r);
            for(int k:g.keysTrace)out.writeInt(k);
            out.write(g.io);out.write(g.ewram,0,8);
            out.write(g.vram);out.write(g.palette);out.write(g.oam);
            for(int pixel:g.rgb)out.writeInt(pixel);
            g.writeAudioSubset(out);
        }
        return bytes.toByteArray();
    }
    private static Game decode(byte[] bytes)throws IOException{
        if(bytes.length>MAX)throw bad("oversized payload");
        // Scratch is never attached to the game owner until all checks pass.
        Game scratch=new Game(new byte[0]);
        try(DataInputStream in=new DataInputStream(new ByteArrayInputStream(bytes))){
            if(in.readInt()!=MAGIC)throw bad("wrong magic");
            if(in.readInt()!=VERSION||!in.readUTF().equals(SubsetFixture.ROM)||!in.readUTF().equals(SubsetFixture.BUILD))
                throw new InstantSlots.IncompatibleSlotException("wrong payload version, ROM or generated build");
            scratch.serial=in.readInt();scratch.cycle=in.readInt();scratch.CPSR=in.readInt();
            scratch.blocks=in.readInt();scratch.traceCount=in.readInt();scratch.key=in.readInt();
            scratch.timers[0]=in.readInt();scratch.timerTicks[0]=in.readInt();
            for(int i=0;i<scratch.R.length;i++)scratch.R[i]=in.readInt();
            for(int i=0;i<scratch.keysTrace.length;i++)scratch.keysTrace[i]=in.readInt();
            in.readFully(scratch.io);in.readFully(scratch.ewram,0,8);
            in.readFully(scratch.vram);in.readFully(scratch.palette);in.readFully(scratch.oam);
            for(int i=0;i<scratch.rgb.length;i++)scratch.rgb[i]=in.readInt();
            scratch.subsetRestoreReleasedVideo();
            scratch.readAudioSubset(in);
            if(in.read()!=-1)throw bad("trailing state bytes");
        }catch(EOFException|UTFDataFormatException e){throw bad("truncated or invalid state bytes");}
        verify(scratch);
        return scratch;
    }
    private Game begin(){
        if(Thread.currentThread()!=owner)throw new IllegalStateException("owner thread required");
        Game g=current.get();
        if(!lease.beginOfflineState(g.subsetDetached()))throw new IllegalStateException("offline lease denied");
        return g;
    }
    void save(int n)throws IOException{
        Game g=begin();
        try{slots.saveValidated(n,encode(g),SubsetState::decode);}
        finally{lease.endOfflineState();}
    }
    boolean restore(int n)throws IOException{
        Game g=begin();
        try{
            verify(g);
            long generation=lease.offlineForegroundGeneration();
            InstantSlots.Decoded<Game> decoded=slots.loadValidated(n,SubsetState::decode);
            return decoded!=null&&lease.publishOfflineState(generation,current,g,decoded.value);
        }finally{lease.endOfflineState();}
    }
}
