package com.gba2apk.game;
import java.lang.reflect.Method;
import java.util.Arrays;
import java.nio.file.Paths;
import java.nio.file.Path;
import java.nio.file.Files;
import java.io.IOException;
import java.security.MessageDigest;
public final class SnapshotProbe {
    public static void main(String[] args)throws Exception{
        Game g=new Game(new byte[0]), h=new Game(new byte[0]);
        g.wh(0x04000084,0x80);g.wh(0x04000082,0x0304);
        g.ww(0x040000a0,0x44332211);g.ww(0x040000a0,0x554499aa);
        Method f=Game.class.getDeclaredMethod("overflow",int.class);
        f.setAccessible(true); f.invoke(g,0);
        Path checkpoint=Paths.get(args[0]), legacy=checkpoint.resolveSibling("legacy.checkpoint");
        Headless.checkpoint(g,checkpoint,true);
        Headless.checkpoint(h,checkpoint,false);
        byte[] old=Files.readAllBytes(checkpoint);
        int headerLen=(old[0]&255)*256+(old[1]&255);
        if(old[headerLen+1]!='3')throw new AssertionError("wrong version");
        old[headerLen+1]='2';
        int size=old.length-32;
        byte[] sha=MessageDigest.getInstance("SHA-256").digest(Arrays.copyOf(old,size));
        System.arraycopy(sha,0,old,size,sha.length);
        Files.write(legacy,old);
        try {
            Headless.checkpoint(h,legacy,false);
            throw new AssertionError("legacy checkpoint accepted");
        } catch(IOException expected) {
            if(!expected.getMessage().equals("Punto de control incompatible"))throw expected;
        }
        for(int i=0;i<8;i++){f.invoke(g,0);f.invoke(h,0);}
        short[] a=new short[64],b=new short[64];
        int n=g.drainAudio(a);
        if(n!=h.drainAudio(b)||n!=9||!Arrays.equals(a,b)||
                !Arrays.equals(Arrays.copyOf(a,9),new short[]{2176,4352,6528,8704,-11008,-13184,8704,10880,0}))
            throw new AssertionError("lost live shifter or signed playback: "+n+" "+Arrays.toString(a));
        System.out.println("PASS partial-word checkpoint restores every signed PCM sample");
    }
}
