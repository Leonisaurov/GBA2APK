package com.gba2apk.game;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.Supplier;
import static com.gba2apk.game.CpuCheckpoint.Cursor;
import static com.gba2apk.game.CpuCheckpoint.Result;

public final class CpuCheckpointProbe {
    private static final int ARM=0x080000c0,THUMB=0x08000102,IRQ=0x03000000;
    private static void eq(Object want,Object got,String label){
        if(!want.equals(got))throw new AssertionError(label+": expected "+want+", got "+got);
    }
    private static CpuCheckpoint.Instruction op(Cursor at,int cost,Supplier<Cursor> effect){
        return new CpuCheckpoint.Instruction(){
            public int key(){return at.key();}
            public int cycles(){return cost;}
            public Cursor retire(Cursor at){return effect.get();}
        };
    }
    private static final class Window implements CpuCheckpoint.Window{
        int now,deadline=Integer.MAX_VALUE,irqAt=-1;
        Cursor irqReturn;
        public boolean admit(int key,int cycles){return cycles<=deadline-now;}
        public boolean retired(Cursor next,int cycles){
            now+=cycles;
            if(now!=irqAt)return false;
            irqReturn=next;return true;
        }
    }
    private static void clockBlockAndIrq(){
        Cursor arm=Cursor.dispatch(ARM,false),armSecond=arm.sequential(4),thumb=Cursor.dispatch(THUMB,true),irq=Cursor.dispatch(IRQ,false);
        Cursor thumbTail=thumb.sequential(4); // one indivisible Thumb long BL-sized operation in the model
        List<String> trace=new ArrayList<>();
        CpuCheckpoint.Instruction[] armOps={
            op(arm,2,()->{trace.add("ARM-store");return armSecond;}),
            op(armSecond,4,()->{trace.add("ARM-branch-exchange");return thumb;})
        },thumbOps={
            op(thumb,4,()->{trace.add("Thumb-long");return thumbTail;}),
            op(thumbTail,1,()->{trace.add("Thumb-store");return Cursor.dispatch(THUMB+6,true);})
        };
        final Window window=new Window();
        CpuCheckpoint.Lookup text=(key,index)->key==ARM?armOps[index]:key==(THUMB|1)?thumbOps[index]:
            key==IRQ?op(irq,3,()->{trace.add("ARM-handler");return Cursor.returnTo(THUMB+4,true,window.irqReturn);}):null;
        CpuCheckpoint cpu=new CpuCheckpoint(arm);
        window.deadline=5;
        eq(Result.YIELDED,cpu.runBlock(text,window),"admission defers step crossing DMA edge");
        eq(ARM+4,cpu.next().pc,"next architectural PC, not pipeline PC");
        eq(1,cpu.next().index,"still in first generated block");
        eq(2,window.now,"only retired cycles charged");
        eq(Arrays.asList("ARM-store"),trace,"no effects from admission denial");
        eq(Result.YIELDED,cpu.runBlock(text,window),"rejected retry");
        eq(Arrays.asList("ARM-store"),trace,"retry cannot re-run prefix");
        window.now=8; window.deadline=32; // bus owner releases at later absolute cycle
        eq(Result.BLOCK_DONE,cpu.runBlock(text,window),"ARM branch finishes");
        eq(THUMB|1,cpu.next().key(),"branch exchange Thumb route");
        eq(THUMB,cpu.next().pc,"Thumb PC is even even when dispatch key has bit T");
        window.irqAt=16;
        eq(Result.YIELDED,cpu.runBlock(text,window),"IRQ only after whole modeled Thumb step");
        eq(THUMB+4,window.irqReturn.pc,"IRQ records next architectural PC");
        eq(1,window.irqReturn.index,"resume stays in original generated block");
        eq(0,Cursor.returnTo(ARM+4,false,
            Cursor.dispatch(ARM,true).sequential(4)).index,"same PC in different mode never inherits old index");
        CpuCheckpoint handler=new CpuCheckpoint(irq);
        eq(Result.BLOCK_DONE,handler.runBlock(text,window),"IRQ-handler block returns to saved cursor");
        eq(THUMB+4,handler.next().pc,"IRQ return target");
        eq(Result.BLOCK_DONE,handler.runBlock(text,window),"Thumb tail resumes via IRQ return token");
        eq(Arrays.asList("ARM-store","ARM-branch-exchange","Thumb-long","ARM-handler","Thumb-store"),trace,
            "stateful actions occurred exactly once and in order");
        eq(20,window.now,"exactly one charge per admitted operation in this model");
    }
    private static void lookupFailures(){
        Cursor start=Cursor.dispatch(ARM,false);
        CpuCheckpoint cpu=new CpuCheckpoint(start);
        Window window=new Window();
        eq(Result.MISSING,cpu.runBlock((k,i)->null,window),"unknown dispatch is not a yield");
        eq(0,window.now,"missing blocks do not charge time");
        try{
            cpu.runBlock((k,i)->op(Cursor.dispatch(ARM+4,false),1,()->{
                throw new AssertionError("incorrect opcode mapping executed");
            }),window);
            throw new AssertionError("mismatched checkpoint should be rejected");
        }catch(IllegalStateException expected){
            eq("invalid translated instruction provenance or cycles",expected.getMessage(),"wrong address fails before effects");
        }
        try{
            cpu.runBlock((k,i)->i==0?op(start,1,()->start.sequential(4)):null,window);
            throw new AssertionError("missing internal checkpoint should never permit a fallback");
        }catch(IllegalStateException expected){eq("missing translated continuation",expected.getMessage(),"strict terminal miss");}
        try{
            Cursor.key(ARM|2,false);
            throw new AssertionError("misaligned ARM resume accepted");
        }catch(IllegalArgumentException expected){eq("checkpoint PC alignment",expected.getMessage(),"ARM mode checks alignment");}
    }
    public static void main(String[] args){
        clockBlockAndIrq();lookupFailures();
        System.out.println("PASS checkpoint admission, ARM/Thumb routing, explicit missing/yield and IRQ reentry without repeated effects");
    }
}
