package com.gba2apk.game;

public final class LocalThumbDispatchProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("se requiere Java sin ROM");
        int rd=Integer.parseInt(args[0]),first=0x08000000+Integer.parseInt(args[1]);
        for(int i=2;i<args.length;i++){
            int slot=i-2;
            Game g=new Game(new byte[0]);g.R[2]=slot;g.stepFrame(700000);
            if(g.R[7]!=Integer.parseInt(args[i])||g.R[rd]!=first+4*slot||(g.CPSR&0x20)==0)
                throw new AssertionError("destino incorrecto para el selector "+slot);
        }
        for(int slot:new int[]{-1,args.length-2}){
            Game g=new Game(new byte[0]);g.R[2]=slot;
            try{
                g.stepFrame(700000);
                throw new AssertionError("se aceptó selector fuera de la tabla");
            }catch(IllegalStateException ex){
                if(!ex.getMessage().contains("fuera de la tabla de destinos Thumb"))throw ex;
            }
        }
        System.out.println("PASS "+(args.length-2)+" destinos Thumb y dos rechazos");
    }
}
