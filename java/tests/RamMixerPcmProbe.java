package com.gba2apk.game;

public final class RamMixerPcmProbe {
    private static void refuses(Game g,int address,int descriptor){
        try{
            NativeRamMixerPcm.read0(g,address,descriptor);
            throw new AssertionError("Unproved PCM read was admitted");
        }catch(IllegalStateException e){
            if(!e.getMessage().contains("cartucho no traducida"))throw e;
        }
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("Detached translation required");
        Game g=new Game(new byte[0]);
        final int first=0x02000000,second=0x03000000;
        int at=0,sites=0,n=0;
        while(at<args.length){
            int base=Integer.parseInt(args[at++]),bytes=Integer.parseInt(args[at++]),length=Integer.parseInt(args[at++]),
                voice=(sites++&1)==0?first:second;
            g.ww(voice,base);g.ww(voice+4,length);
            for(int offset=0;offset<bytes;offset+=2){
                int want=Integer.parseInt(args[at++]),got=NativeRamMixerPcm.read0(g,base+offset,voice);
                if(got!=want)throw new AssertionError("Signed stereo sample mismatch");
                n++;
            }
            refuses(g,base+bytes,voice);refuses(g,base+1,voice);
            g.ww(voice+4,length+2);refuses(g,base,voice);
            g.ww(voice+4,length);
            refuses(g,base,voice+1);refuses(g,base,base);
            g.ww(voice,base+2);refuses(g,base,voice);
            g.ww(voice,base);
            // The asset remains inaccessible to an ordinary read.
            try{g.ldrsh(base);throw new AssertionError("PCM leaked onto bus");}
            catch(IllegalStateException ex){if(!ex.getMessage().contains("cartucho no traducida"))throw ex;}
        }
        int ram=0x02000200;g.wh(ram,0x80ff);
        if(NativeRamMixerPcm.read0(g,ram,0)!=-32513)
            throw new AssertionError("Ordinary signed RAM fallback lost");
        System.out.println("PASS "+n+" signed PCM8 pairs and live voice, alignment, range and bus guards");
    }
}
