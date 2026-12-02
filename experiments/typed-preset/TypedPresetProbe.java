package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class TypedPresetProbe {
    static final int[] GUEST_OPAQUE = {0,-1,15,-9,0x1100013,42,0x07654321};
    static final int SENTINEL = 0x55aa4994;
    static void equal(int got,int expected,String label) {
        if(got!=expected) throw new AssertionError(label+": got "+got+" vs "+expected);
    }
    static void observe(TypedPreset.Live live,int a,int b,int[] tail) {
        equal(live.fullMaskCountSquaredWeight(),a,"row weight");
        equal(live.columnMetricWeight(),b,"column weight");
        for(int i=0;i<7;i++) equal(live.opaque(i),tail[i],"opaque "+i);
        equal(live.evaluate(3,5),a*3+b*5,"typed weighted evaluation");
    }
    static void run(Game game,int addr) {
        if ((game.CPSR & 32) == 0) throw new AssertionError("not in Thumb mode");
        game.R[15]=addr;
        game.stepLogicFrame(350000);
    }
    static void reject(TypedPreset.Words words,int base) {
        try { new TypedPreset.Live(words,base); }
        catch(IllegalArgumentException expected) { return; }
        throw new AssertionError("invalid EWRAM range accepted");
    }
    public static void main(String[] args) throws Exception {
        final Game game = new Game(Files.readAllBytes(Paths.get(args[0])));
        final int base = Integer.decode(args[1]), thumb = Integer.decode(args[2]);
        final int other = 0x02002000;
        TypedPreset.Words memory = new TypedPreset.Words() {
            public int read(int address) { return game.rw(address); }
            public void write(int address,int value) { game.ww(address,value); }
        };
        TypedPreset.Live live = new TypedPreset.Live(memory,base);
        TypedPreset.Live second = new TypedPreset.Live(memory,other);
        reject(memory,base+1);
        reject(memory,0x02040000-TypedPreset.END+4);
        reject(memory,0x08000300);
        game.ww(base+TypedPreset.FIRST-4,SENTINEL);
        game.ww(base+TypedPreset.END,SENTINEL);
        game.stepLogicFrame(350000); // guest LDM/STM → an already-created typed view
        observe(live,7,-12,GUEST_OPAQUE);
        equal(game.rw(base),live.evaluate(3,5),"guest score after guest initialization");

        int[] supplied = {101,102,103,104,105,106,107};
        int[] expectedTail = supplied.clone();
        TypedPreset different = new TypedPreset(Integer.MAX_VALUE,Integer.MIN_VALUE,supplied);
        supplied[0]=999; // must not mutate the preset definition
        different.initialize(live);
        new TypedPreset(-11,19,GUEST_OPAQUE).initialize(second);
        run(game,thumb+24); // typed initialization → original guest consumer
        observe(live,Integer.MAX_VALUE,Integer.MIN_VALUE,expectedTail);
        equal(game.rw(base),live.evaluate(3,5),"guest score after typed initialization");

        game.R[0]=base;
        run(game,thumb); // CPU rewrites tail; the *existing* typed reader cannot cache
        observe(live,7,-12,GUEST_OPAQUE);
        observe(second,-11,19,GUEST_OPAQUE);
        equal(game.rw(base),live.evaluate(3,5),"guest score after CPU overwrite");
        game.ww(base+TypedPreset.FIRST+4,-33); // separate write, no initialization
        equal(live.columnMetricWeight(),-33,"read live column after independent memory write");
        equal(live.evaluate(3,5),7*3-33*5,"read live weighted result after independent memory write");
        equal(game.rw(base+TypedPreset.FIRST-4),SENTINEL,"leading boundary");
        equal(game.rw(base+TypedPreset.END),SENTINEL,"trailing boundary");
        System.out.println("PASS: "+args[1]+" typed/guest round-trip observes live RAM and seven opaque words");
    }
}
