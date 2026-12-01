package com.gba2apk.game;
import java.util.Arrays;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class OutlinedArmDispatchProbe {
    public static void main(String[] in)throws Exception{
        boolean ref=in[0].equals("--reference");
        byte[] data=ref?Files.readAllBytes(Paths.get(in[1])):new byte[0];
        String[] a=ref?Arrays.copyOfRange(in,2,in.length):in;
        int dst=Integer.parseInt(a[0]),ptr=Integer.parseInt(a[1]),field=Integer.parseInt(a[2]),
            table=Integer.parseInt(a[3]),limit=Integer.parseInt(a[4]);
        int map=Integer.parseInt(a[5]),key=Integer.parseInt(a[6]),state=Integer.parseInt(a[7]),
            value=Integer.parseInt(a[8]),rows=Integer.parseInt(a[9]);
        java.lang.reflect.Method select=ref?null:Class.forName("com.gba2apk.game.NativeLocalArmDispatch")
            .getDeclaredMethod("select0",Game.class);
        for(int slot=0;slot<rows;slot++){
            Game g=new Game(data);g.R[key]=slot;g.R[state]=field;g.R[ptr]=map+slot*4;g.R[value]=-1;
            int status=g.CPSR,out=Integer.parseInt(a[10+slot]);
            if(ref)g.R[value]=g.rw(g.R[ptr]);else select.invoke(null,g);
            if(g.R[value]!=out||g.R[key]!=slot||g.R[state]!=field||g.R[ptr]!=map+slot*4||g.CPSR!=status)
                throw new AssertionError("wrong translated publisher "+slot);
            System.out.println("publish "+slot+" "+Integer.toHexString(g.CPSR)+" "+Arrays.toString(g.R));
        }
        if(!ref)for(int[] row:new int[][]{{-1,map,field},{rows,map+4*rows,field},{0,map,field+4},{1,map+2,field}}){
            Game g=new Game(data);g.R[key]=row[0];g.R[state]=row[2];g.R[ptr]=row[1];g.R[value]=-1;
            try{select.invoke(null,g);throw new AssertionError("accepted invalid publisher geometry");}
            catch(java.lang.reflect.InvocationTargetException e){
                if(!(e.getCause() instanceof IllegalStateException)||g.R[value]!=-1||
                    !e.getCause().getMessage().contains("fuera del selector de destinos ARM"))throw e;
            }
        }
        if(Program.NO_CARTRIDGE==ref)throw new AssertionError("Wrong cartridge mode");
        for(int j=10+rows;j<a.length;j+=2){
            int slot=Integer.parseInt(a[j]),target=Integer.parseInt(a[j+1]);
            Game g=new Game(data);g.ww(field,slot);g.stepFrame(700000);
            if(g.R[15]!=target+4||g.R[12]!=0x30+slot||g.R[dst]!=target||g.R[ptr]!=table+4*slot||
                g.rw(field)!=slot||(g.CPSR&32)!=0)throw new AssertionError("wrong ARM target or registers "+slot);
            System.out.println(slot+" "+Integer.toHexString(g.CPSR)+" "+Arrays.toString(g.R));
            if(!ref)try{g.rw(table+4*slot);throw new AssertionError("Exposed ordinary table read");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        if(!ref){
            for(int slot:new int[]{2,limit,-1,Integer.MIN_VALUE+limit}){
                Game g=new Game(data);g.ww(field,slot);
                try{g.stepFrame(700000);throw new AssertionError("accepted hole or out of bounds "+slot);}
                catch(IllegalStateException e){if(!e.getMessage().contains("fuera de la tabla de destinos ARM")&&
                    !e.getMessage().contains("destino de salto no traducido"))throw e;}
            }
            // Jump directly into the generated load helper with inconsistent
            // fourth-byte geometry: it must neither rotate nor read cart ROM.
            java.lang.reflect.Method call=Class.forName("com.gba2apk.game.NativeLocalArmDispatch")
                .getDeclaredMethod("target0",Game.class);
            Game bad=new Game(data);bad.R[ptr]=table+1;bad.R[dst]=1;
            try{call.invoke(null,bad);throw new AssertionError("accepted unaligned index");}
            catch(java.lang.reflect.InvocationTargetException e){
                if(!(e.getCause() instanceof IllegalStateException)||
                    !e.getCause().getMessage().contains("fuera de la tabla de destinos ARM"))throw e;
            }
        }
    }
}
