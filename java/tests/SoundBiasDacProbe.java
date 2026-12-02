package com.gba2apk.game;
import java.io.*;
import java.nio.file.*;
public final class SoundBiasDacProbe {
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires detached runtime");
        Game g=new Game(new byte[0]);short[] buf=new short[2048];
        int mode=Integer.parseInt(args[1]),total=0;
        try(OutputStream out=new BufferedOutputStream(Files.newOutputStream(Paths.get(args[0])))){
            for(int i=0;i<18;i++){
                g.stepFrame(700000);
                if(g.rh(0x06000000)!=8)throw new AssertionError("guest PC was not cartridge-mapped");
                if(g.rh(0x04000088)!=(0x200|(mode<<14)))throw new AssertionError("SOUNDBIAS readback");
                if(g.audioRate()!=32768)throw new AssertionError("JVM frontend contract expected 32768Hz");
                int n=g.drainAudio(buf);total+=n;
                for(int j=0;j<n;j++){out.write(buf[j]);out.write(buf[j]>>>8);}
            }
        }
        System.out.printf("mode=%d bias=%04x frontend=%d frames=%d samples=%d%n",mode,g.rh(0x04000088),g.audioRate(),g.frames(),total);
    }
}
