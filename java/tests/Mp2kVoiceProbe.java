package com.gba2apk.game;
public final class Mp2kVoiceProbe {
    public static void main(String[] args){
        int fn=Integer.parseInt(args[0]),score=Integer.parseInt(args[1]),group=Integer.parseInt(args[2]),
            wave=Integer.parseInt(args[3]),ret=Integer.parseInt(args[4]),slot=Integer.parseInt(args[5]);
        int player=0x02004000,track=0x02004100;
        Game g=new Game(new byte[0]);g.R[0]=player;g.R[1]=track;g.R[14]=ret|1;g.CPSR|=32;g.R[15]=fn;
        g.ww(player+48,group);g.ww(track+64,score+1);
        for(int i=0;i<30&&g.R[15]!=ret;i++){
            if(Program.run(g,g.R[15]|1)==0)throw new AssertionError("untranslated tone control flow");
        }
        if(g.R[15]!=ret||g.rw(track+36)!=0x00643c00||g.rw(track+40)!=wave||
            g.rw(track+44)!=0xdb94a313||g.rw(track+64)!=score+2)throw new AssertionError("tone fields");
        g.ww(track+76,0xab551100);
        if(NativeMp2kTrack.voice0(g,track+72,1)!=0xab551100)throw new AssertionError("RAM fallback");
        try{NativeMp2kTrack.voice0(g,group+12*slot+2,1);throw new AssertionError("unaligned tone");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        int note=Integer.parseInt(args[6]),coeff=Integer.parseInt(args[7]);
        for(int i=0;i<180;i++){
            int n=NativeMp2kTrack.pcmNote(g,note+i,note);
            if((n>>>4)!=14-i/12||(n&15)!=i%12)throw new AssertionError("octave "+i);
        }
        for(int i=0;i<12;i++){
            double expected=(1L<<31)*Math.pow(2.0,i/12.0);
            if(Integer.toUnsignedLong(NativeMp2kTrack.pcmStep(g,coeff+i*4,coeff))!=Math.round(expected))
                throw new AssertionError("semitone "+i);
        }
        if(NativeMp2kTrack.frequency0(g,wave)!=0x001d3100)throw new AssertionError("PCM rate");
        int selector=Integer.parseInt(args[8]),direct=Integer.parseInt(args[9]);
        if(NativeMp2kTrack.split0(g,selector+61,61,direct)!=0||
           NativeMp2kTrack.split0(g,selector+62,62,direct)!=1||
           NativeMp2kTrack.voiceByte0(g,direct+12,1)!=61||
           NativeMp2kTrack.voiceByte0(g,direct+12,3)!=128)
            throw new AssertionError("keysplit descriptors");
        for(int[] c:new int[][]{{60,direct},{64,direct},{61,direct+12}}){
            try{NativeMp2kTrack.split0(g,selector+c[0],c[0],c[1]);throw new AssertionError("unsupported split");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        int shape=Integer.parseInt(args[10]),variant=Integer.parseInt(args[11]);
        for(int row=0;row<4;row++){
            int word=0;
            for(int k=0;k<4;k++){
                int n=4*row+k;
                word|=((n*73+n*n*11+variant*33)&255)<<(8*k);
            }
            if(NativeMp2kTrack.psgWave0(g,shape,0x04000090+row*4,row)!=word)
                throw new AssertionError("32-wave packed level order");
        }
        try{NativeMp2kTrack.psgWave0(g,shape,0x04000080,0);throw new AssertionError("incorrect wave output");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        int level=Integer.parseInt(args[12]);int[] expectedLevels={0,0,96,96,96,96,64,64,64,64,128,128,128,128,32,32};
        for(int i=0;i<16;i++)if(NativeMp2kTrack.psgLevel(g,level+i,level)!=expectedLevels[i])
            throw new AssertionError("PSG volume "+i);
        int ext=Integer.parseInt(args[13]);
        if(NativeMp2kTrack.extension0_0(g,ext)!=Integer.parseInt(args[14])||
            NativeMp2kTrack.extension0_0(g,ext+4)!=Integer.parseInt(args[15]))
            throw new AssertionError("MP2K extended commands");
        try{NativeMp2kTrack.extension0_0(g,ext+8);throw new AssertionError("unknown extended command");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS translated MP2K VOICE command preserves three tone fields and cursor");
    }
}
