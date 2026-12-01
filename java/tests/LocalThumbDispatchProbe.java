package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Arrays;

public final class LocalThumbDispatchProbe {
    public static void main(String[] args)throws Exception{
        boolean reference=args.length>2&&args[0].equals("--reference");
        byte[] rom=reference?Files.readAllBytes(Paths.get(args[1])):new byte[0];
        if(Program.NO_CARTRIDGE==reference)throw new AssertionError("modo de cartucho incorrecto");
        if(reference)args=Arrays.copyOfRange(args,2,args.length);
        int reg=Integer.parseInt(args[0]),rd=Math.abs(reg),first=0x08000000+Integer.parseInt(args[1]);
        boolean word=reg<0;
        int fallback=Integer.parseInt(args[2]),count=args.length-3;
        for(int i=3;i<args.length;i++){
            int slot=i-3;
            Game g=new Game(rom);g.R[2]=slot;if(word)g.R[1]=0x12345678;g.stepFrame(700000);
            if(g.R[7]!=Integer.parseInt(args[i])||g.R[rd]!=first+4*slot+(rd==14&&!word?1:0)||(g.CPSR&0x20)==0)
                throw new AssertionError("destino incorrecto para el selector "+slot);
            if(word&&(g.R[0]!=slot||g.R[1]!=0x12345678||g.R[13]!=0x03007f00))
                throw new AssertionError("la variante de palabra alteró r0/r1/sp");
            record(g,slot);
        }
        for(int slot:new int[]{-1,count}){
            Game g=new Game(rom);g.R[2]=slot;
            if(fallback!=0){
                g.stepFrame(700000);
                if(g.R[7]!=127||g.R[15]!=0x08000000+fallback+2||(g.CPSR&0x20)==0)
                    throw new AssertionError("rama predeterminada incorrecta");
                record(g,slot);
                if(reference)continue;
                g=new Game(new byte[0]);g.R[2]=slot;g.R[3]=1;
            }
            if(reference)continue;
            try{
                g.stepFrame(700000);
                throw new AssertionError("se aceptó selector fuera de la tabla");
            }catch(IllegalStateException ex){
                String expected=rd==14?"fuera del helper de destinos Thumb":"fuera de la tabla de destinos Thumb";
                if(!ex.getMessage().contains(expected))throw ex;
            }
        }
        if(!reference){
            if(rd==14){
                Game g=new Game(new byte[0]);g.R[1]=0x0800022e;g.R[14]=0x08000301;
                try{
                    Class.forName("com.gba2apk.game.NativeLocalThumbDispatch")
                        .getDeclaredMethod("helper0",Game.class).invoke(null,g);
                    throw new AssertionError("el helper aceptó un LR sin tabla probada");
                }catch(java.lang.reflect.InvocationTargetException e){
                    Throwable cause=e.getCause();
                    if(!(cause instanceof IllegalStateException)||
                            !cause.getMessage().contains("fuera del helper de destinos Thumb"))throw e;
                }
            }
            System.out.println("PASS "+count+" destinos Thumb y dos rechazos"+
                    (fallback!=0?" tras probar el caso predeterminado":""));
        }
    }
    private static void record(Game g,int slot){
        System.out.println("TRACE "+slot+" "+Integer.toHexString(g.CPSR)+" "+Arrays.toString(g.R));
    }
}
