package com.gba2apk.game;
import java.nio.file.*;

public final class IwramRegression {
    public static void main(String[] args)throws Exception {
        Game game=new Game(Files.readAllBytes(Paths.get(args[0])));
        for(int dst:new int[]{0x03003580,0x030035c0}) {
            for(int off=0;off<12;off+=4)game.ww(dst+off,game.rw(0x08000248+off));
            game.R[15]=dst;
            game.R[14]=0x08000200;
            game.stepFrame(400000);
            if(game.reg(0)!=7||game.reg(1)!=dst+8||game.pc()!=0x08000200)
                throw new AssertionError("IWRAM relocation failed at "+Integer.toHexString(dst));
        }
        System.out.println("PASS both IWRAM ARM copies enter and return to ROM");
    }
}
