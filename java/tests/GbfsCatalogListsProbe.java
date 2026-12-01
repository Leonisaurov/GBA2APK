package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Arrays;

public final class GbfsCatalogListsProbe {
    private static void missing(Runnable action){
        try{action.run();throw new AssertionError("untyped catalog resource succeeded");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    private static Game at(byte[] rom,int pc){
        Game g=new Game(rom);g.CPSR|=Game.CPSR_T;g.R[15]=pc;return g;
    }
    private static void step(Game g,int target){
        for(int i=0;i<180;i++){
            if(g.R[15]==target)return;
            int k=(g.R[15]&~1)|((g.CPSR&Game.CPSR_T)!=0?1:0);
            if(Program.run(g,k)==0)throw new AssertionError("missing machine block "+Integer.toHexString(k));
        }
        throw new AssertionError("loop didn't reach the original stop");
    }
    private static int[] group(String x){return Arrays.stream(x.split(",")).mapToInt(Integer::parseInt).toArray();}
    public static void main(String[] argv)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(argv[0]));
        int imp=Integer.parseInt(argv[1]),payload=Integer.parseInt(argv[2]),stub=Integer.parseInt(argv[3]),
            alloc=Integer.parseInt(argv[4]),samples=payload+8,d=0x02004000;
        int[] a=group(argv[5]),b=group(argv[6]),c=group(argv[7]);
        int group2=samples+4*a.length+4,group3=group2+4*b.length+4;
        final int guard=0x73516042;
        for(boolean scalar:new boolean[]{false,true}){
            Game g=at(rom,imp+(scalar?398:72));
            g.R[4]=samples;g.ww(d-4,guard);g.ww(d+4*a.length,guard);
            if(scalar){g.R[0]=d;g.R[3]=a.length;}
            else{
                g.R[12]=a.length;g.R[0]=a.length>>>1;g.R[6]=samples;g.R[7]=g.R[8]=d;
            }
            step(g,stub);
            for(int j=0;j<a.length;j++)
                if(g.rw(d+4*j)!=a[j])throw new AssertionError("bad sample, index "+j+" scalar "+scalar);
            if(g.rw(d-4)!=guard||g.rw(d+4*a.length)!=guard||g.R[4]!=group2||g.R[8]!=b.length)
                throw new AssertionError("sample overrun, next pointer writeback or next count changed");
            System.out.printf("sample path scalar=%b flags=%08x r1=%08x source=%08x\n",scalar,g.CPSR,g.R[1],g.R[4]);
        }
        Game phase=at(rom,imp+238);phase.R[4]=group3-4;phase.R[3]=4*b.length;
        step(phase,stub);
        if(phase.R[8]!=c.length||phase.R[4]!=group3)throw new AssertionError("third count/writeback changed");
        for(int g=0;g<2;g++){
            int[] list=g==0?b:c;
            int site=imp+(g==0?196:322),base=g==0?group2:group3,reg=g==0?7:4;
            for(int i=0;i<list.length;i++){
                Game row=at(rom,site);
                row.R[8]=list.length;row.R[6]=i;row.R[reg]=base+4*i;
                step(row,alloc);
                if(row.R[3]!=list[i]||row.R[10]!=list[i]||row.R[reg]!=base+4*i+4||row.R[6]!=i)
                    throw new AssertionError("module read/writeback violated its register contract");
                System.out.printf("module%d[%d]=%d flags=%08x pointer=%08x\n",g+2,i,row.R[3],row.CPSR,row.R[reg]);
            }
        }
        if(Program.NO_CARTRIDGE){
            Game pair=at(rom,imp+72);
            pair.R[4]=samples;pair.R[6]=samples+4;pair.R[12]=a.length;pair.R[0]=a.length>>>1;pair.R[7]=pair.R[8]=d;
            pair.ww(d,guard);missing(()->Program.run(pair,(imp+72)|1));
            if(pair.rw(d)!=guard||pair.R[6]!=samples+4)throw new AssertionError("unproved pair changed RAM or pointer");
            Game row=at(rom,imp+196);
            row.R[6]=b.length;row.R[8]=b.length;row.R[7]=group2+4*b.length;
            missing(()->Program.run(row,(imp+196)|1));
            missing(()->pair.rw(samples));missing(()->pair.rw(group3));
        }
    }
}
