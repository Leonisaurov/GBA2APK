package com.gba2apk.game;
public final class PackedSliceTilesProbe {
    public static void main(String[] args){
        int tag=Integer.parseInt(args[0]),payload=Integer.parseInt(args[1]),length=Integer.parseInt(args[2]),
            vram=Integer.parseInt(args[3]),fixture=Integer.parseInt(args[4]),stride=1<<tag,n=length/stride;
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still attached");
        for(int tile=0;tile<n;tile++){
            Game g=new Game(new byte[0]);g.R[11]=tile;
            g.wh(vram-2,0x7931);g.wh(vram+stride,0xbad1);
            g.stepLogicFrame(700000);
            for(int i=0;i<stride;i++){
                int expected=(227+7*(tile*stride+i)+31*fixture)&255;
                if(g.rb(vram+i)!=expected)throw new AssertionError("packed byte mismatch");
            }
            if(g.rh(vram-2)!=0x7931||g.rh(vram+stride)!=0xbad1)
                throw new AssertionError("changed a neighboring VRAM word");
            try{g.rb(payload);throw new AssertionError("unscoped resource read");}
            catch(IllegalStateException correct){}
        }
        Game bad=new Game(new byte[0]);bad.R[11]=n;
        try{bad.stepLogicFrame(700000);throw new AssertionError("read outside the tile slice");}
        catch(IllegalStateException correct){
            if(!correct.getMessage().contains(Integer.toHexString(payload+length)))throw correct;
        }
        System.out.println("PASS ROM detached: "+n+" packed tiles of "+stride+" bytes exactly, neighbors intact and illegal index rejected");
    }
}
