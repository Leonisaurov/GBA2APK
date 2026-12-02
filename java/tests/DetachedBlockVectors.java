package com.gba2apk.game;
import java.io.BufferedReader;
import java.io.FileReader;

public final class DetachedBlockVectors {
    private static final int RAM=0x02001000;
    public static void main(String[] args) throws Exception {
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requiere Java sin ROM");
        try(BufferedReader input=new BufferedReader(new FileReader(args[0]))){
            for(String line;(line=input.readLine())!=null;){
                String[] f=line.split(" ");
                int key=Integer.parseUnsignedInt(f[0],16),rn=Integer.parseInt(f[4]),off=Integer.parseInt(f[6]);
                g.wordObserver=null;
                for(int i=0;i<48;i++)g.ww(RAM+4*i,0x08a00101+i*0xa5);
                for(int i=0;i<16;i++)g.R[i]=0x89ab0000+0x105*i;
                g.R[rn]=RAM+96+off;
                g.CPSR=0x1f|((key&1)!=0?32:0)|(f[9].equals("1")?0x40000000:0);
                StringBuilder accesses=new StringBuilder();
                g.wordObserver=(read,address,value)->accesses.append(String.format(" %s:%08x:%08x",read?"r":"w",address,value));
                if(Program.run(g,key)==0)throw new AssertionError("bloque faltante "+f[0]);
                g.wordObserver=null;
                StringBuilder out=new StringBuilder(line.substring(0,line.indexOf(' ')));
                for(int v:g.R)out.append(String.format(" %08x",v));
                out.append(String.format(" %08x",g.CPSR));
                for(int i=0;i<48;i++)out.append(String.format(" %08x",g.rw(RAM+4*i)));
                System.out.println(out.append(" |").append(accesses));
            }
        }
    }
}
