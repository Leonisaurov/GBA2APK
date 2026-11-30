package com.gba2apk.game;
public final class Mp2kMixerProbe {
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
        for(int i=0;i<66;i++){
            int actual=NativeMp2kTrack.dpcmByte0(g,dpcm,dpcm+16+i);
            if(actual!=(i<36?(i*79+35)&255:0))throw new AssertionError("DPCM framed operands");
        }
        for(int i=0;i<16;i++){
            int[] square={0,1,4,9,16,25,36,49,-64,-49,-36,-25,-16,-9,-4,-1};
            if(NativeMp2kTrack.dpcmDelta(g,lut+i,lut)!=square[i])throw new AssertionError("DPCM signed delta");
        }
        try{NativeMp2kTrack.dpcmByte0(g,wave,dpcm+16);throw new AssertionError("different DPCM voice");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS exact MP2K wave headers, 2137 PCM samples and guarded fallbacks");
    }
}
