package com.gba2apk.game;
public final class DimsCold {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        Witness.Stats t=Witness.install(g,false);
        final java.util.function.IntConsumer old=g.blockObserver;
        int[] inferred={0};
        g.blockObserver=k->{old.accept(k);if(k==0x08001257){
            Witness.expect(g.rw(g.R[13]+88)==3&&g.R[2]==0x08001b28,
                "expected real 64x64 size inference and distinct TileSet owner load");
            inferred[0]++;
        }};
        String stop=Witness.run(g);
        Witness.expect(t.queued&&t.exit==1&&t.bg==1&&t.headers==256&&inferred[0]==1,"earlier gates not retired: "+stop);
        Witness.expect(Witness.digest(g).equals(args[0]),"earlier palette changed");
        Witness.expect(stop.startsWith("lectura de cartucho no traducida: 0x8001b28 PC=8001256"),
            "unrelated neighboring TileSet owner boundary moved: "+stop);
        int sp=g.R[13];
        Witness.expect(g.rw(sp+24)==Integer.decode(args[1])&&g.rw(sp+28)==3&&g.rw(sp+84)==3,
            "named fields changed");
        System.out.println("PASS public cold: actual 64x64 inference; separate TileSet pointer denied; "+stop);
    }
}
