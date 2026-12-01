package com.gba2apk.game;
public final class SpriteCoordinatesProbe {
    public static void main(String[] args){
        int pc=Integer.parseInt(args[0]),base=Integer.parseInt(args[1]),ram=0x02001000;
        int size=Integer.parseInt(args[2]);
        for(int i=0;i<size;i++){
            int x=Integer.parseInt(args[3+i*2]),y=Integer.parseInt(args[4+i*2]);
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
        Game g=new Game(new byte[0]);
        int from=3+size*2,off=Integer.parseInt(args[from]),n=Integer.parseInt(args[from+1]);
        for(int i=0;i<n;i++)if(NativeSpriteLayout.offset0_0(g,off+i,i)!=Integer.parseInt(args[from+2+i]))
            throw new AssertionError("unsigned byte offset");
        for(int[] bad:new int[][]{{off,1},{off-1,-1},{off+n,n}}){
            try{NativeSpriteLayout.offset0_0(g,bad[0],bad[1]);throw new AssertionError("unproven offset");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        int alt=Integer.parseInt(args[from+2+n]),tag=Integer.parseInt(args[from+3+n]);
        if(NativeSpriteLayout.field0(g,alt,0)!=tag)throw new AssertionError("alternate template");
        int sibling=Integer.parseInt(args[from+4+n]);
        for(int i=0;i<size;i++){
            g.R[2]=i;g.R[15]=sibling&~1;g.CPSR|=32;
            if(Program.run(g,sibling)==0||g.R[1]!=Integer.parseInt(args[3+i*2])||g.R[2]!=Integer.parseInt(args[4+i*2]))
                throw new AssertionError("sibling coordinate ABI");
        }
        g.R[2]=size;g.R[15]=sibling&~1;g.CPSR|=32;
        try{Program.run(g,sibling);throw new AssertionError("sibling read past last row");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS translated signed x/y in both callers, unsigned Y and row bounds");
    }
}
