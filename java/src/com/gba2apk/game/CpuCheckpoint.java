package com.gba2apk.game;

/**
 * Opt-in contract prototype for generated instruction checkpoints. This does
 * not decode, time the actual ARM bus, modify Game, or enter an IRQ itself.
 */
final class CpuCheckpoint {
    enum Result { BLOCK_DONE, YIELDED, MISSING }
    interface Lookup {
        Instruction find(int dispatchKey,int index);
    }
    interface Instruction {
        /** Exact address/mode for this generated operation, not ARM's pipelined R15. */
        int key();
        /** Fixed declared cost for the current model. No effects or timing updates. */
        int cycles();
        /** Called exactly once after admission. Returns the next architectural checkpoint. */
        Cursor retire(Cursor at);
    }
    interface Window {
        /** False when a device/bus deadline prevents starting this atomic step. */
        boolean admit(int key,int modelCycles);
        /** The owner charges the clock and reports if it needs an instruction boundary. */
        boolean retired(Cursor next,int modelCycles);
    }
    static final class Cursor {
        final int pc,dispatchKey,index;
        final boolean thumb;
        private final boolean irqReturn;
        private Cursor(int pc,boolean thumb,int dispatchKey,int index,boolean irqReturn){
            this.pc=pc;this.thumb=thumb;this.dispatchKey=dispatchKey;this.index=index;this.irqReturn=irqReturn;
        }
        static int key(int pc,boolean thumb){
            if((pc&(thumb?1:3))!=0)throw new IllegalArgumentException("checkpoint PC alignment");
            return pc|(thumb?1:0);
        }
        static Cursor dispatch(int pc,boolean thumb){return new Cursor(pc,thumb,key(pc,thumb),0,false);}
        int key(){return key(pc,thumb);}
        Cursor sequential(int instructionBytes){
            if(thumb?instructionBytes!=2&&instructionBytes!=4:instructionBytes!=4)
                throw new IllegalArgumentException("checkpoint instruction width");
            return new Cursor(pc+instructionBytes,thumb,dispatchKey,index+1,false);
        }
        /** Use a verified preserved token only on architectural PC/mode match after an IRQ. */
        static Cursor returnTo(int pc,boolean thumb,Cursor saved){
            int k=key(pc,thumb);
            return saved!=null&&saved.key()==k
                ?new Cursor(pc,thumb,saved.dispatchKey,saved.index,true):dispatch(pc,thumb);
        }
    }
    private Cursor next;
    CpuCheckpoint(Cursor start){if(start==null)throw new IllegalArgumentException("checkpoint");next=start;}
    Cursor next(){return next;}
    Result runBlock(Lookup program,Window window){
        for(;;){
            final Cursor at=next;
            final Instruction instruction=program.find(at.dispatchKey,at.index);
            if(instruction==null){
                if(at.index!=0)throw new IllegalStateException("missing translated continuation");
                return Result.MISSING;
            }
            final int cost=instruction.cycles();
            if(instruction.key()!=at.key()||cost<=0)
                throw new IllegalStateException("invalid translated instruction provenance or cycles");
            if(!window.admit(at.key(),cost))return Result.YIELDED;
            Cursor retired=instruction.retire(at);
            if(retired==null||retired.index!=0&&!retired.irqReturn&&
                (retired.dispatchKey!=at.dispatchKey||retired.index!=at.index+1||
                 retired.thumb!=at.thumb||!sequentialAddress(at,retired)))
                throw new IllegalStateException("invalid translated continuation");
            // Commit the checkpoint before notifying the window: the owner now
            // sees the actual next PC/mode, even on branch or interworking.
            next=retired;
            if(window.retired(retired,cost))return Result.YIELDED;
            if(retired.index==0||retired.irqReturn)return Result.BLOCK_DONE;
        }
    }
    private static boolean sequentialAddress(Cursor at,Cursor next){
        int delta=next.pc-at.pc;
        return delta==4||at.thumb&&delta==2;
    }
}
