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
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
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
