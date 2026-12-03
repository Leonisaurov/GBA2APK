package com.gba2apk.game;

public final class TwoRegionProbe {
    static final int CELL=0x03006500, RAM=0x02005400, SOURCE=0x08000800;
    static int vram;
    static void check(boolean ok,String label){if(!ok)throw new AssertionError(label);}
    static Game seed(int dest,int flag){
        Game g=new Game(new byte[0]);g.ww(CELL,dest);g.wb(CELL+12,flag);
        for(int i=-1;i<=16;i++)g.wb(RAM+i,0x6b);
        for(int i=-2;i<=16;i+=2)g.wh(vram+i,0x9cbf);
        return g;
    }
    public static void main(String[] args){
        check(Program.NO_CARTRIDGE,"detached");
        vram=Integer.decode(args[16]);
        for(int flag:new int[]{0,1,2}){
            Game g=seed(RAM,flag);g.stepFrame(700000);
            check(g.R[7]==0x79&&g.rw(CELL+4)==16,"returned and exact size");
            for(int i=0;i<16;i++){
                int want=Integer.parseInt(args[i]);
                check(g.rb(RAM+i)==want,"RAM output "+i);
                check(g.rb(vram+i)==g.rb((vram|0x20000)+i),"periodic alias");
                check(g.rb(vram+i)==(flag==1?want:(i%2==0?0xbf:0x9c)),"VRAM output "+i+" flag "+flag);
            }
            check(g.rb(RAM-1)==0x6b&&g.rb(RAM+16)==0x6b,"RAM canaries");
            check(g.rh(vram-2)==0x9cbf&&g.rh(vram+16)==0x9cbf,"VRAM canaries");
            try{g.rb(SOURCE+4);throw new AssertionError("encoded source accessible");}
            catch(IllegalStateException e){check(e.getMessage().contains("cartucho no traducida"),"source denial");}
        }
        for(int bad:new int[]{vram,0x02045400}){
            Game g=seed(bad,1);
            try{g.stepFrame(700000);throw new AssertionError("alias admitted");}
            catch(IllegalStateException e){check(e.getMessage().contains("cartucho no traducida"),"alias denial");}
            for(int i=0;i<16;i+=2)
                check(g.rh(vram+i)==0x9cbf&&g.rh(RAM+i)==0x6b6b,"negative canaries");
        }
        System.out.println("PASS detached WRAM unpack and flag-qualified VRAM DMA, scoped source and exact canaries");
    }
}
