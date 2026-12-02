package com.gba2apk.game;

public final class ThumbGnuStartupCopyProbe {
    private static final int[] WORDS={0,0x12345678,0x80000001,0x87654321};
    private static void need(boolean ok,String message){if(!ok)throw new AssertionError(message);}
    public static void main(String[] args){
        need(Program.NO_CARTRIDGE,"must be detached");
        Game g=new Game(new byte[0]);
        g.blockObserver=tag->{
            if(tag==0x0800019b){
                g.ww(0x030000d0,0x14f0cafe);
                g.ww(0x0200000c,0x14f0cafe);
                g.ww(0x02000020,0x14f0cafe);
                g.blockObserver=null;
            }
        };
        g.stepLogicFrame(300000);
        for(int i=0;i<WORDS.length;i++){
            need(g.rw(0x030000c0+i*4)==WORDS[i],"IWRAM word "+i);
            need(g.rw(0x02000010+i*4)==WORDS[i],"EWRAM word "+i);
        }
        need(g.rw(0x030000d0)==0x14f0cafe&&g.rw(0x0200000c)==0x14f0cafe&&
            g.rw(0x02000020)==0x14f0cafe,"neighbors modified");
        int[] corrupt={1,14};
        for(int reg:corrupt){
            Game bad=new Game(new byte[0]);
            bad.blockObserver=tag->{if(tag==0x0800019b)bad.R[reg]+=reg==1?-4:2;};
            try{bad.stepLogicFrame(300000);throw new AssertionError("accepted unproved CRT read");}
            catch(IllegalStateException err){
                need(err.getMessage().contains("lectura de cartucho no traducida"),"different failure: "+err);
            }
        }
        System.out.println("PASS GNU startup two writes, exact words, neighbors and live provenance guards");
    }
}
