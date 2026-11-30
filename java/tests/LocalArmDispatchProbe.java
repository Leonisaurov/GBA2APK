package com.gba2apk.game;

public final class LocalArmDispatchProbe {
    public static void main(String[] args){
        int rd=Integer.parseInt(args[0]),index=Integer.parseInt(args[1]),count=Integer.parseInt(args[2]),
            table=0x08000000+Integer.parseInt(args[3]),thumb=Integer.parseInt(args[4]);
        for(int i=0;i<count;i++){
            Game g=new Game(new byte[0]);
            g.R[index]=i;g.R[10]=0xa0000000;g.stepFrame(700000);
            int want=table+count*4+8*i+(thumb==1?2:4);
            if(!Program.NO_CARTRIDGE||g.R[6]!=0x41+i||g.pc()!=want||(g.CPSR&32)!=(thumb*32)||
                    (g.CPSR&0x20000000)==0||g.R[2]!=2)
                throw new AssertionError("destino, modo o banderas inconsistentes "+i);
        }
        for(int i:new int[]{-1,count,Integer.MIN_VALUE}){
            Game bad=new Game(new byte[0]);bad.R[index]=i;
            try{
                bad.stepFrame(700000);
                throw new AssertionError("se aceptó índice fuera del salto");
            }catch(IllegalStateException e){
                if(!e.getMessage().contains("fuera de la tabla de destinos ARM"))throw e;
            }
        }
        Game bad=new Game(new byte[0]);bad.R[rd]=table+4;
        try{
            NativeLocalArmDispatch.target0(bad);
            throw new AssertionError("se aceptó una dirección distinta");
        }catch(IllegalStateException e){
            if(!e.getMessage().contains("fuera de la tabla de destinos ARM"))throw e;
        }
    }
}
