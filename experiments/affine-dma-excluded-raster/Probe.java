package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Arrays;
final class Probe {
    static void need(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    public static void main(String[] args)throws Exception{
        need(Program.NO_CARTRIDGE,"not detached");
        Game baseline=new Game(new byte[0]), candidate=new Game(new byte[0]);
        candidate.enableTestAffine(false);
        candidate.enableExperimentalTimedVideoDma();
        candidate.testAffineAdmission=true;
        for(int frame=1;frame<=4;frame++){
            baseline.stepFrame(700000);candidate.stepFrame(700000);
            int[] pixels=baseline.pixels();
            need(Arrays.equals(pixels,candidate.pixels()),"affine DMA opt-in altered F"+frame);
            if(frame!=2&&frame!=4)continue;
            byte[] rgb=new byte[240*160*3];int p=0;
            int[] colors={0x001e,0x03c0,0x7800,0x4210};
            for(int y=0;y<160;y++)for(int x=0;x<240;x++){
                int m=frame==4||y>=101?5:y>=41?3:1;
                int expected=colors[(x-x%m)%4];
                if(y>=64&&y<72&&x>=8&&x<16)expected=x<12?0x7bde:0x03de;
                int v=pixels[y*240+x];
                int rgb5=(v>>>19&31)|(v>>>11&31)<<5|(v>>>3&31)<<10;
                need(expected==rgb5,"raster geometry at "+frame+" "+x+","+y);
                rgb[p++]=(byte)(v>>>16);rgb[p++]=(byte)(v>>>8);rgb[p++]=(byte)v;
            }
            java.io.ByteArrayOutputStream ppm=new java.io.ByteArrayOutputStream();
            ppm.write("P6\n240 160\n255\n".getBytes("US-ASCII"));ppm.write(rgb);
            Files.write(Paths.get(args[0],"f"+frame+".ppm"),ppm.toByteArray());
        }
        need(candidate.testWrites==0&&candidate.testAffineWrites==0&&candidate.testAffineFinishes==0,
             "unexpected affine DMA admission");
        System.out.println("PASS excluded existing affine horizontal mosaic: F1–F4 baseline/opt-in identical");
    }
}
