package com.gba2apk.game;

// Isolated harness: compile Game and siblings with this file, without a
// generated Program.java. Run once normally and once with -Dprobe.attached=true.
public final class FragmentedThumbEntryProbe {
    static int tests;
    static void equal(int a,int b,String msg){
        if(a!=b)throw new AssertionError(msg+": "+a+" != "+b);
        tests++;
    }
    static void yes(boolean b,String msg){equal(b?1:0,1,msg);}

    static void frame(Game g){
        try{g.stepLogicFrame(2);}
        catch(IllegalStateException expected){
            yes(expected.getMessage().startsWith("límite de bloques por cuadro"),expected.getMessage());
            return;
        }
        throw new AssertionError("stub never advances to a completed frame");
    }

    static void run() {
        final boolean detached=Program.NO_CARTRIDGE;
        Game g=new Game(new byte[0]);
        g.initializeFragmentedThumbCodeAtEntry(Program.ENTRY,Program::create);
        equal(Program.created,0,"manual call does not evaluate supplier");
        g.blockObserver=k->{
            g.initializeFragmentedThumbCodeAtEntry(k,Program::create);
            equal(Program.created,detached&&Program.effects>0?1:0,"observer is outside the generated prologue");
        };
        frame(g);
        equal(Program.created,detached?1:0,"exact generated first entry");
        equal(Program.effects,2,"both translated effects still run");
        g.blockObserver=null;
        frame(g);
        equal(Program.created,detached?1:0,"re-entering the original PC never reinitializes");

        Program.reset();
        Game manual=new Game(new byte[0]);
        if(detached)manual.installExperimentalFragmentedThumbCode(Program.object());
        frame(manual);
        equal(Program.created,0,"manual harness takes precedence; attached is inert");

        Program.reset();
        Game elsewhere=new Game(new byte[0]);elsewhere.R[15]=Program.ENTRY+4;
        frame(elsewhere);
        equal(Program.created,0,"later return to ENTRY is not a first entry");
        equal(Program.effects,2,"ordinary path remains available");

        Program.reset();
        Game aborted=new Game(new byte[0]);Program.broken=detached;
        if(detached){
            try{aborted.stepLogicFrame(2);throw new AssertionError("missing supplier refusal");}
            catch(IllegalStateException expected){yes(expected.getMessage().equals("supplier"),"propagated supplier exception");}
            equal(Program.effects,0,"no translated effect follows failed initialization");
        }else frame(aborted);
        Program.broken=false;
        frame(aborted);
        equal(Program.created,detached?1:0,"supplier failure cannot leave a reusable window");
        yes(Program.effects>0,"subsequent ordinary dispatch still works");
    }

    public static void main(String[] args){
        run();
        System.out.println("Fragmented Thumb entry gate: "+tests+" checks; detached="+Program.NO_CARTRIDGE);
    }
}

// Exact ABI of the generated detached prologue; no Game test-only hooks.
final class Program {
    static final int ENTRY=0x080000c0, ROM_LENGTH=0x800, SAVE_KIND=0;
    static final String ROM_SHA256="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    static final boolean NO_CARTRIDGE=!Boolean.getBoolean("probe.attached");
    static final String HASH="0000000000000000000000000000000000000000000000000000000000000000";
    static int effects,created;
    static boolean broken,reentered;
    static Game active;
    static void reset(){effects=created=0;broken=reentered=false;active=null;}

    static FragmentedThumbCode object(){
        return new FragmentedThumbCode(HASH,0x02001340,4,0x02001340,new int[]{0x02001340,4},
                new FragmentedThumbCode.Signature(0x08000120,0x02002340,0x02001340,1,HASH),
                new FragmentedThumbCode.Signature(0x08000150,0x02002342,0x02001342,1,HASH));
    }
    static FragmentedThumbCode create(){
        if(reentered)throw new AssertionError("reentrant supplier");
        FragmentedThumbEntryProbe.equal(effects,0,"registration is before translated effects");
        created++;
        if(broken)throw new IllegalStateException("supplier");
        reentered=true;
        active.initializeFragmentedThumbCodeAtEntry(ENTRY,Program::create);
        return object();
    }
    static int run(Game g,int k){
        active=g;
        if(k==ENTRY){
            // Wrong key cannot consume the live first-dispatch window.
            g.initializeFragmentedThumbCodeAtEntry(k+4,()->{throw new AssertionError("wrong key admitted");});
            g.initializeFragmentedThumbCodeAtEntry(k,Program::create);
            g.initializeFragmentedThumbCodeAtEntry(k,()->{throw new AssertionError("duplicate registration");});
        }
        effects++;
        g.R[15]=ENTRY;
        return 1;
    }
    static int scopedStringWord(Game g,int address){return -1;}
    static int stringResourceByte(int address){return -1;}
}
