package com.gba2apk.game;
final class Game {
    int address,calls;
    int ldrh(int a){address=a;calls++;return 0xcafe;}
}
public final class TypedTilemapProbe {
    static void eq(int got,int expected){if(got!=expected)throw new AssertionError(got+" != "+expected);}
    public static void main(String[] args){
        Game g=new Game();
        int[][] data={{0x041b,0x8c99,0xf3ff,0x500e,0x8060,0x2345},{0x4043,0x17ff,0x2021,0xc809}};
        int[] start={0x08000810,0x08000924};
        for(int i=0;i<data.length;i++)for(int j=0;j<data[i].length;j++)eq(NativeBgLayerLayout.tile(g,start[i]+2*j),data[i][j]);
        eq(g.calls,0);
        for(int a:new int[]{0x08000811,0x0800081c,0x0800092c,0x08000264,0x08000a40}){
            int prev=g.calls;
            eq(NativeBgLayerLayout.tile(g,a),0xcafe);
            eq(g.address,a);eq(g.calls,prev+1);
        }
        System.out.println("PASS generated typed tile entries, untouched flips/bank bits and exact fallback addresses");
    }
}
