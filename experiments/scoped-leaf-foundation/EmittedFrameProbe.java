package com.gba2apk.game;

final class EmittedFrameProbe {
    static final int ROW=0x02000600,ENTRY=0x08000141,OTHER=0x0800014f,POP=0x08000155;
    static final int CALL=0x08000101, LINK=0x08000105, SP=0x03007000;
    static void eq(int found,int expected,String why){
        if(found!=expected)throw new AssertionError(why+" "+Integer.toHexString(found)+" != "+Integer.toHexString(expected));
    }
    static Game fresh(){
        Game g=new Game(new byte[0]);g.CPSR=0x3f;g.R[0]=ROW;g.R[1]=ENTRY;
        g.R[14]=LINK;g.R[15]=CALL&~1;g.R[13]=SP;g.R[4]=0xdeadcafe;g.R[5]=0xbeefcafe;
        g.ww(ROW+4,ENTRY);
        return g;
    }
    static void failed(Game g,int pc){
        try{g.stepLogicFrame(700000);throw new AssertionError("ran through refused frame");}
        catch(IllegalStateException e){
            if(!e.getMessage().contains("bloque sin traducir"))throw e;
            eq(g.pc(),pc&~1,"exact refused PC");
        }
    }
    static void fifo(Game g,int deadline){
        g.wh(0x04000208,1);
        g.ww(0x040000bc,0x03000100);g.ww(0x040000c0,0x040000a0);g.wh(0x040000c6,0xb640);
        g.wh(0x04000082,0x0300);g.wh(0x04000100,65536-deadline);g.wh(0x04000102,0x80);
    }
    static void success(Game g){
        g.stepLogicFrame(700000);
        eq(g.rw(ROW+8),0x7a,"original AOT frame body");
        eq(g.R[13],SP,"ordinary POP recovers SP");
        eq(g.R[4],0xdeadcafe,"ordinary POP recovers r4");
        eq(g.R[5],0xbeefcafe,"ordinary POP recovers r5");
        eq(g.R[0],LINK,"final POP recovers saved Thumb link");
        eq(g.pc(),LINK&~1,"ordinary exact BX return");
        System.out.println("TIMING "+g.blocks()+" "+g.cycle+" "+g.frames());
    }
    public static void main(String[] args)throws Exception{
        Game good=fresh();
        if(args[0].equals("fifo"))fifo(good,10);
        success(good);
        if(args[0].equals("baseline"))return;
        if(args[0].equals("fifo")){
            if(good.dmaSrc[1]<=0x03000100)throw new AssertionError("FIFO never ran");
            Game deadline=fresh();fifo(deadline,9);
            failed(deadline,POP);
            eq(deadline.rw(ROW+8),0x7a,"boundary retires and charges genuine body");
            eq(deadline.dmaSrc[1],0x03000110,"genuine refill triggered at denied boundary");
            eq(deadline.R[13],SP-12,"expiry never starts POP");
            Game irq=fresh();fifo(irq,80);irq.cycle=160*Game.LINE-9;
            irq.wh(0x04000004,8);irq.wh(0x04000200,1);irq.ww(0x03007ffc,0x080001e0);
            failed(irq,0x080001e0);
            eq(irq.CPSR&31,0x12,"actual hardware scheduler accepted VBlank");
            eq(irq.rw(ROW+8),0x7a,"interruption occurred after private body before epilogue");
            eq(Program.run(irq,POP),0,"no private continuation survives IRQ");
            System.out.println("PASS framed FIFO margin, real refill on expiry, actual IRQ revocation");
            return;
        }
        for(int k:new int[]{ENTRY,OTHER,POP}){
            Game forge=fresh();forge.R[15]=k&~1;
            eq(JavaBlock0.run(forge,k),0,"removed from global shard switch");
            eq(Program.run(forge,k),0,"no membership-only authority");
            failed(forge,k);
        }
        Game other=fresh();other.ww(ROW+12,1);failed(other,OTHER);
        eq(other.rw(ROW+8),0,"refused branch did not run");
        eq(other.R[13],SP-12,"no guessed epilogue on refusal");
        Game alias=fresh();alias.R[13]+=0x8000;failed(alias,ENTRY);
        Game overlap=fresh();overlap.R[13]=ROW+12;failed(overlap,ENTRY);
        eq(overlap.rw(ROW+4),ENTRY,"stack cannot overwrite callback owner");
        Game split=fresh();split.cycle=Game.FRAME-9;
        split.stepLogicFrame(700000);
        eq(split.pc(),POP&~1,"original frame boundary before epilogue");
        java.nio.file.Path state=java.nio.file.Paths.get(args[1]);
        Headless.checkpoint(split,state,true);
        Game loaded=fresh();Headless.checkpoint(loaded,state,false);
        failed(loaded,POP);
        Headless.checkpoint(split,state,false);failed(split,POP);
        System.out.println("PASS scoped Thumb frame: exact AOT stack/return, private keys, denied branch, canonical stack, frame cut");
    }
}
