package com.gba2apk.game;

final class Program { static final int ROM_LENGTH=0x900; static final boolean NO_CARTRIDGE=true; }
final class Game {
    final int[] R=new int[16];
    int body=0x08000230,p=body+285,row=p,mask=0xff,bank=0x08000160;
    int rw(int a){
        if(a==0x03001000)return bank;if(a==0x03001008)return 3;
        if(a==R[0]+20)return body;if(a==R[0]+32)return p;if(a==R[0]+36)return row;
        throw new AssertionError(a);
    }
    int rb(int a){if(a!=R[3]+1)throw new AssertionError(a);return mask;}
}

public final class TypedReadProbe {
    static void eq(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}
    public static void main(String[] args){
        Game g=new Game();g.R[0]=0x02000200;g.R[6]=g.R[3]=0x02000400;g.R[5]=1;g.R[10]=255;
        eq(NativeMaxmodEvents.read(g,2,g.p+2),61);
        eq(NativeMaxmodEvents.read(g,2,g.p+3),-1);
        g.row=g.p+8;eq(NativeMaxmodEvents.read(g,2,g.p+9),254);
        g.mask=254;eq(NativeMaxmodEvents.read(g,2,g.p+9),-1);g.mask=255;
        g.body=0x08000460;g.p=g.row=g.body+285;
        eq(NativeMaxmodEvents.read(g,2,g.p+2),62);
        g.bank++;eq(NativeMaxmodEvents.read(g,2,g.p+2),-1);
        System.out.println("PASS emitted typed reads, cached mask gate, wrong cursor, and foreign bank");
    }
}
