package com.gba2apk.game;
public final class SpriteCoordinatesProbe {
    public static void main(String[] args){
        int pc=Integer.parseInt(args[0]),base=Integer.parseInt(args[1]),ram=0x02001000;
        for(int i=0;i<(args.length-2)/2;i++){
            int x=Integer.parseInt(args[2+i*2]),y=Integer.parseInt(args[3+i*2]);
            Game g=new Game(new byte[0]);g.R[6]=i;g.R[15]=pc;g.CPSR|=32;
            if(!Program.NO_CARTRIDGE||Program.run(g,pc|1)==0||g.R[1]!=x||g.R[2]!=y)
                throw new AssertionError("coordinate ABI");
            if(NativeSpriteLayout.coord0_0(g,base+4*i,2,false)!=(y&65535))
                throw new AssertionError("unsigned Y");
            g.wh(ram+2,-17);
            if(NativeSpriteLayout.coord0_0(g,ram,2,true)!=-17)
                throw new AssertionError("RAM fallback");
            try{NativeSpriteLayout.coord0_0(g,base+1,0,true);throw new AssertionError("unaligned pair");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS translated signed x/y constructor arguments and unsigned Y");
    }
}
