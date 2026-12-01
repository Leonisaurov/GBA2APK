package com.gba2apk.game;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.FileInputStream;

public final class BiosAnglesProbe {
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached code");
        boolean thumb="thumb".equals(args[1]);
        final int base=0x08000220,cpsr=0xb000001f|(thumb?32:0);
        Game g=new Game(new byte[0]);
        try(DataInputStream in=new DataInputStream(new BufferedInputStream(new FileInputStream(args[0])))){
            int total=in.readInt();
            for(int i=0;i<total;i++){
                int mode=in.readInt(),x=in.readInt(),y=in.readInt();
                int r0=in.readInt(),r1=in.readInt(),r3=in.readInt();
                g.psr(cpsr);g.R[15]=base;
                g.R[0]=x;g.R[1]=y;g.R[2]=0x25364758;
                g.R[3]=0x65432100;g.R[4]=mode;g.R[5]=0x67893641;
                for(int j=0;j<4;j++){
                    int pc=g.R[15];
                    if(Program.run(g,pc|(thumb?1:0))==0)
                        throw new AssertionError("uncompiled step at "+Integer.toHexString(pc));
                    if(g.R[15]==pc)break;
                }
                if(g.R[0]!=r0||g.R[1]!=r1||g.R[3]!=r3||g.R[2]!=0x25364758||g.R[5]!=0x67893641)
                    throw new AssertionError(args[1]+" angle("+x+","+y+"), SWI "+(9+mode)+
                        ": got "+g.R[0]+","+g.R[1]+","+g.R[3]+"; expected "+r0+","+r1+","+r3);
                if((g.CPSR&63)!=(cpsr&63))throw new AssertionError("exception did not preserve caller ISA/mode");
            }
            System.out.println("PASS "+total+" detached "+args[1]+" integer BIOS angle vectors and register effects");
        }
    }
}
