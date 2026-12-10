package com.gba2apk.game;
public final class SeparatedSignedRowThumbSwitchProbe {
    static void check(boolean good,String why){if(!good)throw new AssertionError(why);}
    public static void main(String[] args){
        int[] x=new int[args.length];for(int i=0;i<x.length;i++)x[i]=Integer.parseInt(args[i]);
        int base=x[0],input=x[1],selector=x[2],n=x[3],first=x[4],fallback=x[5],table=x[6],field=x[7],seed=x[8];
        check(Program.NO_CARTRIDGE,"detached only");
        for(int idx:new int[]{3,255})for(int state=-2;state<=n+1;state++){
            Game g=new Game(new byte[0]);g.R[input]=0x33ee1100|idx;
            int address=base+40*idx+field;
            g.wh(address,state);g.wh(address-2,0xbeef);
            g.stepLogicFrame(700000);
            int actual=state==0?seed:state;
            boolean in=actual>=0&&actual<n;
            int pc=in?first+4*actual:fallback;
            check(g.R[15]==pc+2&&g.R[3]==(in?0x44+actual:127)&&(g.CPSR&32)!=0,"wrong signed dispatch");
            check(g.rh(address)==(actual&65535)&&g.rh(address-2)==0xbeef,"wrong zero-update or neighbor");
        }
        Game g=new Game(new byte[0]);
        int[] observed={0};
        g.wordObserver=(read,address,value)->{
            check(read&&address==table+4&&value==first+4,"wrong table access");observed[0]++;
        };
        g.R[selector]=table+4;NativeLocalThumbDispatch.B0.target0(g);
        check(g.R[selector]==first+4&&observed[0]==1,"missing proved observing read");
        g.wordObserver=null;
        int ea=base+0x40;g.ww(ea,0x12ab5678);g.R[selector]=ea;
        NativeLocalThumbDispatch.B0.target0(g);
        check(g.R[selector]==0x12ab5678,"did not execute original bus read");
        g.R[selector]=table-4;
        try{NativeLocalThumbDispatch.B0.target0(g);throw new AssertionError("read an unowned ROM neighbor");}
        catch(IllegalStateException e){check(e.getMessage().contains("lectura de cartucho no traducida"),"wrong refusal");}
        System.out.println("PASS detached zero reread, signed cases, wrapped input byte and original effective-address fallback");
    }
}
