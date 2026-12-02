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
    public static void main(String[] args){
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
        System.out.println("PASS exact MP2K wave headers, 2137 PCM samples and guarded fallbacks");
    }
}
