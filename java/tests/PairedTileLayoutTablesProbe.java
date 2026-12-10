package com.gba2apk.game;
public final class PairedTileLayoutTablesProbe {
    public static void main(String[] args){
        int ram=Integer.parseInt(args[0]),out=Integer.parseInt(args[1]),threshold=Integer.parseInt(args[2]),
            pa=Integer.parseInt(args[3]),pb=Integer.parseInt(args[4]),n=args.length-5;
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still attached");
        for(int i=0;i<n;i++){
            Game g=new Game(new byte[0]);g.wh(ram+16,i);
            g.stepLogicFrame(700000);
            int pitch=Integer.parseInt(args[i+5]);
            int expected=pitch*(i<threshold?2:8)+(((32*pitch-1)&0x5a)<<5);
            if(g.R[out]!=expected)throw new AssertionError("geometry index "+i+" returned "+g.R[out]+" instead of "+expected);
            for(int address:new int[]{pa+2*i,pb+2*i,pa+2*n,pb+2*n}){
                try{g.rb(address);throw new AssertionError("unscoped resource read");}
                catch(IllegalStateException correct){}
            }
        }
        Game bad=new Game(new byte[0]);bad.wh(ram+16,n);
        try{bad.stepLogicFrame(700000);throw new AssertionError("read outside table");}
        catch(IllegalStateException correct){
            if(!correct.getMessage().contains(Integer.toHexString(pa+2*n)))throw correct;
        }
        System.out.println("PASS ROM detached: "+n+" geometry selectors exact, next selector rejected");
    }
}
