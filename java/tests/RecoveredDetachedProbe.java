package com.gba2apk.game;

public final class RecoveredDetachedProbe {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("No era una compilación sin ROM");
        Game g=new Game(new byte[0]);
        g.stepFrame(700000);
        if(g.frames()<1||g.blocks()<1)throw new AssertionError("No ejecutó el juego de prueba");
        g.ww(0x040000bc,0x02001008);g.ww(0x040000c0,0x040000a0);
        g.ww(0x040000c8,0x02001218);g.ww(0x040000cc,0x040000a4);
        int[] input={0x0440,0xb600,0xb600,0x0000,0xb220,0x0440,0xbc60,0x0440,0xb640};
        int[] want={0x0440,0xb640,0xb600,0x0000,0xb640,0x0440,0xb440,0x0440,0xb640};
        for(int channel:new int[]{0x040000c6,0x040000d2})for(int i=0;i<input.length;i++){
            g.wh(channel,input[i]);
            if((g.rh(channel)&0xf7e0)!=want[i])throw new AssertionError(
                String.format("DMA %08x, %04x → %04x, esperado %04x",channel,input[i],g.rh(channel),want[i]));
        }
        System.out.println("PASS juego Java sin archivo GBA y 18 transiciones de DMA de audio");
    }
}
