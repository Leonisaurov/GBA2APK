package com.gba2apk.game;

final class ThumbPhaseChainProbe {
    private static void eq(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}
    public static void main(String[] args){
        Game game=new Game();
        int base=Integer.parseInt(args[0]);
        for(int row=0;row<3;row++)
            eq(NativeThumbCallbacks.effect(game,base+4*row,base),Integer.parseInt(args[row+1]));
        eq(game.reads,0);
        int[][] fallback={{base-4,base},{base+12,base},{base+1,base},{base+6,base},
            {base,base+4},{base,base+12},{base,0},{Integer.MIN_VALUE,base},
            {Integer.MAX_VALUE,base},{base+8,base+12}};
        for(int i=0;i<fallback.length;i++){
            int p=fallback[i][0],bank=fallback[i][1];
            eq(NativeThumbCallbacks.effect(game,p,bank),p^0x78563412);
            eq(game.lastRead,p);
            eq(game.reads,i+1);
        }
        System.out.println("NativeThumbCallbacks: 3 bounded reads, 10 original-read fallbacks");
    }
}
