package com.gba2apk.game;
import java.nio.file.*;
import java.util.Arrays;

/** Gameplay regression, not just a successful conversion or a title screen. */
public final class SnekGameplay {
    private static final int RAM=0x02000000,BODY=RAM+0x20;
    private static void require(boolean ok,String msg){if(!ok)throw new AssertionError(msg);}
    private static void button(TouchKeys keys,int x,int y){
        keys.clear();keys.touch(1,x,y,1000,500,true);
    }
    private static void step(Game game,TouchKeys keys){
        game.keys(keys.mask());game.stepFrame(700000);
    }
    public static void main(String[] args)throws Exception{
        byte[] rom=Files.readAllBytes(Paths.get(args[0]));Game g=new Game(rom);TouchKeys keys=new TouchKeys();
        for(int i=0;i<120;i++)step(g,keys);
        button(keys,565,457); // START, same coordinates as the Android view.
        for(int i=0;i<10;i++)step(g,keys);
        keys.clear();
        for(int i=0;i<420&&g.rh(RAM)!=4;i++)step(g,keys);
        require(g.rh(RAM)==4,"START no inició una partida de cuatro segmentos");
        int[] before=g.pixels();
        button(keys,125,245); // Up
        boolean turned=false,visible=false;
        for(int i=0;i<150;i++){
            int size=g.rh(RAM);
            require(size>=4&&size<=540,"Tamaño inválido después de START");
            int oldHead=g.rh(BODY+2*(size-1));
            step(g,keys);
            int nextSize=g.rh(RAM);
            require(nextSize>=4&&nextSize<=540,"El juego terminó antes del primer movimiento");
            int head=g.rh(BODY+2*(nextSize-1));
            if(g.rb(RAM+2)==1&&(head&255)==(oldHead&255)&&(head>>>8)==(oldHead>>>8)-1)
                turned=true;
            if(turned&&!Arrays.equals(before,g.pixels())){visible=true;break;}
        }
        require(turned,"Arriba no causó un movimiento de Y−1");
        require(visible,"La imagen no cambió durante el movimiento");
        System.out.println("PASS START → serpiente de 4 segmentos → ARRIBA → cabeza Y−1 y cuadro distinto");
    }
}
