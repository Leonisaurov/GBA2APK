package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

public final class DetachedEepromProbe {
    private static final int IN=0x02001500, OUT=0x02002500;
    private static final int SRC_DMA=0x040000d4,DST_DMA=0x040000d8,COUNT_DMA=0x040000dc,CTRL_DMA=0x040000de;
    private static final byte[] SENT={(byte)0x81,(byte)0xf0,0x11,0x25,0x7e,(byte)0xcc,0,0x52};
    private static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    private static void dma(Game g,int s,int d,int count,int ctrl){
        g.wh(CTRL_DMA,0);g.ww(SRC_DMA,s);g.ww(DST_DMA,d);g.wh(COUNT_DMA,count);g.wh(CTRL_DMA,ctrl);
    }
    private static int command(Game g,int bits,int page,byte[] data){
        int n=0;
        g.wh(IN+2*n++,1);g.wh(IN+2*n++,data==null?1:0);
        for(int bit=bits-1;bit>=0;bit--)g.wh(IN+2*n++,(page>>>bit)&1);
        if(data!=null)for(int b:data)for(int bit=7;bit>=0;bit--)
            g.wh(IN+2*n++,(b>>>bit)&1);
        g.wh(IN+2*n++,0);return n;
    }
    private static void begin(Game g,int port,int bits,int page,byte[] data){
        dma(g,IN,port,command(g,bits,page,data),0x8040);
    }
    private static void verify(Game g,int port,byte[] data){
        g.wh(OUT-2,0xbeef);g.wh(OUT+136,0xcafe);
        dma(g,port,OUT,68,0x8100);
        for(int bit=0;bit<68;bit++){
            int i=bit-4,expected=i<0?0:(data[i>>>3]>>>(7-(i&7)))&1;
            check(g.rh(OUT+bit*2)==expected,"wrong EEPROM bit "+bit);
        }
        check(g.rh(OUT-2)==0xbeef&&g.rh(OUT+136)==0xcafe,"DMA outran the buffer");
        check(g.rh(port)==1,"EEPROM not ready");
    }
    private static void reject(Runnable run,String reason){
        try{run.run();}catch(IllegalStateException ok){check(ok.getMessage().contains(reason),ok.getMessage());return;}
        throw new AssertionError("bad transaction accepted: "+reason);
    }
    public static void main(String[] a)throws Exception{
        int bits=Integer.parseInt(a[0]),size=bits==6?512:8192,port=bits==6?0x0d000000:0x0dffff00,max=size/8-1;
        if(!Program.NO_CARTRIDGE||Program.SAVE_KIND!=3)throw new AssertionError("EEPROM cartridge contract missing");
        Game g=new Game(new byte[0]);
        Path file=Paths.get(a[2]);
        if(a[1].equals("write")){
            if(bits==14)reject(()->g.rh(0x0d000000),"cartucho no traducida");
            int commandLength=command(g,bits,max,SENT);
            reject(()->dma(g,IN,port,commandLength,0x8440),"DMA3 inmediato de 16 bits");
            check(g.save()[0]==(byte)255,"a rejected DMA modified EEPROM");
            begin(g,port,bits,max,SENT);
            check(g.save().length==size&&g.rh(port)==1,"write did not set geometry");
            byte[] data=g.save();
            for(int off=0;off<size-8;off++)check(data[off]==(byte)255,"unrelated EEPROM page changed");
            int n=command(g,bits,max,new byte[8]);g.wh(IN+2*(n-1),1);
            reject(()->dma(g,IN,port,n,0x8040),"trama EEPROM inválida");
            check(java.util.Arrays.equals(data,g.save()),"malformed transaction changed save");
            if(bits==14)reject(()->begin(g,port,bits,max+1,null),"dirección");
            begin(g,port,bits,max,null);
            reject(()->{
                g.ww(SRC_DMA-12,port);g.ww(DST_DMA-12,OUT);
                g.wh(COUNT_DMA-12,68);g.wh(CTRL_DMA-12,0x8100);
            },"DMA3 inmediato de 16 bits");
            Headless.checkpoint(g,Paths.get(a[2]+".state"),true);
            verify(g,port,SENT);
            reject(()->dma(g,port,OUT,68,0x8100),"sin comando");
            Files.write(file,g.save());
        }else{
            byte[] committed=Files.readAllBytes(file);
            g.loadSave(committed);
            byte[] shortWrite=java.util.Arrays.copyOf(committed,committed.length-1);
            try{g.loadSave(shortWrite);throw new AssertionError("short EEPROM write accepted");}
            catch(IllegalArgumentException expected){check(expected.getMessage().contains("tamaño incorrecto"),"wrong format error");}
            check(java.util.Arrays.equals(committed,g.save()),"short write changed loaded EEPROM");
            if(bits==14){
                // A short write at precisely 512 B is indistinguishable from a
                // legitimate smaller EEPROM export; don't present this as repaired.
                Game ambiguous=new Game(new byte[0]);
                byte[] prefix=java.util.Arrays.copyOf(committed,512);
                ambiguous.loadSave(prefix);
                check(java.util.Arrays.equals(prefix,ambiguous.save()),"valid small EEPROM image rejected");
                check(!java.util.Arrays.equals(committed,ambiguous.save()),"prefix recovered the missing tail");
            }
            begin(g,port,bits,max,null);
            verify(g,port,SENT);
            Game resume=new Game(new byte[0]);
            Headless.checkpoint(resume,Paths.get(a[2]+".state"),false);
            verify(resume,port,SENT);
            check(java.util.Arrays.equals(g.save(),resume.save()),"checkpoint saved wrong EEPROM");
            System.out.println("PASS EEPROM "+size+"-byte: DMA3 serial protocol, reload and pending-read checkpoint in separate JVM");
        }
    }
}
