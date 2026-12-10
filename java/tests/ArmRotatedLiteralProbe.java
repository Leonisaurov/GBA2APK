package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Arrays;

public final class ArmRotatedLiteralProbe {
    public static void main(String[] a)throws Exception{
        if(Program.NO_CARTRIDGE!=(a.length==2))throw new AssertionError("wrong cartridge contract");
        Game g=new Game(Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[2])));
        int[] before=new int[16],want=new int[16];int cases=0,takenPc=0;
        for(String row:Files.readAllLines(Paths.get(a[0]))){
            String[] f=row.split(" ");
            int pc=Integer.parseInt(f[0]),rd=Integer.parseInt(f[1]),cond=Integer.parseInt(f[2]),
                value=Integer.parseUnsignedInt(f[3]),target=Integer.parseInt(f[4]);
            for(int flags=0;flags<16;flags++){
                int psr=flags<<28|0x1f;
                boolean z=(flags&4)!=0,take=cond==14||cond==0&&z||cond==1&&!z;
                for(int i=0;i<before.length;i++)before[i]=0x990022d0+i*0x1132;
                before[15]=pc;
                System.arraycopy(before,0,g.R,0,16);System.arraycopy(before,0,want,0,16);g.CPSR=psr;
                boolean movesPc=rd==15&&take;
                if(movesPc)want[15]=target;
                else{
                    want[15]=pc+8;want[6]=0x33;
                    if(take)want[rd]=value;
                }
                if(Program.run(g,pc)==0||!Arrays.equals(g.R,want)||g.CPSR!=psr)
                    throw new AssertionError(String.format("at %08x: Rd=%d cond=%x flags=%x expected %s got %s",
                        pc,rd,cond,flags,Arrays.toString(want),Arrays.toString(g.R)));
                if(movesPc){
                    if(Program.run(g,g.R[15])==0||g.R[7]!=0x47)
                        throw new AssertionError("rotated word did not seed the ARM target");
                    takenPc++;
                }
                cases++;
            }
        }
        if(Program.NO_CARTRIDGE){
            int denied=Integer.parseInt(new String(Files.readAllBytes(Paths.get(a[1])),java.nio.charset.StandardCharsets.US_ASCII));
            try{
                Program.run(g,denied);
                throw new AssertionError("incomplete physical word was lowered");
            }catch(IllegalStateException expected){
                if(!expected.getMessage().contains("cartucho"))throw expected;
            }
            try{
                g.rw(0x08000244);
                throw new AssertionError("literal lowering exposed its neighboring word to runtime");
            }catch(IllegalStateException expected){
                if(!expected.getMessage().contains("cartucho"))throw expected;
            }
        }
        System.out.println("PASS "+cases+" ARM PC-relative literal states ("+takenPc+" taken PC loads), "+
            (Program.NO_CARTRIDGE?"without ROM and with bounds guards":"with ROM"));
    }
}
