package com.gba2apk.game;
import java.io.BufferedReader;
import java.io.FileReader;

public final class DetachedAluVectors {
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requiere código sin ROM");
        Game g=new Game(new byte[0]);
        try(BufferedReader rows=new BufferedReader(new FileReader(args[0]))){
            for(String line;(line=rows.readLine())!=null;){
                String[] v=line.split(" ");
                int key=Integer.parseUnsignedInt(v[0],16),dest=Integer.parseInt(v[1]);
                g.R[0]=Integer.parseUnsignedInt(v[3],16);g.R[1]=Integer.parseUnsignedInt(v[4],16);
                g.R[2]=0xabababab;g.CPSR=Integer.parseUnsignedInt(v[5],16);
                if(Program.run(g,key)==0)throw new AssertionError("bloque faltante: "+v[0]);
                System.out.printf("%08x %08x%n",g.R[dest],g.CPSR);
            }
        }
    }
}
