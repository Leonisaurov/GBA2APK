package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;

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
    // The platform chooses the committed stream. Exercise the cartridge
    // boundary on both files; do not supply a fake AtomicFile implementation.
    private static void interruptedWrite(Game running,Path committed)throws Exception{
        byte[] previous=Files.readAllBytes(committed);
        Path pending=committed.resolveSibling(committed.getFileName()+".new");
        byte[] next=previous.clone();
        next[A]^=0x3f;
        next[next.length-1]^=1;
        try{
            Files.write(pending,Arrays.copyOf(next,next.length-1),StandardOpenOption.CREATE_NEW);
            Game blank=new Game(new byte[0]);
            byte[] pristine=blank.save();
            for(Game candidate:new Game[]{running,blank}){
                byte[] saved=candidate.save();
                try{
                    candidate.loadSave(Files.readAllBytes(pending));
                    throw new AssertionError("interrupted battery payload accepted");
                }catch(IllegalArgumentException rejected){
                    if(!Arrays.equals(candidate.save(),saved))
                        throw new AssertionError("truncated battery payload partially applied");
                }
            }
            if(Arrays.equals(pristine,previous))throw new AssertionError("need nonblank prior file");
            blank.loadSave(Files.readAllBytes(committed));
            if(!Arrays.equals(blank.save(),previous)||!Arrays.equals(running.save(),previous))
                throw new AssertionError("prior committed battery payload changed");
        } finally {
            Files.deleteIfExists(pending);
        }
    }
    private static void flashPending(Path battery,boolean capture)throws Exception{
        final int first=0x3334,other=0x3335;
        Path state=battery.resolveSibling("pending-flash.state");
        InstantSlots slots=new InstantSlots(battery.getParent(),Program.ROM_SHA256,1);
        if(capture){
            Game source=new Game(new byte[0]);
            // Seed neighboring data, then arm one program-data bus write.
            program(source,other,0x7f);flash(source,0xa0);
            expect(read(source,first),255);expect(read(source,other),0x7f);
            Headless.checkpoint(source,state,true);
            slots.save(1,Files.readAllBytes(state));
            Files.delete(state);
            // Independent uninterrupted witness for the same externally visible operation.
            write(source,first,0xf3);write(source,first,0x0f);
            expect(read(source,first),0xf3);expect(read(source,other),0x7f);
            Files.write(battery.resolveSibling("pending-flash.expected"),source.save());
            return;
        }
        Files.write(state,slots.load(1).payload(),StandardOpenOption.CREATE_NEW);
        Path expected=battery.resolveSibling("pending-flash.expected");
        Game resumed=new Game(new byte[0]);
        Headless.checkpoint(resumed,state,false);
        expect(read(resumed,first),255);
        expect(read(resumed,other),0x7f);
        Game rawOnly=new Game(new byte[0]);
        rawOnly.loadSave(resumed.save());
        write(rawOnly,first,0xf3);
        expect(read(rawOnly,first),255); // raw battery never includes the command latch
        // Neutral poll leaves the operation armed but does not program any data.
        resumed.stepLogicFrame(350000);
        expect(read(resumed,first),255);
        for(int attempt=0;attempt<2;attempt++){
            write(resumed,first,0xf3);
            expect(read(resumed,first),0xf3);
            write(resumed,first,0x0f);
            expect(read(resumed,first),0xf3); // would become 0x03 if latch replayed
            if(!Arrays.equals(resumed.save(),Files.readAllBytes(expected)))
                throw new AssertionError("checkpoint replay changed Flash outside the pending write");
            if(attempt==0){
                program(resumed,other,0x31);expect(read(resumed,other),0x31);
                Headless.checkpoint(resumed,state,false);
                expect(read(resumed,first),255);expect(read(resumed,other),0x7f);
            }
        }
        System.out.println("PASS Flash pending program-data write commits exactly once in cold restore and warm replay");
    }
    private static void finishSectorErase(Game g){
        int target=0x3abc,neighbor=0x4abc;
        expect(read(g,target),0x3c);expect(read(g,neighbor),0x75);
        write(g,0x2aaa,0x55);write(g,target,0x30);
        expect(read(g,target),255);expect(read(g,neighbor),0x75);
        bank(g,0);expect(read(g,target),0x2b);
        bank(g,1);program(g,target,0x5a);
        write(g,target,0x30);
        expect(read(g,target),0x5a); // erased state must not fire again
    }
    private static void flashBankedErase(Path battery,boolean capture)throws Exception{
        Path state=battery.resolveSibling("flash-sector.state"),expected=state.resolveSibling("flash-sector.expected");
        InstantSlots slots=new InstantSlots(battery.getParent(),Program.ROM_SHA256,1);
        Game g=new Game(new byte[0]);
        if(capture){
            program(g,0x3abc,0x2b);
            bank(g,1);program(g,0x3abc,0x3c);program(g,0x4abc,0x75);
            flash(g,0x80);
            write(g,0x5555,0xaa); // first half of the second unlock, still no erase
            Headless.checkpoint(g,state,true);slots.save(2,Files.readAllBytes(state));Files.delete(state);
            finishSectorErase(g);Files.write(expected,g.save());
        }else{
            Files.write(state,slots.load(2).payload(),StandardOpenOption.CREATE_NEW);
            byte[] continuous=Files.readAllBytes(expected);
            for(int n=0;n<2;n++){
                Headless.checkpoint(g,state,false);
                g.stepLogicFrame(350000); // neutral time cannot write without final command
                finishSectorErase(g);
                if(!Arrays.equals(g.save(),continuous))throw new AssertionError("restored banked sector erase diverged");
                bank(g,0);program(g,0x5abc,0);
            }
            System.out.println("PASS Flash128 bank and partial erase command in fresh JVM and repeated restore");
        }
    }
    public static void main(String[] argv)throws Exception{
        if(Program.SAVE_KIND>=1&&Program.SAVE_KIND<=3){
            Game rejected=new Game(new byte[0]);byte[] before=rejected.save();
            try{rejected.importSram32(new byte[32768]);throw new AssertionError("imported SRAM into another medium");}
            catch(IllegalArgumentException expected){
                if(!Arrays.equals(before,rejected.save()))throw new AssertionError("other medium mutated");
            }
        }
        int mode=Integer.parseInt(argv[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("save-media requires no-ROM runtime");
        expect(Program.SAVE_KIND,mode);
        Game g=new Game(new byte[0]);
        if(mode==1)flashPending(Paths.get(argv[2]),argv[1].equals("write"));
        if(mode==2)flashBankedErase(Paths.get(argv[2]),argv[1].equals("write"));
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
            interruptedWrite(g,Paths.get(argv[2]));
            expect(read(g,A),mode==0?0x5a:0x5c);expect(read(g,B),mode==0?0:255);
            if(mode==2){bank(g,1);expect(read(g,A),0xa5);}
            if(mode!=0){dispose(g);expect(read(g,A),255);bank(g,0);expect(read(g,A),255);}
            try{g.loadSave(new byte[16]);throw new AssertionError("invalid save size accepted");}
            catch(IllegalArgumentException expected){expect(read(g,A),mode==0?0x5a:255);}
            System.out.println("PASS detached "+(mode==0?"SRAM":mode==1?"Flash64":"Flash128")+" protocols, reload, and interrupted payload rejection in a separate JVM");
        }
    }
}
