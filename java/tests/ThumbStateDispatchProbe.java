package com.gba2apk.game;
public final class ThumbStateDispatchProbe {
    public static void main(String[] args){
        int count=Integer.parseInt(args[0]),table=Integer.parseInt(args[1]),ram=0x02002100;
        for(int i=0;i<count;i++){
            Game g=new Game(new byte[0]);g.R[0]=ram;g.wh(ram,i);g.wb(ram+5,0x94);
            g.stepLogicFrame(700000);
            if(g.rb(ram+4)!=0x30+i||g.rb(ram+5)!=0x94||g.R[7]!=0x7c)
                throw new AssertionError("state callback "+i);
            try{NativeThumbCallbacks.flag0(g,table+count*4);throw new AssertionError("terminator treated as callback");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS state table dispatch and task cursor ABI");
    }
}
