package com.gba2apk.game;
import java.io.BufferedReader;
import java.io.FileReader;
import java.io.PrintWriter;

public final class DetachedMultiplyVectors {
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requiere Java sin ROM");
        Game g=new Game(new byte[0]);
        PrintWriter out=new PrintWriter(System.out);
        try(BufferedReader rows=new BufferedReader(new FileReader(args[0]))){
            for(String line;(line=rows.readLine())!=null;){
                String[] v=line.split(" ");
                int key=Integer.parseUnsignedInt(v[0],16);
                for(int i=0;i<4;i++)g.R[i]=Integer.parseUnsignedInt(v[4+i],16);
                g.R[4]=g.R[3];
                g.CPSR=Integer.parseUnsignedInt(v[8],16);
                // The C oracle independently determines whether ARM executes.
                boolean executes=g.cond(Integer.parseInt(v[1]));
                if(Program.run(g,key)==0)throw new AssertionError("bloque faltante: "+v[0]);
                if(g.R[4]!=Integer.parseUnsignedInt(v[7],16))throw new AssertionError("addend mutated");
                int mask=executes&&v[3].equals("1")?~0x20000000:-1;
                out.printf("%08x %08x %08x %08x %08x%n",g.R[0],g.R[1],g.R[2],g.R[3],g.CPSR&mask);
            }
        }
        out.flush();
    }
}
