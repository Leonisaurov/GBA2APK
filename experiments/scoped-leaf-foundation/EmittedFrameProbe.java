package com.gba2apk.game;

final class EmittedFrameProbe {
    static final int ROW=0x02000600,ENTRY=0x08000141,OTHER=0x0800014f,POP=0x08000155;
    static final int WRITER=0x080001a1, CALL=0x08000101, LINK=0x08000105, SP=0x03007000;
    static void eq(int found,int expected,String why){
        if(found!=expected)throw new AssertionError(why+" "+Integer.toHexString(found)+" != "+Integer.toHexString(expected));
    }
    static boolean writer;
    static Game fresh(){
        Game g=new Game(new byte[0]);g.CPSR=0x3f;g.R[0]=ROW;g.R[1]=ENTRY;
        g.R[14]=LINK;g.R[15]=(writer?WRITER:CALL)&~1;g.R[13]=SP;g.R[4]=0xdeadcafe;g.R[5]=0xbeefcafe;
        if(!writer)g.ww(ROW+4,ENTRY);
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
    static void success(Game g,boolean nested){
        g.stepLogicFrame(700000);
        eq(g.rw(ROW+8),0x7a,"original AOT frame body");
        eq(g.R[13],SP,"ordinary POP recovers SP");
        eq(g.R[4],0xdeadcafe,"ordinary POP recovers r4");
        eq(g.R[5],0xbeefcafe,"ordinary POP recovers r5");
        eq(g.R[0],LINK,"final POP recovers saved Thumb link");
        eq(g.R[14],nested?0x0800014d:LINK,"live LR follows the real BL");
        eq(g.pc(),LINK&~1,"ordinary exact BX return");
        System.out.println("TIMING "+g.blocks()+" "+g.cycle+" "+g.frames());
    }
    public static void main(String[] args)throws Exception{
        writer=args.length>2&&"writer".equals(args[2]);
        boolean nested=writer||args.length>2&&"nested".equals(args[2]);
        final int CHILD=0x08000181,CONT=0x0800014d;
        final int beforeReturn=writer?11:9; // boundary just after the nested return or simple body
        final int nextKey=nested?CONT:POP;
        Game good=fresh();
        if(args[0].equals("fifo"))fifo(good,(nested?13:10)+(writer?3:0));
        success(good,nested);
        if(args[0].equals("baseline"))return;
        if(args[0].equals("fifo")){
            if(good.dmaSrc[1]<=0x03000100)throw new AssertionError("FIFO never ran");
            if(writer){
                Game storeBoundary=fresh();fifo(storeBoundary,1);
                failed(storeBoundary,ENTRY);
                eq(storeBoundary.rw(ROW+4),ENTRY,"the ordinary store retired before expiry");
                eq(storeBoundary.rw(ROW+8),0,"expired writer edge never enters the callback");
                eq(storeBoundary.dmaSrc[1],0x03000120,"actual refills invalidated writer authority");
            }
            Game deadline=fresh();fifo(deadline,beforeReturn);
            failed(deadline,nextKey);
            eq(deadline.rw(ROW+8),0x7a,"boundary retires and charges genuine body");
            eq(deadline.dmaSrc[1],0x03000110,"genuine refill triggered at denied boundary");
            eq(deadline.R[13],SP-12,"expiry never starts POP");
            Game irq=fresh();fifo(irq,80);irq.cycle=160*Game.LINE-beforeReturn;
            irq.wh(0x04000004,8);irq.wh(0x04000200,1);irq.ww(0x03007ffc,0x080001e0);
            failed(irq,0x080001e0);
            eq(irq.CPSR&31,0x12,"actual hardware scheduler accepted VBlank");
            eq(irq.rw(ROW+8),0x7a,"interruption occurred after private body before epilogue");
            eq(Program.run(irq,nextKey),0,"no private continuation survives IRQ");
            System.out.println("PASS framed FIFO margin, real refill on expiry, actual IRQ revocation");
            return;
        }
        for(int k:nested?new int[]{ENTRY,OTHER,POP,CHILD,CONT}:new int[]{ENTRY,OTHER,POP}){
            Game forge=fresh();forge.R[15]=k&~1;
            eq(JavaBlock0.run(forge,k),0,"removed from global shard switch");
            eq(Program.run(forge,k),0,"no membership-only authority");
            failed(forge,k);
        }
        if(writer){
            eq(good.rw(ROW+4),ENTRY,"actual literal writer published the slot");
            for(int key:new int[]{CALL,0x08000121}){
                Game stale=fresh();stale.ww(ROW+4,ENTRY);stale.R[15]=key&~1;
                failed(stale,ENTRY);
                eq(stale.rw(ROW+8),0,"pre-existing word and LR do not authorize the leaf");
            }
        }
        Game other=fresh();other.ww(ROW+12,1);failed(other,OTHER);
        eq(other.rw(ROW+8),0,"refused branch did not run");
        eq(other.R[13],SP-12,"no guessed epilogue on refusal");
        Game alias=fresh();alias.R[13]+=0x8000;failed(alias,ENTRY);
        Game overlap=fresh();overlap.R[13]=ROW+12;failed(overlap,ENTRY);
        eq(overlap.rw(ROW+4),ENTRY,"stack cannot overwrite callback owner");
        if(nested){
            // Test-only staging uses the real emitted CALL, scheduler and
            // private BL to mint a child permit. Inject bad state before the
            // next dispatch; never fabricate a capability.
            for(int kind=0;kind<4;kind++){
                Game injected=fresh();
                java.lang.reflect.Field frame=Game.class.getDeclaredField("privateLeafFrame");
                frame.setAccessible(true);frame.setBoolean(injected,true);
                int[] real=writer?new int[]{WRITER,CALL,0x08000121,ENTRY}:new int[]{CALL,0x08000121,ENTRY};
                for(int key:real){
                    injected.key=key;
                    if(Program.run(injected,key)<=0)throw new AssertionError("staging did not retire "+key);
                    injected.blocks++;
                }
                eq(injected.pc(),CHILD&~1,"genuine BL went to independent child");
                eq(injected.R[14],CONT,"genuine BL set exact inner link");
                int forced=CHILD;
                if(kind==0){forced=CONT;injected.R[15]=CONT&~1;} // pretend the BX LR retired without running child
                if(kind==1)injected.R[14]+=2;
                if(kind==2)injected.R[13]-=4;
                if(kind==3)injected.ww(SP-4,CONT); // corrupt outer saved link, despite valid live LR
                injected.key=forced;
                eq(Program.run(injected,forced),0,"reject fake nested retirement/link/stack");
                eq(injected.rw(ROW+8),0,"rejected child did not write");
                injected.key=CHILD;
                eq(Program.run(injected,CHILD),0,"failure consumes witness");
            }
        }
        Game split=fresh();split.cycle=Game.FRAME-beforeReturn;
        split.stepLogicFrame(700000);
        eq(split.pc(),nextKey&~1,"original frame boundary before epilogue");
        java.nio.file.Path state=java.nio.file.Paths.get(args[1]);
        Headless.checkpoint(split,state,true);
        Game loaded=fresh();Headless.checkpoint(loaded,state,false);
        failed(loaded,nextKey);
        Headless.checkpoint(split,state,false);failed(split,nextKey);
        System.out.println("PASS scoped Thumb frame: exact AOT stack/return, private keys, denied branch, canonical stack, frame cut");
    }
}
