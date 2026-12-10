package com.gba2apk.game;

public final class DmaArmStmProbe {
    private static void sealed(Runnable action,String why) {
        try{action.run();throw new AssertionError("expected rejection: "+why);}
        catch(IllegalStateException e){if(!e.getMessage().contains(why))throw e;}
    }
    public static void main(String[] args) {
        int dest=Integer.parseInt(args[0]),mark=Integer.parseInt(args[1]),used=Integer.parseInt(args[2]),
            base=Integer.parseInt(args[3]),baseAfter=Integer.parseInt(args[4]),count=Integer.parseInt(args[5]),source=Integer.parseInt(args[6]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached only");
        Game g=new Game(new byte[0]);
        sealed(()->g.requireStartupCode(dest,used),"todavía no preparada");
        g.ww(dest-4,0x1234abcd);g.ww(dest+32,0x5678dcba);
        g.stepLogicFrame(700000);
        g.requireStartupCode(dest,used);
        if(g.reg(6)!=mark||g.reg(base)!=baseAfter||g.dmaCountLatch(3)!=count||g.ldrh(0x040000dc)!=0||
            g.dmaSrc[3]!=source+32||g.dmaDst[3]!=dest+32||g.rw(dest-4)!=0x1234abcd||g.rw(dest+32)!=0x5678dcba)
            throw new AssertionError("wrong code, writeback, DMA state or neighbors");
        sealed(()->g.rw(source),"cartucho no traducida");
        g.wh(dest+((dest>>>24)==2?0x40000:0x8000),0);
        sealed(()->g.requireStartupCode(dest,used),"todavía no preparada");
        int form=args.length==11?Integer.parseInt(args[10]):0,valueReg=Integer.parseInt(args[9]),
            mode=count==8?0x8400:0x8000;
        boolean split=form!=0,half=form==2;
        int control=half?0xabcd0000|mode:mode<<16|count;
        Game wrong=new Game(new byte[0]);
        int originalSrc=split?source:0,originalDst=split?dest+4:0;
        if(split){wrong.ww(0x040000d4,originalSrc);wrong.ww(0x040000d8,originalDst);}
        if(half)wrong.wh(0x040000dc,count);
        wrong.R[base]=0x040000d4;
        if(!split){
            wrong.R[Integer.parseInt(args[7])]=source;
            wrong.R[Integer.parseInt(args[8])]=dest+4;
        }
        wrong.R[valueReg]=control;
        if(NativeCrtData.armBank0(wrong)||wrong.rw(0x040000d4)!=originalSrc||wrong.rw(0x040000d8)!=originalDst||
            wrong.dmaCountLatch(3)!=(half?count:0)||wrong.ldrh(0x040000dc)!=0||wrong.ldrh(0x040000de)!=0||wrong.R[base]!=0x040000d4)
            throw new AssertionError("stale live destination allowed partial execution");
        sealed(()->wrong.requireStartupCode(dest,used),"todavía no preparada");
        if(half){
            for(int mismatch=0;mismatch<3;mismatch++){
                Game denied=new Game(new byte[0]);denied.R[base]=0x040000d4;
                denied.ww(0x040000d4,source+(mismatch==2?4:0));denied.ww(0x040000d8,dest);
                int liveCount=count+(mismatch==0?1:0);
                denied.wh(0x040000dc,liveCount);denied.R[valueReg]=control|(mismatch==1?0x1000:0);
                denied.ww(dest,0x31415926);
                if(NativeCrtData.armBank0(denied)||denied.dmaCountLatch(3)!=liveCount||denied.ldrh(0x040000dc)!=0||
                    denied.ldrh(0x040000de)!=0||denied.rw(dest)!=0x31415926)
                    throw new AssertionError("invalid live count, timing or source changed DMA or RAM");
                sealed(()->denied.requireStartupCode(dest,used),"todavía no preparada");
            }
        }
        System.out.println("PASS translated ARM "+(half?"STRH count/control":split?"STR setup":"STMIA")+
            " installs a known bank; bus guards and mirror invalidation verified");
    }
}
