package com.gba2apk.game;

/**
 * Experimental origin latch, independent of Game and the PPU renderer.
 * The owner supplies the ordered halfword commits and line boundaries.
 * It models only line-entry origins, not arbitrary visible-dot writes or
 * the hardware's exact ordering when a bus commit ties a line boundary.
 */
final class AffineLineLatch {
    private static final int MASK=0x0fffffff;
    private final int[] programmed=new int[4],cursor=new int[4],line=new int[4];
    private int dirty=15;

    /** Write an aligned little-endian half of BG2/3 X/Y (top nibble is not writable). */
    void writeHalf(int bg,int axis,boolean high,int value){
        int i=index(bg,axis);
        int prior=programmed[i];
        programmed[i]=high?(prior&0xffff)|(value&0xfff)<<16:(prior&0xfff0000)|(value&0xffff);
        dirty|=1<<i;
    }

    /** PPU reload for a new frame; VBlank writes still amend programmed refs. */
    void reloadNextVisibleLine(){dirty=15;}

    void beginVisibleLine(){
        for(int i=0;i<4;i++){
            if((dirty&(1<<i))!=0)cursor[i]=programmed[i];
            line[i]=sign28(cursor[i]);
        }
        dirty=0;
    }

    /** Advance pending origins; PB/PD are signed 8.8 deltas, supplied by owner. */
    void stepToNextLine(int bg,int pb,int pd){
        int i=index(bg,0);
        cursor[i]=(cursor[i]+(short)pb)&MASK;
        cursor[i+1]=(cursor[i+1]+(short)pd)&MASK;
    }

    /** Captured origin cannot be overwritten by a later write to a programmed half. */
    int origin(int bg,int axis){return line[index(bg,axis)];}
    int programmedOrigin(int bg,int axis){return sign28(programmed[index(bg,axis)]);}

    private static int sign28(int val){return val<<4>>4;}
    private static int index(int bg,int axis){
        if(bg<2||bg>3||axis<0||axis>1)throw new IllegalArgumentException("affine background/axis");
        return (bg-2)*2+axis;
    }
}
