package com.gba2apk.game;
public final class ThumbFlagDispatchProbe {
    public static void main(String[] args){
        int base=Integer.parseInt(args[0]),variant=Integer.parseInt(args[1]),ram=0x02001000;
        for(int flags=0;flags<16;flags++){
            Game g=new Game(new byte[0]);g.R[0]=ram;g.R[4]=ram;
            g.wb(ram+(variant==0?16:0),flags);
            g.stepLogicFrame(700000);
            int choice=(flags>>>(variant==0?2:3))&1;
            if(g.R[0]!=0x51+choice||g.R[7]!=0x79)throw new AssertionError("callback ABI "+flags);
            g.ww(ram+80,0x12345678);
            if(NativeThumbCallbacks.flag0(g,ram+80)!=0x12345678)throw new AssertionError("RAM fallback");
            try{NativeThumbCallbacks.flag0(g,base+2);throw new AssertionError("unaligned table");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS both Thumb callbacks execute for all flag combinations");
    }
}
