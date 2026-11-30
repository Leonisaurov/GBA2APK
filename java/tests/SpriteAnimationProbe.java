package com.gba2apk.game;
public final class SpriteAnimationProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        final int[][] cases={{0,0,v[3],v[3]},{0,1,65535,-1},{1,0,65533,-3},{1,1,37,37},{1,2,65534,-2}};
        for(int[] c:cases){
            Game g=new Game(new byte[0]);int s=0x02001000;
            g.R[0]=s;g.ww(s+8,v[0]);g.wb(s+42,c[0]);g.wb(s+43,c[1]);g.wb(s+63,0x40);
            g.stepFrame(700000);
            if(g.R[7]!=0x7f||g.R[2]!=c[2]||g.R[0]!=c[3])
                throw new AssertionError("animation result "+g.R[7]+" "+g.R[2]+" "+g.R[0]);
            if(NativeSpriteAnimations.word(g,v[1],4)!=((v[4]<<16)|v[3])||
               NativeSpriteAnimations.word(g,v[2],4)!=(0x30000|65533)||
               NativeSpriteAnimations.pointer(g,v[0]+4)!=v[2])throw new AssertionError("packed fields");
            g.ww(s+100,0xdeadbeef);
            if(NativeSpriteAnimations.word(g,s+100,4)!=0xdeadbeef||
               NativeSpriteAnimations.pointer(g,s+100)!=0xdeadbeef)throw new AssertionError("RAM fallback");
            try{NativeSpriteAnimations.pointer(g,v[0]+8);throw new AssertionError("unknown cart pointer");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS translated sprite animation pointer, commands, signed reads and fallback guards");
    }
}
