package com.gba2apk.game;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

/** Author-published fixed holdout; never a general compiler admission rule. */
public final class SnekDetachedReplay {
    private static final int RAM=0x02000000;
    private static final class Run {
        final Game game=new Game(new byte[0]);
        int entered,firstMove,wallY,reset,maxHorizontal,noCollisionAt;
        int x,y;
    }
    private static void need(boolean condition,String label){
        if(!condition)throw new AssertionError(label);
    }
    private static void image(Game g,Path file)throws Exception{
        try(OutputStream out=Files.newOutputStream(file)){
            out.write("P6\n240 160\n255\n".getBytes(StandardCharsets.US_ASCII));
            for(int color:g.pixels()){out.write(color>>>16);out.write(color>>>8);out.write(color);}
        }
    }
    private static Run run(Path folder,boolean up)throws Exception{
        Run result=new Run();
        for(int i=0;i<430;i++){
            final int frame=i+1;
            result.game.keys(i>=120&&i<130?8:up&&i>=201&&i<250?0x40:0);
            try{result.game.stepFrame(700000);}
            catch(IllegalStateException fail){throw new IllegalStateException("guest F"+frame+" "+(up?"Up":"Start"),fail);}
            if(!up&&(frame==120||frame==198))image(result.game,folder.resolve("snek-"+frame+".ppm"));
            int len=result.game.rh(RAM);
            if(result.entered==0&&len==4){
                result.entered=frame;
                int head=result.game.rh(RAM+0x26);
                result.x=head&255;result.y=head>>>8;
                need(result.x==22&&result.y==11,"wrong initial head");
            }
            if(result.entered==0||result.reset!=0)continue;
            if(len==0){result.reset=frame;continue;}
            need(len==4,"unexpected body length before wall");
            int head=result.game.rh(RAM+0x26),x=head&255,y=head>>>8;
            if(x!=result.x||y!=result.y){
                if(result.firstMove==0)result.firstMove=frame;
                if(up)need(x==22&&y==result.y-1,"Up must move one row without changing columns");
                else need(y==11&&x==result.x-1,"control must move one column without changing rows");
                result.x=x;result.y=y;
            }
            if(up&&y==2&&result.wallY==0)result.wallY=frame;
            if(!up&&x==0&&result.maxHorizontal==0)result.maxHorizontal=frame;
            if(!up)result.noCollisionAt=frame;
        }
        need(result.entered>120&&result.firstMove>result.entered,"Start and first movement required");
        return result;
    }
    public static void main(String[] args)throws Exception{
        need(Program.NO_CARTRIDGE,"fixture must not use a runtime ROM");
        Path out=Paths.get(args[0]);
        Run neutral=run(out,false),up=run(out,true);
        need(up.wallY>up.firstMove&&up.reset>up.wallY,"Up wall path must return to title state");
        need(neutral.maxHorizontal>=up.reset&&neutral.noCollisionAt>=up.reset,
            "time-matched horizontal control must still be playing");
        System.out.printf("PASS detached Start, four segments, Up, wall and reset: initial F%d, direction F%d, wall F%d, reset F%d [%d horizontal control]%n",
            up.entered,up.firstMove,up.wallY,up.reset,neutral.maxHorizontal);
    }
}
