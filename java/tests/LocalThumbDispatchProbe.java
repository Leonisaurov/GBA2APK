package com.gba2apk.game;

public final class LocalThumbDispatchProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("se requiere Java sin ROM");
        int rd=Integer.parseInt(args[0]),first=0x08000000+Integer.parseInt(args[1]);
        int fallback=Integer.parseInt(args[2]),count=args.length-3;
        for(int i=3;i<args.length;i++){
            int slot=i-3;
            Game g=new Game(new byte[0]);g.R[2]=slot;g.stepFrame(700000);
            if(g.R[7]!=Integer.parseInt(args[i])||g.R[rd]!=first+4*slot||(g.CPSR&0x20)==0)
                throw new AssertionError("destino incorrecto para el selector "+slot);
        }
        for(int slot:new int[]{-1,count}){
            Game g=new Game(new byte[0]);g.R[2]=slot;
            if(fallback!=0){
                g.stepFrame(700000);
                if(g.R[7]!=127||g.R[15]!=0x08000000+fallback+2||(g.CPSR&0x20)==0)
                    throw new AssertionError("rama predeterminada incorrecta");
                g=new Game(new byte[0]);g.R[2]=slot;g.R[3]=1;
            }
            try{
                g.stepFrame(700000);
                throw new AssertionError("se aceptó selector fuera de la tabla");
            }catch(IllegalStateException ex){
                if(!ex.getMessage().contains("fuera de la tabla de destinos Thumb"))throw ex;
            }
        }
        System.out.println("PASS "+count+" destinos Thumb y dos rechazos"+(fallback!=0?" tras probar el caso predeterminado":""));
    }
}
