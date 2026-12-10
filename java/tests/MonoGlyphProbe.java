package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class MonoGlyphProbe {
    public static void main(String[] args)throws Exception {
        int font=0x08000000+Integer.parseInt(args[1],16);
        byte[] want=Files.readAllBytes(Paths.get(args[0]));
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        for(int i=0;i<want.length;i++)if(g.rb(0x06000000+i)!=(want[i]&255))
            throw new AssertionError(String.format("píxel %d: %d vs %d",i,g.rb(0x06000000+i),want[i]));
        if(g.pc()!=0x08000218)throw new AssertionError("salida del pintor");
        for(int[] x: new int[][]{{-1,8,font-8},{96,8,font+768},{0,9,font-1},{0,0,font+8},{0,8,font+1}}){
            Game bad=new Game(new byte[0]);
            bad.R[2]=x[0];bad.R[6]=x[1];bad.R[3]=x[2];
            try {
                NativeMonoGlyph.row0(bad);
                throw new AssertionError("se aceptó un índice inválido");
            } catch(IllegalStateException e){
                if(!e.getMessage().contains("fuera de la fuente traducida"))throw e;
            }
        }
        if(args.length>2){
            java.lang.reflect.Method character=NativeMonoGlyph.class.getDeclaredMethod("char0",Game.class);
            for(int[] x:new int[][]{{0,0x08001c00},{3,0x08001bff},{2,0x08001c01},{1,0x08001c00}}){
                Game bad=new Game(new byte[0]);bad.R[3]=x[0];bad.R[4]=x[1];
                try{
                    character.invoke(null,bad);
                    throw new AssertionError("se aceptó un cursor de texto inválido");
                }catch(java.lang.reflect.InvocationTargetException e){
                    if(!(e.getCause() instanceof IllegalStateException)||
                            !e.getCause().getMessage().contains("texto fuera"))throw e;
                }
            }
        }
    }
}
