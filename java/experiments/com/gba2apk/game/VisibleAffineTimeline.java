package com.gba2apk.game;

import java.util.ArrayDeque;
import java.util.TreeMap;

/**
 * Opt-in CPU-commit timeline for affine origins, independent of Game and DMA.
 * Callers provide actual bus-commit timestamps; this does not estimate CPU
 * instruction cycles, render into the active row, or choose a hardware tie.
 */
final class VisibleAffineTimeline {
    enum Tie { WRITE_FIRST, LINE_FIRST }
    interface Capture { void line(long frame,int row,int x2,int y2,int x3,int y3); }

    private static final int FIRST=0x04000028,LAST=0x0400003e;
    private final AffineLineLatch latch=new AffineLineLatch();
    private final TreeMap<Long,ArrayDeque<Half>> writes=new TreeMap<>();
    private final int lineCycles,visible,total;
    private final Tie tie;
    private final int[] vertical={0,0,0,0};
    private long through=-1,nextLine=0,frame=0;
    private int row=0;
    private boolean advancing;

    private static final class Half {
        final int address,value;
        Half(int address,int value){this.address=address;this.value=value;}
    }

    VisibleAffineTimeline(int lineCycles,int visible,int total,Tie tie){
        if(lineCycles<1||visible<1||total<=visible||tie==null)throw new IllegalArgumentException("affine geometry");
        this.lineCycles=lineCycles;this.visible=visible;this.total=total;this.tie=tie;
    }

    /** Fixed PB/PD for this trace; timestamped matrix/display-mode writes are not modeled. */
    void verticalSteps(int bg,int pb,int pd){
        if(through>=0||bg<2||bg>3)throw new IllegalStateException("affine fixed slope setup");
        int at=(bg-2)*2;vertical[at]=pb;vertical[at+1]=pd;
    }

    void queueHalf(long at,int address,int value){
        checkHalf(at,address);enqueue(at,address,value);
    }

    /**
     * One known little-endian CPU store to an aligned reference register,
     * with both half-commit times supplied explicitly. Validate both before
     * enqueueing either; do not presume that a word is atomic on I/O.
     */
    void queueWord(long lowAt,long highAt,int address,int value){
        if((address&3)!=0||highAt<lowAt)throw new IllegalArgumentException("affine CPU word order");
        checkHalf(lowAt,address);checkHalf(highAt,address+2);
        enqueue(lowAt,address,value);enqueue(highAt,address+2,value>>>16);
    }

    private void checkHalf(long at,int address){
        if(at<=through||at>Long.MAX_VALUE-lineCycles||address<FIRST||address>LAST||
            (address&1)!=0||(address&15)<8)
            throw new IllegalArgumentException("affine CPU half commit");
    }
    private void enqueue(long at,int address,int value){
        writes.computeIfAbsent(at,k->new ArrayDeque<>()).add(new Half(address,value));
    }
    private void takeWrites(long at){
        for(Half h:writes.remove(at)){
            int off=h.address-FIRST;
            latch.writeHalf(2+(off>>>4),(off>>>2)&1,(off&2)!=0,h.value);
        }
    }
    private void takeLine(Capture capture){
        final int capturedRow=row;
        final long capturedFrame=frame;
        if(row==0)latch.reloadNextVisibleLine();
        if(row<visible){
            latch.beginVisibleLine();
            latch.stepToNextLine(2,vertical[0],vertical[1]);
            latch.stepToNextLine(3,vertical[2],vertical[3]);
        }
        if(++row==total){row=0;frame++;}
        nextLine+=lineCycles;
        // A capture observer cannot replay this boundary if it aborts.
        if(capturedRow<visible)capture.line(capturedFrame,capturedRow,
            latch.origin(2,0),latch.origin(2,1),latch.origin(3,0),latch.origin(3,1));
    }

    void advanceThrough(long target,Capture capture){
        if(target<through||target>Long.MAX_VALUE-lineCycles||capture==null)
            throw new IllegalArgumentException("affine CPU boundary");
        if(advancing)throw new IllegalStateException("reentrant affine CPU boundary");
        advancing=true;
        try{
            while(true){
                long write=writes.isEmpty()?Long.MAX_VALUE:writes.firstKey();
                long at=Math.min(nextLine,write);
                if(at>target)break;
                // Mark timestamp closed before its callbacks. Owners must enqueue
                // an edge's writes before entering it and specify tie policy.
                through=at;
                if(write==at&&(nextLine!=at||tie==Tie.WRITE_FIRST))takeWrites(at);
                else takeLine(capture);
            }
            through=target;
        }finally{advancing=false;}
    }
}
