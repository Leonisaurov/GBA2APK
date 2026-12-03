package com.gba2apk.game;
final class Probe {
    static final int SRC=0x03000220,BG2X=0x04000028,BG3X=0x04000038;
    static void need(boolean pass,String why){if(!pass)throw new AssertionError(why);}
    static boolean accepts(int ctl,int src,int dst,int count){
        return Shape.affine(3,2,ctl,src,dst,count,8,true,true,false);
    }
    public static void main(String[] args){
        need(Program.NO_CARTRIDGE,"not detached");
        need(accepts(0xa040,SRC,BG2X,240)&&accepts(0xe040,SRC,BG3X,4),"positive register/channel families");
        for(int ctl:new int[]{0xe440,0xe240,0xe840,0xe000,0xe0c0,0xd040,0x6040})
            need(!accepts(ctl,SRC,BG3X,4),"width/repeat/DREQ/step/timing/enable");
        for(int bad:new int[]{BG3X+2,BG2X+2,0x04010038,0x0400003c})
            need(!accepts(0xe040,SRC,bad,4),"exact low-X MMIO destination");
        need(!accepts(0xe040,SRC+1,BG3X,4)&&!accepts(0xe040,0x03007ffc,BG3X,4)&&
             !accepts(0xe040,0x03008220,BG3X,4)&&!accepts(0xe040,SRC,BG3X,257),"source alignment/range/mirror/limit");
        need(!Shape.affine(3,2,0xe040,SRC,BG3X,4,9,true,true,false)&&
             !Shape.affine(3,2,0xe040,SRC,BG3X,4,8,true,true,true)&&
             !Shape.affine(3,2,0xe040,SRC,BG3X,4,8,true,false,false)&&
             !Shape.affine(3,2,0xe040,SRC,BG3X,4,8,false,true,false),"arbitration/missing memory/nonvisible");
        Game cold=new Game(new byte[0]), candidate=new Game(new byte[0]);
        candidate.enableExperimentalTimedVideoDma();candidate.testAffineAdmission=true;
        cold.stepLogicFrame(500000);candidate.stepLogicFrame(500000);
        for(Game g:new Game[]{cold,candidate}){
            need((g.io[0x39]&255)==6&&(g.io[0x3a]&255)==1&&g.io[0x29]==0,"low-half alone changed");
            need((g.rh(0x04000202)&0x800)!=0&&(g.rh(0x040000de)&0x8000)==0&&
                 g.dmaSrc[3]==SRC+8&&g.dmaDst[3]==BG3X,"DMA3 cursor/IF/control");
        }
        need(cold.testAffineWrites==0&&candidate.testAffineWrites==4&&candidate.testAffineFinishes==1,
             "real timed BG3X writes");
        System.out.println("PASS original DMA3 to BG3X low, four scheduled beats, opposite axis and high half unchanged; rejecting shape controls");
    }
}
