package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Arrays;

public final class ThumbGuardedLiteralProbe {
    private static final int RAM=0x02007a00,DATA=0xb9038fc7;
    public static void main(String[] a)throws Exception{
        if(Program.NO_CARTRIDGE!=(a.length==2))throw new AssertionError("wrong cartridge contract");
        Game g=new Game(Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[2])));
        int[] before=new int[16],want=new int[16];int cases=0;
        for(String row:Files.readAllLines(Paths.get(a[0]))){
            String[] f=row.split(" ");
            int pc=Integer.parseInt(f[0]),rn=Integer.parseInt(f[1]),rd=Integer.parseInt(f[2]),
                ptr=Integer.parseInt(f[3]),delta=Integer.parseInt(f[4]),size=Integer.parseInt(f[5]),value=Integer.parseUnsignedInt(f[6]);
            for(int flags=0;flags<16;flags++)for(int path=0;path<2;path++){
                int psr=flags<<28|0x3f,key=pc+2*path+1;
                for(int i=0;i<before.length;i++)before[i]=0x95002014+i*0x113;
                int effective=RAM+(ptr+delta&3),shift=8*(effective&(size-1));
                before[15]=key&~1;
                before[rn]=effective-delta;
                int half=(DATA>>>(16*((effective>>>1)&1)))&0xffff;
                int ramValue=size==4?Integer.rotateRight(DATA,shift):size==2?Integer.rotateRight(half,shift):(DATA>>>(8*(effective&3)))&255;
                g.ww(RAM,DATA);g.ww(RAM+4,0x8729a456);
                System.arraycopy(before,0,g.R,0,16);System.arraycopy(before,0,want,0,16);g.CPSR=psr;
                if(path==0)want[rn]=ptr;
                want[rd]=path==0?value:ramValue;want[15]=pc+4;
                if(Program.run(g,key)==0||!Arrays.equals(g.R,want)||g.CPSR!=psr)
                    throw new AssertionError(String.format("Thumb field at %08x path %d: expected %s got %s",pc,path,Arrays.toString(want),Arrays.toString(g.R)));
                if(g.rw(RAM)!=DATA||g.rw(RAM+4)!=0x8729a456)throw new AssertionError("load touched RAM");
                cases++;
            }
        }
        if(Program.NO_CARTRIDGE){
            int denied=Integer.parseInt(new String(Files.readAllBytes(Paths.get(a[1])),java.nio.charset.StandardCharsets.US_ASCII));
            reject(()->Program.run(g,denied));
            reject(()->g.rw(0x08000804));
        }
        System.out.println("PASS "+cases+" Thumb literal field states: rotated operands, alternate RAM entry, flags, and bounds ("+
            (Program.NO_CARTRIDGE?"without ROM":"with ROM")+")");
    }
    private static void reject(Runnable r){
        try{r.run();throw new AssertionError("read escaped its proved physical footprint");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho"))throw e;}
    }
}
