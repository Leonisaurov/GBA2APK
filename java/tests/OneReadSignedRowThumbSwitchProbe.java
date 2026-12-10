package com.gba2apk.game;
public final class OneReadSignedRowThumbSwitchProbe {
    static void check(boolean good,String why){if(!good)throw new AssertionError(why);}
    public static void main(String[] args){
        int[] x=new int[args.length];for(int i=0;i<x.length;i++)x[i]=Integer.parseInt(args[i]);
        int base=x[0],selector=x[1],n=x[2],first=x[3],fallback=x[4],table=x[5],field=x[6],alias=x[7];
        check(Program.NO_CARTRIDGE,"detached only");
        for(int idx:new int[]{7,255}){
            Game g=new Game(new byte[0]);
            int address=base+40*idx+field;g.wh(address-2,0xbeef);
            // Same instance, rewrite the live row and reinvoke the original
            // ARM boot/Thumb routine. No copied selector or cached case.
            for(int state=-2;state<=n+1;state++){
                g.R[15]=Program.ENTRY;g.CPSR&=~Game.CPSR_T;g.R[0]=0x33ee1100|idx;
                g.wh(address,state);
                g.stepLogicFrame(700000);
                boolean in=state>=0&&state<n&&state!=alias;
                int pc=in?first+4*state:fallback;
                check(g.R[15]==pc+2&&g.R[3]==(in?0x44+state:127)&&(g.CPSR&32)!=0,"wrong signed dispatch");
                check(g.rh(address)==(state&65535)&&g.rh(address-2)==0xbeef,"mutated row or neighbor");
            }
        }
        Game g=new Game(new byte[0]);
        final int chosen=alias==1?0:1;int[] observed={0};
        g.wordObserver=(read,address,value)->{
            check(read&&address==table+4*chosen&&value==first+4*chosen,"wrong table observation");observed[0]++;
        };
        g.R[selector]=table+4*chosen;NativeLocalThumbDispatch.B0.target0(g);
        check(g.R[selector]==first+4*chosen&&observed[0]==1,"missing proved observing read");
        g.wordObserver=null;
        int ea=base+0x40;g.ww(ea,0x12ab5678);g.R[selector]=ea;
        NativeLocalThumbDispatch.B0.target0(g);
        check(g.R[selector]==0x12ab5678,"did not execute original bus read");
        g.R[selector]=table-4;
        try{NativeLocalThumbDispatch.B0.target0(g);throw new AssertionError("read an unowned ROM neighbor");}
        catch(IllegalStateException e){check(e.getMessage().contains("lectura de cartucho no traducida"),"wrong refusal");}
        System.out.println("PASS zero/negative cases, mutable row, shared default and original effective-address fallback");
    }
}
