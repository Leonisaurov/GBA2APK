package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class IndexedAbsoluteThumbDispatchProbe {
    public static void main(String[] a)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[0]));
        int selector=Integer.parseInt(a[1]),rd=Integer.parseInt(a[2]),base=Integer.parseInt(a[3]),
            count=Integer.parseInt(a[4]),table=Integer.parseInt(a[5]),done=Integer.parseInt(a[6]),index=Integer.parseInt(a[7]);
        for(int i=-1;i<=count+1;i++){
            Game g=new Game(rom);g.R[selector]=i;
            for(int j=0;j<30&&g.R[15]!=done;j++){
                int key=(g.R[15]&~1)|((g.CPSR&Game.CPSR_T)!=0?1:0);
                if(Program.run(g,key)==0)throw new AssertionError("missing case "+i);
            }
            if(g.R[15]!=done||(g.CPSR&Game.CPSR_T)==0||g.R[0]!=(i<0||i>=count?0x78:0x30+i))
                throw new AssertionError("wrong case, fallback, or Thumb state");
            System.out.printf("%d %x %x %x\n",i,g.R[0],g.R[rd],g.CPSR);
        }
        if(a.length>8){
            // LSL #2 discards the top bits. The scaled guard observes that
            // wrap; a CMP on the surviving original input must not.
            Game g=new Game(rom);g.R[selector]=0x40000002;
            for(int j=0;j<30&&g.R[15]!=done;j++){
                int key=(g.R[15]&~1)|((g.CPSR&Game.CPSR_T)!=0?1:0);
                if(Program.run(g,key)==0)throw new AssertionError("missing wrapped selector");
            }
            if(g.R[15]!=done||g.R[0]!=(a[8].equals("shift")?0x32:0x78))
                throw new AssertionError("wrong wrapped selector");
            System.out.printf("wrap %x %x %x%n",g.R[0],g.R[rd],g.CPSR);
        }
        if(Program.NO_CARTRIDGE){
            Game g=new Game(rom);g.R[index]=0;g.R[base]=table+4;
            reject(g);
            g.R[base]=table;g.R[index]=2;reject(g);g.R[index]=count*4;reject(g);
            try{g.rw(table);throw new AssertionError("generic jump table read");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
    }
    static void reject(Game g){
        try{
            Class.forName("com.gba2apk.game.NativeLocalThumbDispatch$B0").getDeclaredMethod("target0",Game.class).invoke(null,g);
            throw new AssertionError("unproved indexed target accepted");
        }catch(java.lang.reflect.InvocationTargetException e){
            if(!(e.getCause() instanceof IllegalStateException)||!e.getCause().getMessage().contains("selector fuera"))throw new AssertionError(e);
        }catch(ReflectiveOperationException e){throw new AssertionError(e);}
    }
}
