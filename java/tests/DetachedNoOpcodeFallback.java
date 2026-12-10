package com.gba2apk.game;

public final class DetachedNoOpcodeFallback {
    private static final int MISSING_ARM=0x02007300,MISSING_THUMB=0x03004700,FLASH=0x03004800;
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached runtime required");
        try{
            new Game(new byte[4]);
            throw new AssertionError("runtime accepted cartridge data");
        }catch(IllegalArgumentException expected){
            if(!expected.getMessage().contains("cartucho"))throw expected;
        }
        Game known=new Game(new byte[0]);known.stepFrame(700000);
        if(known.R[2]!=7)throw new AssertionError("known generated Java method was not dispatched");

        Game arm=new Game(new byte[0]);
        arm.ww(MISSING_ARM,0xe3a00063);arm.ww(MISSING_ARM+4,0xeafffffe);
        reject(arm,MISSING_ARM,false,"unregistered ARM code");

        Game thumb=new Game(new byte[0]);
        thumb.wh(MISSING_THUMB,0x2063);thumb.wh(MISSING_THUMB+2,0xe7fe);
        reject(thumb,MISSING_THUMB,true,"unregistered Thumb code");

        Game flash=new Game(new byte[0]);
        flash.wh(FLASH,0x7800);flash.wh(FLASH+2,0x4770); // exact Flash helper signature
        flash.R[0]=0x0e000008;flash.wb(flash.R[0],0x9a);
        flash.R[14]=0x08000200;
        reject(flash,FLASH,true,"Flash signature without proven install mark");

        Game marked=new Game(new byte[0]);
        marked.writeProvenRamCodeWord(MISSING_ARM);
        marked.requireStartupCode(MISSING_ARM,4);
        reject(marked,MISSING_ARM,false,"prepared bytes without generated case");
        System.out.println("PASS detached dispatch refuses raw ARM, Thumb, an unmarked Flash signature and a mark without emitted code");
    }
    private static void reject(Game g,int address,boolean thumb,String reason){
        g.R[15]=address;
        g.CPSR=thumb?g.CPSR|Game.CPSR_T:g.CPSR&~Game.CPSR_T;
        int[] before=g.R.clone();
        int psr=g.CPSR;
        if(Program.run(g,address| (thumb?1:0))!=0)
            throw new AssertionError("generated table accepted "+reason);
        try{
            g.stepFrame(32);
            throw new AssertionError("Game executed "+reason);
        }catch(IllegalStateException expected){
            if(!expected.getMessage().startsWith("bloque sin traducir"))throw expected;
        }
        if(g.CPSR!=psr||!java.util.Arrays.equals(before,g.R))
            throw new AssertionError("failed dispatch changed guest state: "+reason);
    }
}
