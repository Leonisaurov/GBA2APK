package com.gba2apk.game;

public final class ObjVariantTransitionsProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached Java");
        Game g = new Game(new byte[0]);
        int[] states = {0,0,1,0,2,0,3,1,1,2,1,3,2,2,3,3,0};
        int[] first = null;
        int transitions=0;
        g.ww(0x0601001c,0x6a9b0c3d);g.ww(0x06010040,0xa17bf258);
        g.wh(0x05000200,0x1234);g.wh(0x05000204,0x4155);
        for(int i=0;i<states.length;i++){
            int state=states[i];
            if(i>0){
                int edge=1<<(4*states[i-1]+state);
                if((transitions&edge)!=0)throw new AssertionError("duplicate transition");
                transitions|=edge;
            }
            g.R[0]=state;g.R[15]=Program.ENTRY;g.CPSR=0x1f;
            if(Program.run(g,Program.ENTRY)==0)throw new AssertionError("translation missing");
            g.render();
            int[] pixels=g.pixels();
            if(pixels.length!=240*160)throw new AssertionError("wrong picture dimensions");
            int left=(state&2)==0?16:20,color=(state&1)==0?0x7c00:0x03e0;
            for(int y=0;y<160;y++)for(int x=0;x<240;x++){
                int rgb=pixels[240*y+x];
                int actual=(rgb>>>19&31)|((rgb>>>11&31)<<5)|((rgb>>>3&31)<<10);
                int expected=x>=left&&x<left+4&&y>=20&&y<28?color:0;
                if(actual!=expected)throw new AssertionError("observation "+i+", pixel "+x+","+y+": "+Integer.toHexString(actual));
            }
            if(g.rw(0x0601001c)!=0x6a9b0c3d||g.rw(0x06010040)!=0xa17bf258||
               g.rh(0x05000200)!=0x1234||g.rh(0x05000204)!=0x4155)
                throw new AssertionError("changed neighboring resource");
            if(i==0)first=pixels;
            if(i==states.length-1&&!java.util.Arrays.equals(first,pixels))
                throw new AssertionError("failed exact return to normal");
        }
        if(transitions!=0xffff)throw new AssertionError("incomplete transition matrix");
        System.out.println("PASS 16 directed OBJ variant transitions in one translated game; 652800 exact RGB5 pixels and four neighbor guards");
    }
}
