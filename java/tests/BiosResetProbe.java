package com.gba2apk.game;

public final class BiosResetProbe {
    static final int IO=0x04000000,BASE=0x08000220;
    static void need(boolean predicate,String label,int mask){
        if(!predicate)throw new AssertionError(label+" (mask "+Integer.toHexString(mask)+")");
    }
    static int raw16(byte[] b,int a){return (b[a]&255)|(b[a+1]&255)<<8;}
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached probe required");
        boolean thumb=args[0].equals("thumb");
        int[] bank={0x0203fffe,0x03007dfe,0x050003fe,0x06017ffe,0x070003fe};
        for(int mode=0;mode<64;mode++){
            int mask=(mode&32)!=0?(mode&31)|128:mode;
            boolean general=(mask&128)!=0;
            Game g=new Game(new byte[0]);
            for(int a:bank)g.wh(a,0x6a71);
            g.wh(0x03007e00,0x9c71);
            g.wb(0x0e000113,(byte)0x19);
            g.wh(IO+0x4,0x5638);
            g.wh(IO+0x20,0x4718);g.wh(IO+0x28,0x4619);
            // SOUNDCNT_L is writable only when the PSG is on and masks
            // reserved bits; compare with the established pre-reset value.
            g.wh(IO+0x84,0x80);g.wh(IO+0x80,0x5577);g.wh(IO+0x128,0x4020);
            int soundBefore=g.ldrh(IO+0x80);
            need(soundBefore!=0,"nonzero sound control setup",mask);
            g.keys(1);g.wh(IO+0x132,0x4001);
            for(int ch=0;ch<4;ch++){
                int d=IO+0xb0+12*ch,t=IO+0x100+4*ch;
                g.ww(d,0x02000100+4*ch);g.ww(d+4,0x02000200+4*ch);
                g.wh(d+8,1);g.wh(d+10,0x9000); // next VBlank, not immediate
                g.wh(t,0x4000+ch);g.wh(t+2,0x00c1);
            }
            g.wh(IO+0x200,0x58);g.wh(IO+0x204,0x4045);g.wh(IO+0x208,1);
            // Arm a keypad request after setting the mask. The load and
            // call below use the compiled dispatcher, not a direct Java SWI.
            g.keys(0);g.keys(1);
            g.psr(0x1f|(thumb?32:0));g.R[0]=mask;g.R[15]=BASE;
            need(Program.run(g,BASE|(thumb?1:0))>0,"compiled SWI",mask);
            for(int i=0;i<bank.length;i++)
                need(g.ldrh(bank[i])==((mask&(1<<i))!=0?0:0x6a71),"memory group "+i,mask);
            need(g.ldrh(0x03007e00)==0x9c71,"IWRAM BIOS stack boundary",mask);
            need(g.rb(0x0e000113)==0x19,"cartridge save preserved",mask);
            need(g.ldrh(IO)==0x80,"forced blank",mask);
            need(g.ldrh(IO+0x80)==soundBefore&&g.ldrh(IO+0x128)==0x4020,"sound/serial groups not selected",mask);
            need(g.keysRegister()==0x3fe,"live held input",mask);
            need(g.ldrh(IO+0x20)==(general?0x100:0x4718),"affine matrix reset",mask);
            need(g.ldrh(IO+0x28)==(general?0:0x4619),"affine origin reset",mask);
            int status=raw16(g.io,4);
            need((status&~7)==(general?0:0x5638),"LCD control reset",mask);
            for(int ch=0;ch<4;ch++){
                int d=0xb0+12*ch,t=IO+0x100+4*ch;
                need(raw16(g.io,d+10)==(general?0:0x9000),"DMA control "+ch,mask);
                need(g.dmaSrc[ch]==(general?0:0x02000100+4*ch),"DMA source latch "+ch,mask);
                need(g.dmaDst[ch]==(general?0:0x02000200+4*ch),"DMA destination latch "+ch,mask);
                need(g.ldrh(t)==0x4000+ch&&g.ldrh(t+2)==(general?0:0xc1),"timer frozen count/control "+ch,mask);
                need(raw16(g.io,t-IO)==(general?0:0x4000+ch),"timer reload "+ch,mask);
            }
            need(g.ldrh(IO+0x200)==(general?0:0x58)&&g.ldrh(IO+0x208)==(general?0:1),"IRQ enable reset",mask);
            need(g.ldrh(IO+0x204)==(general?0:0x4045),"wait-state reset",mask);
            need((g.ldrh(IO+0x202)&0x1000)==(general?0:0x1000),"pending IRQ reset",mask);
            if(general){
                for(int ch=0;ch<4;ch++)g.wh(0x02000100+4*ch,0x4567);
                g.stepLogicFrame(700000);
                for(int ch=0;ch<4;ch++)need(g.ldrh(0x02000200+4*ch)==0,"queued DMA no longer fires",mask);
            }
        }
        System.out.println("PASS 64 "+args[0]+" RegisterRamReset masks, live boundaries, and cancelled DMA without cartridge");
    }
}
