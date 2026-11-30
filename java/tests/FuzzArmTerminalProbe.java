package com.gba2apk.game;
import java.io.BufferedOutputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class FuzzArmTerminalProbe {
    // Symbols for the two SHA-pinned, public test binaries. These constants
    // are test expectations only, never inputs to the converter.
    private static final int DRAW_COUNT=0x08000494,IDLE=0x080000f0,ERROR=0x02000000;
    public static void main(String[] args)throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("se requiere un programa sin ROM");
        Game g=new Game(new byte[0]);
        int[] visits={0};
        g.blockObserver=k->{if(k==DRAW_COUNT)visits[0]++;};
        while(g.frames()<200&&g.pc()!=IDLE)g.stepFrame(700000);
        if(g.pc()!=IDLE||visits[0]!=10000)
            throw new AssertionError(String.format("fin=%08x conteo=%d",g.pc(),visits[0]));
        for(int at=ERROR;at<ERROR+64;at+=4)
            if(g.rw(at)!=0)throw new AssertionError("informe de fallo en "+Integer.toHexString(at));
        int[] pixels=g.pixels();
        try(OutputStream out=new BufferedOutputStream(Files.newOutputStream(Paths.get(args[0])))){
            out.write("P6\n240 160\n255\n".getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            for(int p:pixels){
                out.write(p>>>16);out.write(p>>>8);out.write(p);
            }
        }
        System.out.println("PASS 10 000 pruebas, registro de error vacío, bucle final; cuadro Java "+g.frames());
    }
}
