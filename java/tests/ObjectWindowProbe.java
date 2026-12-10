package com.gba2apk.game;

public final class ObjectWindowProbe {
    private static final int IO=0x04000000,VRAM=0x06000000,PAL=0x05000000,OAM=0x07000000;
    private static final int BG=0x14ab,BACK=0x65a1,OBJ=0x7c1f;
    private static boolean stencil(int x,int y){return x>=0&&x<6&&y>=25&&y<33&&((x+2+3*(y-25))&3)!=1;}
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        g.wh(IO+0x20,256);g.wh(IO+0x26,256);g.wh(PAL,BACK);g.wh(PAL+514,OBJ);
        for(int i=0;i<240*160;i++)g.wh(VRAM+2*i,BG);
        for(int i=0;i<128;i++)g.wh(OAM+8*i,0x200);
        g.wh(OAM,0x819);g.wh(OAM+2,510);g.wh(OAM+4,512);  // Window x=-2, y=25.
        g.wh(OAM+8,25);g.wh(OAM+10,0);g.wh(OAM+12,513); // Normal sprite x=0.
        for(int y=0;y<8;y++){
            int pattern=0;
            for(int x=0;x<8;x++)if(((x+3*y)&3)!=1)pattern|=1<<(4*x);
            g.ww(VRAM+0x14000+y*4,pattern);g.ww(VRAM+0x14020+y*4,0x11111111);
        }
        g.wh(IO+0x40,0x0204);g.wh(IO+0x44,0x1b1f);
        g.wh(IO+0x48,0x0030); // Rectangular WIN0 shows normal OBJ but hides BG.
        g.wh(IO+0x4a,0x0400); // Only the OBJ stencil region shows BG.
        for(int variant=0;variant<3;variant++){
            g.wh(IO,variant==0?0x9403:variant==1?0xb403:0xa403);
            g.render();int[] pixels=g.pixels();
            for(int y=0;y<160;y++)for(int x=0;x<240;x++){
                boolean rect=variant!=0&&x>=2&&x<4&&y>=27&&y<31;
                int expected=rect?(variant==1?OBJ:BACK):variant<2&&stencil(x,y)?BG:BACK;
                int p=pixels[y*240+x],actual=(p>>>19&31)|((p>>>11&31)<<5)|((p>>>3&31)<<10);
                if(actual!=expected)throw new AssertionError("OBJ window variant "+variant+" at "+x+","+y);
            }
        }
        System.out.println("PASS transparent OBJ stencil, clipped OAM, normal sprites and rectangular window priority");
    }
}
