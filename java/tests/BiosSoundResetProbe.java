package com.gba2apk.game;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Arrays;

public final class BiosSoundResetProbe {
    private static final int IO=0x04000000, ROUTE=0x330a;
    private static final int[] PSG={0x60,0x62,0x64,0x68,0x6c,0x70,0x72,0x74,0x78,0x7c,0x80,0x82,0x84,0x88};
    private static final String[] FIFO={"afHead","afTail","fifoShift","fifoRemaining","heldPcm"};
    private static int checks;
    private static void need(boolean ok,String label,int mask){
        ++checks;
        if(!ok)throw new AssertionError(label+" for R0="+Integer.toHexString(mask));
    }
    private static int raw(Game g,int off){return (g.io[off]&255)|(g.io[off+1]&255)<<8;}
    private static void wh(Game g,int off,int v){g.wh(IO+off,v);}
    private static int[] state(Game g,String name)throws Exception {
        Field f=Game.class.getDeclaredField(name);f.setAccessible(true);return ((int[])f.get(g)).clone();
    }
    private static void advance(Game g,int n)throws Exception {
        Method m=Game.class.getDeclaredMethod("advance",int.class);m.setAccessible(true);m.invoke(g,n);
    }
    public static void main(String[] args)throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached test required");
        final boolean thumb=args[0].equals("thumb");
        final int entry=thumb?0x08000282:0x08000220;
        int cases=0;
        for(int mask:new int[]{0,1,0x40,0x41,0x80,0x81,0xc0,0xc1})
        for(boolean running:new boolean[]{true,false})for(boolean wide:new boolean[]{false,true}){
            ++cases;
            Game g=new Game(new byte[0]);
            int[] original=new int[PSG.length];
            wh(g,0x84,0x80);
            for(int bank=0;bank<2;bank++){
                wh(g,0x70,(bank^1)<<6);
                for(int n=0;n<16;n++)g.wb(IO+0x90+n,(byte)(0x23+bank*0x45+3*n));
            }
            wh(g,0x60,0x01);wh(g,0x62,0xf080);wh(g,0x64,0x8300);
            wh(g,0x68,0xc0c0);wh(g,0x6c,0x86b0);
            wh(g,0x70,wide?0xa0:0x80);wh(g,0x72,0x2080);wh(g,0x74,0x87f8);
            wh(g,0x78,0xe080);wh(g,0x7c,0x8002);
            need((raw(g,0x84)&0x8f)==0x8f,"all four channels warm",mask);
            wh(g,0x82,ROUTE);wh(g,0x88,0x8336);
            g.ww(IO+0xa0,0x44332211);g.ww(IO+0xa0,0x88776655);
            g.ww(IO+0xa4,0x50403020);g.ww(IO+0xa4,0x90807060);
            wh(g,0x100,0xfffe);wh(g,0x102,0x80);
            advance(g,40);  // active wave phase advances; verify FIFO is mid-word below
            g.ww(IO+0xa0,0x49413831);g.ww(IO+0xa0,0x88837465);
            g.ww(IO+0xa4,0x59514841);g.ww(IO+0xa4,0x98938475);
            advance(g,2);   // consume one byte of each newly queued first word
            int[][] before=new int[FIFO.length][];
            for(int i=0;i<FIFO.length;i++)before[i]=state(g,FIFO[i]);
            need(Arrays.equals(before[3],new int[]{3,3}),"both FIFOs mid-word",mask);
            need(Arrays.equals(before[4],new int[]{0x31,0x41}),"first samples held",mask);
            if(!running)wh(g,0x84,0);
            wh(g,0x80,0x5577);
            for(int i=0;i<PSG.length;i++)original[i]=raw(g,PSG[i]);
            int[] waveBefore=new int[16];
            for(int i=0;i<16;i++)waveBefore[i]=g.rb(IO+0x90+i);
            wh(g,0x128,0x4020);
            // Disconnected normal serial asserts the input status bit.
            int serialBefore=g.ldrh(IO+0x128);
            need(serialBefore==0x4024,"valid disconnected serial sentinel",mask);
            g.wh(0x02001000,0xbeef);
            g.ww(IO+0xb0,0x02000100);g.ww(IO+0xb4,0x02000200);
            wh(g,0xb8,1);wh(g,0xba,0x9000);
            g.psr(0x1f|(thumb?32:0));g.R[0]=mask;g.R[15]=entry;
            need(Program.run(g,entry|(thumb?1:0))>0,"compiled SWI",mask);
            boolean bit6=(mask&0x40)!=0,general=(mask&0x80)!=0;
            for(int i=0;i<PSG.length;i++)need(raw(g,PSG[i])==(bit6?PSG[i]==0x88?0x200:0:original[i]),
                "sound control "+Integer.toHexString(PSG[i]),mask);
            need(g.ldrh(IO)==0x80,"forced blank",mask);
            need(g.ldrh(IO+0x128)==serialBefore,"serial independent",mask);
            need(g.ldrh(0x02001000)==((mask&1)!=0?0:0xbeef),"RAM independently selected",mask);
            need(g.ldrh(IO+0x102)==(general?0:0x80),"timer control independent",mask);
            need(raw(g,0xba)==(general?0:0x9000),"DMA control independent",mask);
            need(g.dmaSrc[0]==(general?0:0x02000100)&&g.dmaDst[0]==(general?0:0x02000200),
                "DMA latches independent",mask);
            for(int i=0;i<FIFO.length;i++)need(Arrays.equals(state(g,FIFO[i]),before[i]),FIFO[i],mask);
            for(int i=0;i<16;i++)need(g.rb(IO+0x90+i)==(bit6?0:waveBefore[i]),"visible wave RAM "+i,mask);
            if(bit6){
                wh(g,0x84,0x80);
                wh(g,0x70,0x40);
                for(int i=0;i<16;i++)need(g.rb(IO+0x90+i)==0,"other physical wave bank "+i,mask);
                wh(g,0x82,ROUTE);
                if(general){wh(g,0x100,0xfffe);wh(g,0x102,0x80);}
                advance(g,2);
                need(Arrays.equals(state(g,"heldPcm"),new int[]{0x38,0x48}),"next FIFO samples retained",mask);
            }
        }
        System.out.println("PASS "+cases+" "+args[0]+" detached RegisterRamReset sound scenarios, "+checks+" checks");
    }
}
