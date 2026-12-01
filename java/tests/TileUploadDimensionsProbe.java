package com.gba2apk.game;
public final class TileUploadDimensionsProbe {
    public static void main(String[] args){
        int selector=Integer.parseInt(args[0]),table=Integer.parseInt(args[1]),n=Integer.parseInt(args[2]),
            countReg=Integer.parseInt(args[3]),addressReg=Integer.parseInt(args[4]),address=Integer.parseInt(args[5]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still attached");
        for(int i=0;i<n;i++){
            Game g=new Game(new byte[0]);g.wh(selector,i);g.stepLogicFrame(700000);
            int expected=((i&1)==0?32:64)<<(i<2?6:7);
            if(g.R[countReg]!=expected||g.R[addressReg]!=address)
                throw new AssertionError("wrong tile upload: selector "+i+", count "+g.R[countReg]);
            try{g.rw(table+4*i);throw new AssertionError("upload table became globally readable");}
            catch(IllegalStateException correct){}
        }
        Game bad=new Game(new byte[0]);bad.wh(selector,n);
        try{bad.stepLogicFrame(700000);throw new AssertionError("unsupported tile upload index read");}
        catch(IllegalStateException correct){
            if(!correct.getMessage().contains(Integer.toHexString(table+4*n)))throw correct;
        }
        System.out.println("PASS ROM detached: all "+n+" uploads exact, first invalid layout rejected");
    }
}
