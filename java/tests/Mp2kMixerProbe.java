package com.gba2apk.game;
public final class Mp2kMixerProbe {
    // Independent transcription of the developer format: 64 output bytes
    // per block, a seed, low nibble, then high/low pairs. This comparator
    // demonstrates the distinction between logical samples and RAM cache.
    static byte[] decode(byte[] encoded){
        if(encoded.length!=66)throw new AssertionError("expected two blocks");
        int[] delta={0,1,4,9,16,25,36,49,-64,-49,-36,-25,-16,-9,-4,-1};
        byte[] out=new byte[128];
        for(int n=0;n<2;n++){
            int off=33*n, k=64*n, x=encoded[off];
            out[k++]=(byte)x;
            x+=delta[encoded[off+1]&15];out[k++]=(byte)x;
            for(int j=off+2;j<off+33;j++){
                x+=delta[(encoded[j]>>>4)&15];out[k++]=(byte)x;
                x+=delta[encoded[j]&15];out[k++]=(byte)x;
            }
        }
        return out;
    }
    static void fifoBoundary(Game g,int wave,int count,byte[] decoded)throws Exception{
        int pcm=wave+16,loop=34;
        // Source-level probe: last nominal sample, interpolation guard,
        // then rebase on loopStart and take its successor. The guest
        // resampler itself is not replaced by this synthetic vector.
        // Primary references: pret/pokefirered src/m4a_1.s (PCM/DPCM
        // interpolation and m4aSoundVSync), src/m4a.c (SoundInit,
        // SampleFreqSet) and src/main.c (VBlank vs VCount IRQ roles).
        int[] a={pcm+count-1,pcm+count,pcm+loop,pcm+loop+1};
        byte[] aSamples=new byte[16],bSamples=new byte[16];
        for(int i=0;i<16;i++){
            aSamples[i]=(byte)NativeMp2kTrack.pcmByte0(g,a[i&3],(i&1)!=0);
            bSamples[i]=decoded[new int[]{65,66,3,4}[i&3]];
        }
        if(aSamples[1]!=aSamples[2])throw new AssertionError("PCM8 loop guard must repeat loopStart");
        if(aSamples[0]==bSamples[0]||aSamples[3]==bSamples[3])throw new AssertionError("distinct sources");
        int aBuffer=0x02003800,bBuffer=0x02003900,io=0x04000000;
        for(int i=0;i<16;i++){
            g.wb(aBuffer+i,aSamples[i]);g.wb(bBuffer+i,bSamples[i]);
            // Next refill is real but not examined; keep it in the same buffers.
            g.wb(aBuffer+i+16,aSamples[i]);g.wb(bBuffer+i+16,bSamples[i]);
        }
        g.wh(io+0x84,0x80);g.wh(io+0x82,0x210c);
        g.ww(io+0xbc,aBuffer);g.ww(io+0xc0,io+0xa0);g.wh(io+0xc6,0xb600);
        g.ww(io+0xc8,bBuffer);g.ww(io+0xcc,io+0xa4);g.wh(io+0xd2,0xb600);
        g.wh(io+0x100,0xffc0);g.wh(io+0x102,0x80); // timer 0, 64 cycles/sample
        java.lang.reflect.Method advance=Game.class.getDeclaredMethod("advance",int.class);
        advance.setAccessible(true);advance.invoke(g,64*12);
        short[] got=new short[32];
        if(g.drainAudio(got)!=12)throw new AssertionError("DMA FIFO sample count");
        // Both FIFOs start empty. Their first timer overflow consumes
        // silence, then requests the DMA refill for the next overflow.
        if(got[0]!=0)throw new AssertionError("empty FIFO must not play its new refill");
        // A is routed right and B left, both at full gain (0x210c).
        // Each byte is multiplied by 128 on its own bus, then mono averages.
        for(int i=1;i<12;i++)
            if(got[i]!=64*(aSamples[i-1]+bSamples[i-1]))
                throw new AssertionError("mixed FIFO sample "+i+": "+got[i]);
    }
    // This explicitly exposes the physical scratch as a hardware consumer
    // can observe it. The decoder is the test transcription above, not a
    // translated guest instruction stream. Main proves the actual emitted
    // replacement supplies zero for the unowned operand bytes.
    static byte[] captureScratch(Game g,int scratch,int dest,byte[] decoded){
        final int canary = 0xaa, io = 0x04000000;
        g.wb(scratch - 1,canary);
        g.wb(scratch + 64,canary);
        g.wb(dest - 1,canary);
        g.wb(dest + 64,canary);
        for(int i=0;i<64;i++){
            g.wb(scratch + i,decoded[64+i]);
            g.wb(dest + i,0xcd);
        }
        g.ww(io+0xd4,scratch);
        g.ww(io+0xd8,dest);
        g.wh(io+0xdc,16);
        g.wh(io+0xde,0x8400); // DMA3, immediate, 16 words
        byte[] visible = new byte[64];
        for(int i=0;i<64;i++){
            visible[i]=(byte)g.rb(dest+i);
            if(visible[i]!=decoded[64+i])throw new AssertionError("DMA scratch read "+i);
        }
        if(g.rb(dest-1)!=canary||g.rb(dest+64)!=canary||
           g.rb(scratch-1)!=canary||g.rb(scratch+64)!=canary)
            throw new AssertionError("scratch copy crossed its 64-byte interval");
        return visible;
    }
    static void checkScratch(byte[] projected,byte[] full){
        for(int at:new int[]{0x03002100,0x030034c0}){
            byte[] a=captureScratch(new Game(new byte[0]),at,0x02004100,projected);
            byte[] b=captureScratch(new Game(new byte[0]),at,0x02004100,full);
            for(int i=0;i<4;i++)
                if(a[i]!=b[i])throw new AssertionError("first four outputs should be invariant");
            if(a[4]==b[4])throw new AssertionError("DMA failed to expose the first unowned scratch output");
        }
    }
    // Optional external oracle: 36 little-endian 16-bit words encoding
    // two canaries and the entire 64-byte ARM scratch.
    static void compareArm(String path,byte[] expected)throws Exception{
        String[] words=new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(path)),
            java.nio.charset.StandardCharsets.US_ASCII).trim().split("\\s+");
        if(words.length!=36)throw new AssertionError("ARM oracle grid length");
        if(!"abcd".equals(words[0])||!"1234".equals(words[1])||
           !"abcd".equals(words[34])||!"1234".equals(words[35]))
            throw new AssertionError("ARM scratch canaries");
        for(int i=0;i<32;i++){
            int got=Integer.parseInt(words[2+i],16);
            int want=(expected[64+2*i]&255)|((expected[65+2*i]&255)<<8);
            if(got!=want)throw new AssertionError("ARM scratch word "+i+": "+got+" != "+want);
        }
    }
    static void checkSplit(Game g){
        int ownerA=0x08002800,ownerB=0x08002900,selector=0x08002700;
        if(NativeMp2kTrack.split0(g,selector,0,ownerA)!=0||
           NativeMp2kTrack.split0(g,selector+127,127,ownerB)!=1)
            throw new AssertionError("split owner at both MIDI-key endpoints");
        int[][] rejects={{0,0,ownerB},{127,127,ownerA},{51,51,ownerA},
            {52,52,ownerB},{0,0,ownerA+12},{127,0,ownerB},{0,128,ownerA}};
        for(int[] invalid:rejects){
            try{
                NativeMp2kTrack.split0(g,selector+invalid[0],invalid[1],invalid[2]);
                throw new AssertionError("unowned key split accepted");
            }catch(IllegalStateException ex){
                if(!ex.getMessage().contains("cartucho no traducida"))throw ex;
            }
        }
    }
    public static void main(String[] args)throws Exception{
        Game g=new Game(new byte[0]);int wave=0x08001000,ram=0x02003100,count=2137;
        if(!Program.NO_CARTRIDGE||NativeMp2kTrack.waveHeader0(g,wave,12)!=count||
            NativeMp2kTrack.waveHeader0(g,wave,8)!=34||NativeMp2kTrack.waveFlags0(g,wave)!=64)
            throw new AssertionError("wave header");
        for(int sample=0;sample<count;sample++){
            int i=sample*1921%count,expected=(i*i*7+i*29-119)&255;
            if(NativeMp2kTrack.pcmByte0(g,wave+16+i,false)!=expected)
                throw new AssertionError("delta roundtrip "+i);
        }
        g.wb(ram,173);
        if(NativeMp2kTrack.pcmByte0(g,ram,false)!=173)throw new AssertionError("RAM fallback");
        if(NativeMp2kTrack.pcmByte0(g,wave+16+count,true)!=((34*34*7+34*29-119)&255))
            throw new AssertionError("loop interpolation guard");
        try{NativeMp2kTrack.pcmByte0(g,wave+17+count,true);throw new AssertionError("second guard byte");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        for(int p:new int[]{wave+15,wave+16+count}){
            try{NativeMp2kTrack.pcmByte0(g,p,false);throw new AssertionError("unproven PCM range");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        int dpcm=0x08002200,lut=0x08000690;
        if(NativeMp2kTrack.waveFormat0(g,wave)!=0||NativeMp2kTrack.waveFormat0(g,dpcm)!=1)
            throw new AssertionError("declared wave encoding");
        byte[] virtual=new byte[66],neighbors=new byte[66];
        for(int i=0;i<66;i++){
            int actual=NativeMp2kTrack.dpcmByte0(g,dpcm,dpcm+16+i);
            if(actual!=(i<36?(i*79+35)&255:0))throw new AssertionError("DPCM framed operands");
            virtual[i]=(byte)actual;
            neighbors[i]=(byte)(i<36?actual:0x11);
        }
        byte[] decoded=decode(virtual),alternate=decode(neighbors);
        if(decoded[0]!=35||decoded[1]!=39||decoded[2]!=23||decoded[3]!=24||decoded[64]!=82)
            throw new AssertionError("DPCM signed seed and nibble order");
        for(int i=0;i<67;i++)if(decoded[i]!=alternate[i])
            throw new AssertionError("neighbor changed nominal samples "+i);
        if(decoded[68]==alternate[68])
            throw new AssertionError("independent full-cache decode must reflect neighbor bytes");
        for(int i=0;i<16;i++){
            int[] square={0,1,4,9,16,25,36,49,-64,-49,-36,-25,-16,-9,-4,-1};
            if(NativeMp2kTrack.dpcmDelta(g,lut+i,lut)!=square[i])throw new AssertionError("DPCM signed delta");
        }
        try{NativeMp2kTrack.dpcmByte0(g,wave,dpcm+16);throw new AssertionError("different DPCM voice");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        checkSplit(g);
        checkScratch(decoded,alternate);
        if(args.length!=0){
            if(args.length!=4)throw new IllegalArgumentException("supply four ARM scratch grids");
            for(int i=0;i<args.length;i++)compareArm(args[i],(i&1)==0?decoded:alternate);
        }
        fifoBoundary(g,wave,count,decoded);
        System.out.println("PASS MP2K WaveData, PCM8 guard, DPCM logical lookahead and physical scratch DMA visibility, synthetic RAM-to-dual-FIFO boundary");
    }
}
