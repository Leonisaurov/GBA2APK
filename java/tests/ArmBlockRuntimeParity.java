package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

/** Same instructions at ordinary ROM addresses and in both generated RAM paths. */
public final class ArmBlockRuntimeParity {
    private static final int DATA=0x02007ca0;
    private static final int FIRST=0x99e318de,SECOND=0x688261cb,R0=0x4fcbac61;
    private static void eq(int want,int got,String where){
        if(want!=got)throw new AssertionError(String.format("%s: expected %08x, got %08x",where,want,got));
    }
    private static void check(Game g,int key,int kind,boolean z){
        int status=0x0800001f|(z?0x40000000:0);
        g.CPSR=status;g.R[0]=R0;g.R[3]=DATA;
        g.ww(DATA-4,0x1aaa);g.ww(DATA,FIRST);g.ww(DATA+4,SECOND);g.ww(DATA+8,0x2111);
        int r0=R0,r3=DATA,low=FIRST,high=SECOND;
        if(kind<3||kind>4||z)switch(kind){
            case 0:case 3:r3=DATA+8;low=R0;high=DATA+8;break;
            case 5:low=R0;high=DATA;break;
            case 1:case 4:r0=FIRST;r3=SECOND;break;
            case 2:r3=DATA+64;low=key+12;break;
            default:throw new AssertionError();
        }
        if(Program.run(g,key)==0)throw new AssertionError("missing generated key "+Integer.toHexString(key));
        final String context=String.format("instruction %d at %08x z=%s",kind,key,z);
        eq(r0,g.R[0],context+" r0");
        eq(r3,g.R[3],context+" base");
        eq(status,g.CPSR,context+" CPSR");
        eq(low,g.rw(DATA),context+" word 0");
        eq(high,g.rw(DATA+4),context+" word 1");
        eq(0x1aaa,g.rw(DATA-4),context+" before");
        eq(0x2111,g.rw(DATA+8),context+" after");
    }
    public static void main(String[] a)throws Exception{
        boolean typed=a[0].equals("bank");
        if(typed!=Program.NO_CARTRIDGE)throw new AssertionError("wrong runtime path");
        Game g=new Game(typed?new byte[0]:Files.readAllBytes(Paths.get(a[1])));
        if(typed){
            // The typed image has to be installed by the translated CRT first.
            g.stepFrame(700000);
            g.requireStartupCode(0x02003400,24);
        }
        for(int kind=0;kind<6;kind++)for(boolean z:new boolean[]{false,true}){
            check(g,0x08000980+kind*8,kind,z);
            check(g,typed?0x02003400+kind*4:0x03003800+kind*8,kind,z);
        }
        System.out.println("PASS 24 ARM block-transfer states and register/memory guards: ROM versus "+a[0]);
    }
}
