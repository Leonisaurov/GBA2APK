package com.gba2apk.game;
public class Probe {
    public static void main(String[] args) throws java.io.IOException {
        if(!Program.NO_CARTRIDGE||!Program.ROM_SHA256.equals("a8b7179c6ec9d43d985f845ad8b2b542563712139b313649eb66d1b7d9914730"))throw new AssertionError("wrong detached game");
        Game g=new Game(new byte[0]);boolean noop=args[0].equals("noop");
        for(int i=0;i<249;i++){
            g.keys(i==31?8:i==80||i==197||i==223?32:i==110||i==145||noop&&i==171?64:0);
            g.stepFrame(700000);
            if(i!=144&&i!=170&&i!=196&&i!=222&&i!=248)continue;
            System.out.printf("%d %08x %d",i+1,g.rw(0x03000030),g.rw(0x0300003c));
            for(int j=0;j<16;j++)System.out.printf(" %d",g.rw(0x03000040+4*j));
            System.out.println();
            if(i>=196){
                byte[] rgb5=new byte[240*160*3];int p=0;
                for(int rgb:g.pixels()){
                    rgb5[p++]=(byte)(rgb>>>19&31);
                    rgb5[p++]=(byte)(rgb>>>11&31);
                    rgb5[p++]=(byte)(rgb>>>3&31);
                }
                java.nio.file.Files.write(java.nio.file.Paths.get(args[1],args[0]+".j."+ (i+1)),rgb5);
            }
        }
    }
}
