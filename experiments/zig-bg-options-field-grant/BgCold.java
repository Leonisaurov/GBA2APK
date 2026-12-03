package com.gba2apk.game;
public final class BgCold {
    public static void main(String[] args){
        Game normal=new Game(new byte[0]);
        Witness.Stats t=Witness.install(normal,false);
        String stop=Witness.run(normal);
        Witness.expect(t.queued&&t.exit==1&&t.bg==1&&t.headers==256,"earlier gates did not retire");
        Witness.expect(Witness.digest(normal).equals(args[0]),"earlier palette changed");
        Witness.expect(stop.startsWith("lectura de cartucho no traducida: 0x8001b36 PC=80011be"),"new neighbor denial: "+stop);
        int sp=normal.R[13];
        Witness.expect(normal.rw(sp+24)==Integer.decode(args[1])&&normal.rw(sp+28)==3&&normal.rw(sp+84)==3&&
            normal.rw(sp+32)==0&&normal.rw(sp+68)==1&&normal.rw(sp+80)==0,
            "all named option slots disagree");
        System.out.println("PASS public cold: all eight field lanes, distinct map +14 remains guarded; "+stop);
    }
}
