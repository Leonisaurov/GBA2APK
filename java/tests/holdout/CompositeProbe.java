package com.gba2apk.game;

final class CompositeProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("wrong compiled contract");
        // A known Java key alone cannot make uninstalled RAM executable.
        for(int address:new int[]{0x02003001,0x03002001}){
            Game notInstalled=new Game(new byte[0]);
            boolean denied=false;
            try { Program.run(notInstalled,address); }
            catch(IllegalStateException expected) { denied=true; }
            if(!denied||notInstalled.rw(0x02000004)!=0||notInstalled.rw(0x02000008)!=0)
                throw new AssertionError("uninstalled callback must not execute");
        }
        Game g=new Game(new byte[0]);
        g.stepFrame(700000);
        if(g.pc()!=Integer.parseInt(args[0],16)||(g.CPSR&Game.CPSR_T)!=0)
            throw new AssertionError("terminal mode or PC "+Integer.toHexString(g.pc()));
        int[] offsets={0,4,8,12,16,20,0x3c,0x40,0x44,0x48};
        for(int i=0;i<offsets.length;i++)
            System.out.printf(java.util.Locale.ROOT,"%s%08x",i==0?"":" ",g.rw(0x02000000+offsets[i]));
        System.out.println();
        g.wb(0x02003000,0x7f);
        boolean revoked=false;
        try { Program.run(g,0x02003001); }
        catch(IllegalStateException expected) { revoked=true; }
        if(!revoked||Program.run(g,0x03002001)==0)
            throw new AssertionError("overwriting EWRAM must revoke only that bank");
    }
}
