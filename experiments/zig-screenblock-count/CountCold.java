package com.gba2apk.game;
public final class CountCold {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        Witness.Stats t=Witness.install(g,false);
        final java.util.function.IntConsumer old=g.blockObserver;
        int[] seen={0};
        g.blockObserver=k->{old.accept(k);if(k==0x08001273){
            Witness.expect(g.rw(g.R[13]+88)==3&&g.rw(g.R[13]+80)==0x08009d74,
                "expected real 64x64 size and canonical opaque TileSet identity");
            seen[0]++;
        }};
        String stop=Witness.run(g);
        Witness.expect(t.queued&&t.exit==1&&t.bg==1&&t.headers==256&&seen[0]==1,"earlier gates not retired: "+stop);
        Witness.expect(Witness.digest(g).equals(args[0]),"earlier palette changed");
        Witness.expect(g.rw(g.R[13]+92)==29,"32-slot allocation start bound expected 33-4");
        Witness.expect(stop.startsWith("lectura de cartucho no traducida: 0x8001b28 PC=800157e"),"next separate TileSet reload moved: "+stop);
        System.out.println("PASS public cold: real size allocation, no extra data grant; "+stop);
    }
}
