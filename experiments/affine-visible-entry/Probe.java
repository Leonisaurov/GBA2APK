package com.gba2apk.game;
import java.util.Arrays;
final class Probe {
    static void require(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static void stripe(Game g,int row,int xWhite){
        int[] pixels=g.pixels();
        for(int x=0;x<240;x++)require((pixels[row*240+x]&0xffffff)==(x==xWhite?0xffffff:0),
                "stripe "+row+","+x);
    }
    public static void main(String[] args){
        require(Program.NO_CARTRIDGE,"not detached");
        Game normal=new Game(new byte[0]);normal.stepFrame(500000);
        stripe(normal,1,3);stripe(normal,2,3);
        for(boolean beforeTie:new boolean[]{false,true}){
            Game g=new Game(new byte[0]);
            g.enableTestAffine(beforeTie);
            g.stepFrame(500000);
            require(Arrays.equals(g.testTimes,new long[]{1230,1232,1234}),"beats before/equal/after line");
            require(g.testEntryX==(beforeTie?0x200:0x100),"entry origin");
            stripe(g,1,beforeTie?4:5);stripe(g,2,3);
            require((g.testEntryIf&0x100)==0&&(g.testEntryControl&0x8000)!=0,"not completed at entry");
            require(g.testWrites==3&&g.testCompletions==1&&g.testCompleteAt==1235,"three beats, one completion");
            require((g.rh(0x04000202)&0x100)!=0&&(g.rh(0x040000ba)&0x8000)==0&&
                g.dmaSrc[0]==0x03000206&&g.dmaDst[0]==0x04000028&&g.testServiced==0,
                "finish publishes IF, pointers, disables; no CPU IRQ with IE/IME clear");
            System.out.printf("tie DMA first=%s row1 white x=%d row2 x=3; completion IRQ latched only after beats%n",
                beforeTie,beforeTie?4:5);
        }
    }
}
