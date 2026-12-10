package com.gba2apk.game;
import java.io.BufferedReader;
import java.io.FileReader;

public final class DetachedBusVectors {
    public static void main(String[] args) throws Exception {
        final int base=0x02000e00;
        Game g=new Game(new byte[0]);
        try(BufferedReader in=new BufferedReader(new FileReader(args[0]))){
            for(String line;(line=in.readLine())!=null;){
                String[] v=line.split(" ");
                int key=Integer.parseUnsignedInt(v[0],16),off=Integer.parseInt(v[2]);
                boolean indexed=v[3].equals("1");
                int write=Integer.parseUnsignedInt(v[4],16);
                g.ww(base,0x88776655);g.ww(base+4,0x00ffa580);
                g.R[0]=indexed?base:base+off;g.R[1]=write;g.R[2]=0xabababab;g.R[3]=off;
                g.CPSR=0x1f|((key&1)!=0?32:0);
                if(Program.run(g,key)==0)throw new AssertionError("bloque faltante: "+v[0]);
                System.out.printf("%08x %08x %08x%n",g.R[2],g.rw(base),g.rw(base+4));
            }
        }
    }
}
