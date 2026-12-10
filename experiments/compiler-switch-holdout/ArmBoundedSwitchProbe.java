package com.gba2apk.game;
public final class ArmBoundedSwitchProbe {
    public static void main(String[] a) {
        final int k=Integer.parseInt(a[0]),site=0x08000110+k*0x20;
        final int idx=new int[]{4,7,2,5}[k],base=new int[]{6,8,9,7}[k];
        final int stride=1<<new int[]{0,2,2,3}[k];
        final boolean byteEntry=k<2;
        final int[] targets={0x08000320,0x08000330,0x08000340,0x08000350};
        if(k==1)for(int n=0;n<4;n++)targets[n]+=4;
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge retained");
        Game run=new Game(new byte[0]);run.stepLogicFrame(300000);
        if(run.rw(0x02000000)!=33)throw new AssertionError("expected case 2");
        // An unproved base calculates a RAM address: the original instruction
        // must really perform its read, rather than trap or expose row 2.
        Game g=new Game(new byte[0]); int scratch=0x02000700;
        g.R[idx]=2;g.R[base]=scratch;g.R[15]=site;
        if(byteEntry)g.wb(scratch+2*stride,(byte)((targets[3]-site-12)>>(k==1?3:2)));
        else g.ww(scratch+2*stride,targets[3]);
        if(Program.run(g,site)<=0||g.R[15]!=targets[3])throw new AssertionError("exact-address miss did not run original: "+Integer.toHexString(g.R[15])+" R0="+Integer.toHexString(g.R[idx]));
        Game invalid=new Game(new byte[0]);invalid.R[idx]=4;invalid.R[base]=0x08000240+k*0x10;invalid.R[15]=site;
        try{Program.run(invalid,site);throw new AssertionError("unproved index read accepted");}
        catch(IllegalStateException e){if(!e.getMessage().contains("lectura de cartucho no traducida"))throw e;}
        System.out.println("PASS detached relocated case and exact-address/index fallback "+k);
    }
}
