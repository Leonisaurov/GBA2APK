package com.gba2apk.game;
import java.nio.file.Path;
import java.nio.file.Paths;

final class EmittedLeafProbe {
    static final int ROW=0x02000600, ENTRY=0x08000141, SCH=0x08000121, CALL=0x08000101, LINK=0x08000105;
    static Game fresh(){return new Game(new byte[0]);}
    static void eq(int a,int b,String why){if(a!=b)throw new AssertionError(why+":"+a+" != "+b);}
    static void ip(Game g,int target){
        g.CPSR=0x3f;g.R[0]=ROW;g.R[1]=ENTRY;g.R[14]=LINK;g.R[15]=target&~1;
        g.ww(ROW+4,ENTRY);
    }
    static void reject(Game g,String why){
        try{
            g.stepLogicFrame(700000);
            throw new AssertionError("not rejected: "+why);
        }catch(IllegalStateException expected){
            if(!expected.getMessage().contains("bloque sin traducir"))
                throw new AssertionError(why+" wrong exception",expected);
        }
        eq(g.rw(ROW+8),0,why+" did not execute private write");
    }
    static void checkpoint(Game g,Path path,boolean write)throws Exception{
        Headless.checkpoint(g,path,write);
    }
    static final int FIFO_SOURCE=0x03000100, FIFO_CONTROL=0x040000c6;
    static Game fifo(int deadline,int channel,boolean cascade){
        Game g=fresh();ip(g,CALL);
        g.ww(0x040000bc,FIFO_SOURCE);g.ww(0x040000c0,0x040000a0);
        g.wh(FIFO_CONTROL,0xb640);
        g.wh(0x04000082,0x0300); // FIFO A driven by timer0; no DMA or timer IRQ
        g.wh(0x04000100+4*channel,65536-deadline);
        g.wh(0x04000102+4*channel,cascade?0x84:0x80);
        return g;
    }
    static void fifoTests()throws Exception{
        // CALL and SCH each consume exactly one cycle in this fixture. An
        // overflow with deadline 3 not only permits both steps: it must
        // actually run later, during/after the private block's own advance.
        Game allowed=fifo(3,0,false);
        allowed.wh(0x04000208,1);
        allowed.stepLogicFrame(700000);
        eq(allowed.rw(ROW+8),0x7a,"armed FIFO, strict margin, and IME allowed");
        if(allowed.dmaSrc[1]<=FIFO_SOURCE)
            throw new AssertionError("ordinary timer/FIFO advancement was skipped");
        Game second=fifo(2,0,false);
        reject(second,"second edge ends exactly at FIFO deadline");
        eq(second.blocks(),2,"first edge was accepted before deadline");
        eq(second.dmaSrc[1],FIFO_SOURCE+16,"equality still performs real FIFO refill");
        Game first=fifo(1,0,false);
        reject(first,"first edge ends exactly at FIFO deadline");
        eq(first.dmaSrc[1],FIFO_SOURCE+32,"both timer overflows ran even after first-edge equality");
        // Inject only host lifecycle state here, not a guest root. This
        // independently checks expiry on consumption, after seal succeeded.
        Game stale=fifo(3,0,false);ip(stale,SCH);stale.key=CALL;
        java.lang.reflect.Field frame=Game.class.getDeclaredField("privateLeafFrame");
        frame.setAccessible(true);frame.setBoolean(stale,true);
        java.lang.reflect.Method seal=Game.class.getDeclaredMethod("sealPrivateLeafTiming",int.class);
        seal.setAccessible(true);
        stale.mintPrivateLeaf(CALL,SCH,ENTRY,ROW,16,4,LINK,true);
        seal.invoke(stale,1);
        stale.key=SCH;stale.blocks++;stale.cycle=3;
        if(stale.takePrivateLeaf(SCH,ENTRY,ROW,16,4,LINK))throw new AssertionError("expired grant accepted");
        stale.cycle=1;
        if(stale.takePrivateLeaf(SCH,ENTRY,ROW,16,4,LINK))throw new AssertionError("expired grant replayed");
        Game cascade=fifo(100,1,true);
        reject(cascade,"enabled cascaded timer cannot establish a strict deadline");
        eq(cascade.dmaSrc[1],FIFO_SOURCE,"no invented work for a cascade");
        Game irq=fifo(200,0,false);
        irq.cycle=160*Game.LINE-1;irq.wh(0x04000004,8);
        irq.wh(0x04000200,1);irq.wh(0x04000208,1);
        irq.ww(0x03007ffc,0x080001e0); // no translated handler; proves dispatch was redirected
        reject(irq,"real VBlank IRQ between two grants");
        eq(irq.CPSR&31,0x12,"real IRQ entered before the scheduler");
        eq(irq.pc(),0x080001e0,"real IRQ took precedence at the next dispatch");
        Game active=fifo(100,0,false);
        active.dmaRunning[1]=true;
        reject(active,"running DMA cannot use FIFO window");
        Game wrongDestination=fifo(100,0,false);
        wrongDestination.dmaDst[1]=ROW+4;
        reject(wrongDestination,"special DMA with unrelated destination denied");
        Game wrongExtra=fifo(100,0,false);
        wrongExtra.wh(0x040000de,0x9000);
        reject(wrongExtra,"armed video DMA cannot use FIFO window");
        Game wrongFlags=fifo(100,0,false);
        wrongFlags.wh(FIFO_CONTROL,0xf640);
        reject(wrongFlags,"FIFO DMA with IRQ enabled denied");
        System.out.println("PASS emitted FIFO deadline: 0B, one-tick edges, real exact-boundary refills, cascade, active DMA and real IRQ");
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        if(args.length==2&&"fifo".equals(args[1])){fifoTests();return;}
        boolean baseline=args.length==2;
        Game same=fresh();same.stepLogicFrame(700000);
        eq(same.rw(ROW+8),0x7a,"real compiled game path");
        eq(same.pc(),LINK&~1,"returns to exact caller");
        System.out.println("TIMING "+same.blocks()+" "+same.cycle+" "+same.frames());
        if(baseline)return;
        // A guest PC of identical provenance-shaped small values cannot call
        // either the ordinary dispatch or the host's live dispatcher at will.
        Game forged=fresh();ip(forged,ENTRY);
        eq(JavaBlock0.run(forged,ENTRY),0,"ordinary switch did not expose leaf");
        eq((Integer)JavaBlock0.class.getDeclaredMethod("runPrivateLeaf",Game.class).invoke(null,forged),0,"private entry itself also requires grant");
        eq(Program.run(forged,ENTRY),0,"direct call to generated top-level without host grant");
        reject(forged,"same row/LR/PC without live scheduler");
        Game forgedScheduler=fresh();ip(forgedScheduler,SCH);reject(forgedScheduler,"forged scheduler and matching LR");
        Game wrong=fresh();ip(wrong,SCH);wrong.R[14]=LINK+2;
        reject(wrong,"wrong caller return");
        Game wrongRow=fresh();ip(wrongRow,CALL);wrongRow.R[0]+=16;
        wrongRow.ww(ROW+20,ENTRY);
        reject(wrongRow,"wrong canonical receiver");
        Game alias=fresh();ip(alias,CALL);alias.R[0]+=0x40000;
        reject(alias,"mirrored row cannot mint");

        Game pending=fresh();
        pending.wh(0x04000200,1<<12);pending.wh(0x04000132,0x4001);pending.keys(1);pending.keys(0);
        if((pending.rh(0x04000202)&(1<<12))==0)throw new AssertionError("missing pending keypad IRQ");
        reject(pending,"pending masked IRQ");
        Game newIrq=fresh();ip(newIrq,CALL);newIrq.cycle=160*Game.LINE-2;
        newIrq.wh(0x04000004,8);newIrq.wh(0x04000200,1);
        eq(newIrq.rh(0x04000202)&1,0,"no VBlank IRQ before scheduler");
        reject(newIrq,"VBlank request appears between mint and redemption");
        eq(newIrq.rh(0x04000202)&1,1,"device really raised IRQ before rejection");
        eq(newIrq.blocks(),2,"scheduler retired before private refusal");
        Game activeIme=fresh();activeIme.wh(0x04000208,1);
        reject(activeIme,"IME enabled");
        Game dma=fresh();dma.wh(0x040000ba,0x9000);
        reject(dma,"armed HBlank DMA");
        reject(fifo(100,0,false),"quiet mode still rejects armed FIFO");
        Game timed=fresh();timed.enableExperimentalTimedRamDma();
        reject(timed,"experimental DMA queue cannot be proved quiescent");
        Game observed=fresh();observed.blockObserver=k->{};
        reject(observed,"instrumented dispatch");

        // End the real host frame exactly after the scheduler's one modeled
        // cycle. A snapshot then contains the private PC but not a permit;
        // both same-object repeat and fresh restore must fail closed.
        Path path=Paths.get(args[0]);
        Game cross=fresh();ip(cross,CALL);cross.cycle=Game.FRAME-2;
        cross.stepLogicFrame(700000);
        eq(cross.pc(),ENTRY&~1,"signal reached private key across frame boundary");
        eq(cross.rw(ROW+8),0,"no body before frame boundary");
        checkpoint(cross,path,true);
        Game restored=fresh();checkpoint(restored,path,false);
        reject(restored,"fresh restore private PC ungranted");
        checkpoint(cross,path,false);reject(cross,"same instance restored without grant");
        Game reset=fresh();ip(reset,CALL);reset.cycle=Game.FRAME-2;
        reset.stepLogicFrame(700000);
        reset.swi(0,0);
        ip(reset,ENTRY);
        reject(reset,"reset cannot retain prior grant");
        System.out.println("PASS normal emitted leaf, private dispatch, 0B, wrong caller/row, IRQ/DMA/observer, frame/checkpoint/reset negatives");
    }
}
