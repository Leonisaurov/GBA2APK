package com.gba2apk.game;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.File;

public final class AffineLineLatchProbe {
    private static final int LINE=1232, HBLANK=1006;
    private static void eq(int expected,int actual,String label){
        if(expected!=actual)throw new AssertionError(label+": expected "+expected+", got "+actual);
    }
    private static final class Bus implements TimedDma.Bus{
        final AffineLineLatch a;final int[] values;
        int writes;
        Bus(AffineLineLatch a,int[] values){this.a=a;this.values=values;}
        public int readCycles(int id,int addr,int w,boolean seq){eq(2,w,"IWRAM unit");return 1;}
        public int writeCycles(int id,int addr,int w,boolean seq){eq(2,w,"MMIO unit");return 1;}
        public int read(int id,int addr,int w,long tick){return values[(addr-0x03000000)>>>1];}
        public void write(int id,int addr,int w,int value,long tick){
            int off=addr-0x04000028;
            a.writeHalf(2+(off>>>4),(off>>>2)&1,(off&2)!=0,value);
            writes++;
        }
        public void complete(int id,int src,int dst,long tick){}
    }
    private static int observableOrigin(int beats){
        AffineLineLatch a=new AffineLineLatch();
        TimedDma dma=new TimedDma();
        int[] values=new int[beats];
        for(int i=0;i<beats;i++)values[i]=i<<8;
        Bus bus=new Bus(a,values);
        a.beginVisibleLine();
        eq(0,a.origin(2,0),"line zero origin");
        dma.request(0,HBLANK,new TimedDma.Transfer(0x03000000,0x04000028,2,beats,2,0,false));
        dma.before(LINE,bus);
        int written=Math.min(beats,111);
        eq(written,bus.writes,"visible beat count entering line one");
        eq(0,a.origin(2,0),"past line retains captured origin");
        a.beginVisibleLine();
        int captured=a.origin(2,0);
        eq((written-1)<<8,captured,"line one observes committed prefix, not full burst");
        dma.through(2L*LINE-1,bus);
        eq((beats-1)<<8,a.programmedOrigin(2,0),"programmed state sees entire burst");
        eq(captured,a.origin(2,0),"late writes do not change captured line entry");
        a.beginVisibleLine();
        eq((beats-1)<<8,a.origin(2,0),"next latch observes late writes");
        return captured>>8;
    }
    private static void sameCycleOrder(boolean commitBeforeLatch){
        AffineLineLatch a=new AffineLineLatch();TimedDma d=new TimedDma();
        a.writeHalf(3,1,true,0xffff);
        a.writeHalf(3,1,false,0x1234);
        a.writeHalf(2,0,false,0x4567);
        Bus bus=new Bus(a,new int[]{0xffff,0x1234});
        // First commit at LINE-2 (BG3Y low), second ties LINE (BG3Y high).
        d.request(0,LINE-7,new TimedDma.Transfer(0x03000000,0x0400003c,2,2,2,2,false));
        if(commitBeforeLatch)d.through(LINE,bus);else d.before(LINE,bus);
        a.beginVisibleLine();
        int expected=commitBeforeLatch?0x0234ffff:-1;
        eq(expected,a.origin(3,1),"caller-selected same-cycle order");
        eq(0x4567,a.origin(2,0),"other affine background untouched");
        d.through(LINE,bus);
        eq(expected,a.origin(3,1),"post-latch same-cycle commit leaves snapshot intact");
        a.beginVisibleLine();
        eq(0x0234ffff,a.origin(3,1),"next snapshot merges the second half");
    }
    private static void steppedOrigins(){
        AffineLineLatch a=new AffineLineLatch();
        a.writeHalf(2,0,true,0x7ff);a.writeHalf(2,0,false,0xffff);
        a.writeHalf(2,1, false,0x100);
        a.beginVisibleLine();
        a.stepToNextLine(2,1,0xff00); // signed PB/PD, including the 28-bit wrap
        a.beginVisibleLine();
        eq(-0x8000000,a.origin(2,0),"signed fixed-point wrap");
        eq(0,a.origin(2,1),"signed vertical slope");
        a.stepToNextLine(2,1,0x200);
        a.writeHalf(2,1,false,0x180);
        a.beginVisibleLine();
        eq(-0x7ffffff,a.origin(2,0),"unwritten axis keeps stepping");
        eq(0x180,a.origin(2,1),"axis write overrides only that axis");
        a.reloadNextVisibleLine();
        a.beginVisibleLine();
        eq(0x7ffffff,a.origin(2,0),"frame reload uses programmed, not evolved origin");
    }
    private static void imageOracle(String path,int prefixOrigin)throws Exception{
        BufferedImage img=ImageIO.read(new File(path));
        if(img==null)throw new AssertionError("unreadable reference image");
        eq(240,img.getWidth(),"reference width");eq(160,img.getHeight(),"reference height");
        // Public hardware BGX test: white source stripe at x239, identity DX.
        // The screenshot is in steady state: line 0 reloads the final
        // programmed value of the preceding frame's completed burst.
        // The latch model does not know this fixture or screen coordinates.
        int differences=0;
        for(int y=0;y<160;y++){
            int finalProgrammedOrigin=240-1;
            int latchColumn=239-(y==0?finalProgrammedOrigin:prefixOrigin);
            int wholeBurstColumn=239-finalProgrammedOrigin;
            for(int x=0;x<240;x++){
                int color=img.getRGB(x,y)&0xffffff;
                eq(x==latchColumn?0xffffff:0x429c08,color,"hardware BGX pixel ("+x+","+y+")");
                if(color!=(x==wholeBurstColumn?0xffffff:0x429c08))differences++;
            }
        }
        eq(318,differences,"whole-burst countermodel mismatches");
        System.out.println("PASS external BGX hardware pixels; whole-burst model differs at 318 of 38400");
    }
    public static void main(String[] args)throws Exception{
        eq(3,observableOrigin(4),"short transfer finished before line start");
        int origin=observableOrigin(240);
        eq(110,origin,"cross-line transfer origin");
        sameCycleOrder(false);sameCycleOrder(true);steppedOrigins();
        System.out.println("PASS short/long affine DMA latch, split high/low, both tie orders, signed carry and VBlank reload");
        if(args.length==1)imageOracle(args[0],origin);
        else if(args.length!=0)throw new IllegalArgumentException("optional BGX expected PNG");
    }
}
