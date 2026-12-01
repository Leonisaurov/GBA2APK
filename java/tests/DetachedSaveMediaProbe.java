package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class DetachedSaveMediaProbe {
    private static final int SAVE=0x0e000000, A=0x1234, B=0x2234;
    private static void expect(int got,int want){
        if(got!=want)throw new AssertionError("save: "+Integer.toHexString(got)+" != "+Integer.toHexString(want));
    }
    private static void write(Game g,int off,int v){g.wb(SAVE+off,v);}
    private static int read(Game g,int off){return g.rb(SAVE+off);}
    private static void flash(Game g,int v){write(g,0x5555,0xaa);write(g,0x2aaa,0x55);write(g,0x5555,v);}
    private static void program(Game g,int address,int value){flash(g,0xa0);write(g,address,value);}
    private static void bank(Game g,int bank){flash(g,0xb0);write(g,0,bank);}
    private static void dispose(Game g){flash(g,0x80);flash(g,0x10);}
    public static void main(String[] argv)throws Exception{
        int mode=Integer.parseInt(argv[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("save-media requires no-ROM runtime");
        expect(Program.SAVE_KIND,mode);
        Game g=new Game(new byte[0]);
        if(argv[1].equals("write")){
            expect(read(g,A),255);
            if(mode==0){write(g,A,0x3c);write(g,A,0x5a);write(g,B,0);}
            else{
                write(g,A,0);expect(read(g,A),255);
                flash(g,0x90);expect(read(g,0),0xc2);expect(read(g,1),mode==2?0x09:0x1c);
                write(g,0,0xf0);expect(read(g,0),255);
                program(g,A,0xfc);program(g,A,0x5f);expect(read(g,A),0x5c);
                program(g,B,0);flash(g,0x80);
                write(g,0x5555,0xaa);write(g,0x2aaa,0x55);write(g,B,0x30);expect(read(g,B),255);
                expect(read(g,A),0x5c);
                bank(g,1);
                if(mode==2){expect(read(g,A),255);program(g,A,0xa5);expect(read(g,A),0xa5);}
                else expect(read(g,A),0x5c);
                bank(g,0);expect(read(g,A),0x5c);
            }
            byte[] saved=g.save();
            expect(saved.length,mode==2?131072:65536);
            Files.write(Paths.get(argv[2]),saved);
        }else{
            g.loadSave(Files.readAllBytes(Paths.get(argv[2])));
            expect(read(g,A),mode==0?0x5a:0x5c);expect(read(g,B),mode==0?0:255);
            if(mode==2){bank(g,1);expect(read(g,A),0xa5);}
            if(mode!=0){dispose(g);expect(read(g,A),255);bank(g,0);expect(read(g,A),255);}
            try{g.loadSave(new byte[16]);throw new AssertionError("invalid save size accepted");}
            catch(IllegalArgumentException expected){expect(read(g,A),mode==0?0x5a:255);}
            System.out.println("PASS detached "+(mode==0?"SRAM":mode==1?"Flash64":"Flash128")+" protocols and reload in a separate JVM");
        }
    }
}
