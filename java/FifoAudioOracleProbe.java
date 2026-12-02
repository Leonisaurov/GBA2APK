package com.gba2apk.game;
import java.io.*;
import java.nio.file.*;
public final class FifoAudioOracleProbe {
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires detached runtime");
        Game g=new Game(new byte[0]);short[] buf=new short[1024];
        try(OutputStream out=new BufferedOutputStream(Files.newOutputStream(Paths.get(args[0])))){
            for(int i=0;i<18;i++){
                g.stepFrame(700000);
                if(g.audioRate()!=Integer.parseInt(args[1]))throw new AssertionError("unexpected audio rate "+g.audioRate());
                int n=g.drainAudio(buf);
                for(int j=0;j<n;j++){out.write(buf[j]);out.write(buf[j]>>>8);}
            }
        }
    }
}
