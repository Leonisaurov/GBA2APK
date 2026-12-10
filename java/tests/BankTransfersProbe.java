package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class BankTransfersProbe {
    private static final int USR=0x10, SYS=0x1f, FIQ=0x11, FLAG=0x980000c0;
    private static final int BASE=0x020032c0, GUARD=0x86bce912, TARGET=0x080010a3;
    private static int seed(int n){return 0x15151515+0x01010101*n;}
    private static int privateValue(int r){return 0xa2517450+r*317;}
    private static int fromBus(int r){return r==15?TARGET:0x93340000+93*r;}
    private static boolean banked(int reg,int mode){return reg>=13&&reg<15||mode==FIQ&&reg>=8&&reg<13;}
    private static void eq(int actual,int expected,String where){
        if(actual!=expected)throw new AssertionError(where+": "+Integer.toHexString(actual)+" != "+Integer.toHexString(expected));
    }
    private static int start(String mode,int anchor,int count){
        switch(mode){
            case "ia":return anchor;
            case "ib":return anchor+4;
            case "da":return anchor-4*(count-1);
            case "db":return anchor-4*count;
            default:throw new AssertionError(mode);
        }
    }
    private static Game scene(int mode,int low){
        Game g=new Game(new byte[0]);g.psr(FLAG|USR);
        for(int r=0;r<15;r++)g.R[r]=seed(r);
        g.psr(FLAG|mode);
        for(int r=0;r<15;r++)if(banked(r,mode))g.R[r]=privateValue(r);
        g.R[3]=BASE+low;
        for(int a=BASE-72;a<=BASE+72;a+=4)g.ww(a,GUARD);
        return g;
    }
    private static void test(int pc,String layout,boolean load,int mask,int mode,int low){
        Game g=scene(mode,low);int len=Integer.bitCount(mask),addr=start(layout,BASE,len);
        if(load)for(int i=0,r=0;r<15;r++)if((mask&(1<<r))!=0)g.ww(addr+4*i++,fromBus(r));
        if(Program.run(g,pc)==0)throw new AssertionError("fixture entry missing");
        eq(g.CPSR,FLAG|mode,"current CPSR");
        eq(g.R[3],BASE+low,"base without writeback");
        for(int i=0,r=0;r<15;r++){
            if((mask&(1<<r))==0)continue;
            eq(g.rw(addr+4*i++),load?fromBus(r):seed(r),"bus order");
            eq(g.R[r],banked(r,mode)?privateValue(r):load?fromBus(r):seed(r),"current bank r"+r);
        }
        eq(g.rw(addr-4),GUARD,"pre-guard");
        eq(g.rw(addr+4*len),GUARD,"post-guard");
        g.psr(FLAG|SYS);
        for(int r=0;r<15;r++)if((mask&(1<<r))!=0)
            eq(g.R[r],load?fromBus(r):seed(r),"user bank r"+r);
    }
    private static void exception(int pc,String layout,int mask,int mode,boolean thumb){
        Game g=scene(mode,0);int next=0x50000000|SYS|(thumb?32:0);
        g.msr(next,15,1);
        int addr=start(layout,BASE,Integer.bitCount(mask));
        for(int i=0,r=0;r<16;r++)if((mask&(1<<r))!=0)g.ww(addr+4*i++,fromBus(r));
        if(Program.run(g,pc)==0)throw new AssertionError("exception fixture entry missing");
        eq(g.CPSR,next,"CPSR restored from SPSR");
        eq(g.R[15],TARGET&~(thumb?1:3),"return PC alignment");
        eq(g.R[0],fromBus(0),"shared r0");
        eq(g.R[8],mode==FIQ?seed(8):fromBus(8),"user r8 after exception");
        eq(g.R[13],seed(13),"user SP after exception");
        g.psr(FLAG|mode);
        eq(g.R[8],fromBus(8),"previous exception r8");
        eq(g.R[13],fromBus(13),"previous exception SP");
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached test only");
        int transfers=0,exceptions=0;
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] v=line.split(" ");
            int pc=Integer.parseUnsignedInt(v[0],16),mask=Integer.parseUnsignedInt(v[3],16);
            if(v[4].equals("1"))for(int mode:new int[]{FIQ,0x12,0x13,0x17,0x1b})
                for(boolean thumb:new boolean[]{false,true}){exception(pc,v[1],mask,mode,thumb);exceptions++;}
            else for(int mode:new int[]{FIQ,0x12,0x13,0x17,0x1b})for(int low=0;low<4;low++){
                test(pc,v[1],v[2].equals("1"),mask,mode,low);transfers++;
            }
        }
        System.out.println("PASS "+transfers+" explicit user-bank transfers and "+exceptions+" ARM/Thumb exception returns, no ROM");
    }
}
