package com.gba2apk.game;
public final class SwitchProbe {
    public static void main(String[] args) {
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(300000);
        int[] effects={11,-33,78,12,-17,72,-29,45};
        for(int i=0;i<12;i++){
            int expected=i<2||i>=10 ? -241 : effects[i-2];
            if(g.rw(0x02000000+4*i)!=expected)throw new AssertionError("return index "+(i-2));
        }
        for(int i=0;i<effects.length;i++)
            if(g.rw(0x02000100+4*i)!=effects[i])throw new AssertionError("write index "+i);
        if(g.rw(0x02000200)!=0x58b91af6)throw new AssertionError("completion");
        System.out.println("PASS detached Java: 12 returns, 8 writes, 1 mark");
    }
}
