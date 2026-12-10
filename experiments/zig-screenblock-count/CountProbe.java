package com.gba2apk.game;
public final class CountProbe {
    static final int SP=0x03007f00;
    static void yes(boolean x,String s){if(!x)throw new AssertionError(s);}
    static String stop(Game g){
        try{g.stepLogicFrame(3000);throw new AssertionError("no denied read");}
        catch(IllegalStateException e){return e.getMessage().split("historial=")[0];}
    }
    public static void main(String... argv){
        int[] counts={1,2,2,4};
        for(int i=0;i<4;i++){
            Game g=new Game(new byte[0]);g.ww(SP+88,i);g.ww(SP+92,0x77);
            String denied=stop(g);
            yes(denied.startsWith("lectura de cartucho no traducida: 0x8000524"),denied);
            yes(g.rw(SP+92)==33-counts[i],"wrong bound for geometry "+i);
        }
        for(int i:new int[]{4,-1}){
            Game g=new Game(new byte[0]);g.ww(SP+88,i);g.ww(SP+92,0x77);
            String denied=stop(g);
            yes(denied.startsWith("lectura de cartucho no traducida: 0x80005")&&!denied.contains("0x8000524"),denied);
            yes(g.rw(SP+92)==0x77,"invalid enum was masked and applied");
        }
        System.out.println("PASS all four real AOT size counts, allocation bound, exact neighbor and out-of-range denied");
    }
}
