package com.gba2apk.game;
public final class SignedRowThumbSwitchProbe {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        for(int offset:new int[]{4,18})for(int state=-2;state<=v[3]+1;state++){
            Game g=new Game(new byte[0]);
            g.R[v[1]]=offset;
            g.wh(v[0]+offset,state);
            g.wh(v[0]+(offset==4?18:4),99);
            g.stepFrame(700000);
            boolean yes=state>=0&&state<v[3];
            int pc=yes?v[4]+4*state:v[5];
            if(g.R[15]!=pc+2||g.R[7]!=(yes?0x44+state:127)||(g.CPSR&32)==0)
                throw new AssertionError("unexpected branch for signed selector "+state);
        }
        Game g=new Game(new byte[0]);
        final int[] hits={0};
        g.wordObserver=(read,address,value)->{
            if(!read||address!=v[6]+4||value!=v[4]+4)throw new AssertionError("wrong table bus event");
            hits[0]++;
        };
        g.R[v[2]]=v[6]+4;NativeLocalThumbDispatch.B0.target0(g);
        if(g.R[v[2]]!=v[4]+4||hits[0]!=1)throw new AssertionError("missing observing table read");
        g.wordObserver=null;
        g.ww(v[0]+0x40,0x11223344);g.R[v[2]]=v[0]+0x40;
        NativeLocalThumbDispatch.B0.target0(g);
        if(g.R[v[2]]!=0x11223344)throw new AssertionError("must use live off-table bus address");
        g.R[v[2]]=v[6]-4;
        try{NativeLocalThumbDispatch.B0.target0(g);throw new AssertionError("neighbor unowned cartridge word");}
        catch(IllegalStateException e){if(!e.getMessage().contains("lectura de cartucho no traducida"))throw e;}
        System.out.println("PASS all cases, signed fallback, live row address and detached out-of-table read");
    }
}
