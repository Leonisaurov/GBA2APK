package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class PooledThumbDispatchProbe {
    public static void main(String[] args)throws Exception{
        boolean reference=args[0].equals("ref");
        if(reference==Program.NO_CARTRIDGE)throw new AssertionError("modo de cartucho");
        int[] v=new int[args.length-2];
        for(int i=2;i<args.length;i++)v[i-2]=Integer.parseInt(args[i]);
        byte[] rom=reference?Files.readAllBytes(Paths.get(args[1])):new byte[0];
        int n=v.length-4;
        for(int i=0;i<=n+1;i++){
            Game g=new Game(rom);int slot=i==n+1?255:i;
            g.wb(v[1],slot);
            g.stepFrame(700000);
            if(i<n){
                if(g.R[7]!=v[i+4]||g.R[v[0]]!=0x08000000+v[2]+4*i)
                    throw new AssertionError("destino incorrecto "+i);
            }else if(g.R[7]!=0x7f||g.R[15]!=0x08000000+v[3]+2)throw new AssertionError("fuera de rango");
            if((g.CPSR&32)==0)throw new AssertionError("modo distinto");
            System.out.printf("%d %08x %08x %08x%n",slot,g.R[15],g.R[v[0]],g.CPSR);
        }
        if(!reference){
            Game g=new Game(new byte[0]);g.R[v[0]]=0x08000000+v[2];
            try{
                Class.forName("com.gba2apk.game.NativeLocalThumbDispatch$B0")
                    .getDeclaredMethod("target0",Game.class).invoke(null,g);
                throw new AssertionError("hueco aceptado");
            }catch(java.lang.reflect.InvocationTargetException e){
                if(!(e.getCause() instanceof IllegalStateException)||
                    !e.getCause().getMessage().contains("fuera de la tabla"))throw e;
            }
        }
    }
}
