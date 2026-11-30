package com.gba2apk.game;

public final class LocalArmDispatchProbe {
    public static void main(String[] args){
        int rd=Integer.parseInt(args[0]),index=Integer.parseInt(args[1]),count=Integer.parseInt(args[2]),
            table=0x08000000+Integer.parseInt(args[3]),thumb=Integer.parseInt(args[4]);
        boolean grouped=args.length>5&&Integer.parseInt(args[5])!=0;
        int hole=args.length>6?Integer.parseInt(args[6]):-1,
            ret=args.length>7?Integer.parseInt(args[7]):0;
        for(int i=0;i<count;i++){
            if(i==hole)continue;
            Game g=new Game(new byte[0]);
            int bank=grouped?(i&~3):0;
            g.R[index]=grouped?bank*4:i;
            g.R[9]=i-bank;g.R[10]=0xa0000000;g.stepFrame(700000);
            int want=ret!=0?0x08000000+ret:table+count*4+8*i+(thumb==1?2:4);
            if(!Program.NO_CARTRIDGE||g.R[6]!=0x41+i||g.pc()!=want||(g.CPSR&32)!=(thumb*32)||
                    (g.CPSR&0x20000000)==0||g.R[2]!=2)
                throw new AssertionError("destino, modo o banderas inconsistentes "+i);
        }
        for(int i:new int[]{-1,count,Integer.MIN_VALUE,hole}){
            Game bad=new Game(new byte[0]);
            bad.R[index]=grouped&&i!=Integer.MIN_VALUE?4*i:i;
            try{
                bad.stepFrame(700000);
                throw new AssertionError("se aceptó índice fuera del salto");
            }catch(IllegalStateException e){
                if(!e.getMessage().contains("fuera de la tabla de destinos ARM")&&
                        !e.getMessage().contains("destino de salto no traducido"))throw e;
            }
        }
        Game bad=new Game(new byte[0]);bad.R[rd]=table+1;
        try{
            NativeLocalArmDispatch.target0(bad);
            throw new AssertionError("se aceptó una dirección distinta");
        }catch(IllegalStateException e){
            if(!e.getMessage().contains("fuera de la tabla de destinos ARM"))throw e;
        }
    }
}
