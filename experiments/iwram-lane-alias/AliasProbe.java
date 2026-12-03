package com.gba2apk.game;
import java.util.ArrayList;
import java.util.List;
class AliasProbe {
    static final int BASE=0x03006020, MIRROR=BASE+0x8000;
    static void expect(boolean ok, String label){ if(!ok)throw new AssertionError(label); }
    static int assemble(int a,int b,int c,int d){
        return (a&255)|((b&255)<<8)|((c&255)<<16)|((d&255)<<24);
    }
    static List<String> play(boolean typed) {
        Game g=new Game(new byte[0]);
        List<String> bus=new ArrayList<>();
        g.wordObserver=(read,a,v)->bus.add((read?"r":"w")+Integer.toHexString(a)+":"+Integer.toHexString(v));
        if(typed) {
            g.pendingStartupWord(BASE,true);
            g.writeStartupWord(BASE,assemble(1,165,-83,2));
        } else g.ww(BASE,0x02ada501);
        expect(g.rw(MIRROR)==0x02ada501,"initial mirrored word");
        expect(g.rb(BASE+2)==173 && (byte)g.rb(MIRROR+2)==-83,"unsigned/signed lane2");
        g.wb(MIRROR+2,0x7c);
        expect(g.rb(BASE)==1 && g.rb(BASE+1)==165 && g.rb(BASE+3)==2,"neighbors preserved");
        expect(g.rb(MIRROR+2)==124 && (byte)g.rb(BASE+2)==124,"the partial write crossed alias");
        expect(g.rw(BASE)==0x027ca501,"partial overwrite reconstructs same word");
        expect(bus.size()==3 && bus.get(0).equals("w3006020:2ada501") &&
            bus.get(1).equals("r300e020:2ada501") && bus.get(2).equals("r3006020:27ca501"),
            "one initial word-store event; the observed word address uses original bus view");
        return bus;
    }
    public static void main(String[] a){
        expect(Program.NO_CARTRIDGE,"Use a detached Game classpath");
        expect(play(true).equals(play(false)),"typed/raw observer parity");
        Game g=new Game(new byte[0]);
        g.pendingStartupWord(BASE,false);
        g.writeStartupWord(BASE,0xdeadbeef);
        g.wb(MIRROR+2,0x81);
        expect((byte)g.rb(BASE+2)==-127,"explicit write makes that lane readable");
        for(int lane:new int[]{0,1,3}){
            try{g.rb(BASE+lane);throw new AssertionError("fabricated unproved lane "+lane);}
            catch(IllegalStateException e){expect(e.getMessage().contains("IWRAM no convertido"),"wrong failure");}
        }
        try{g.rw(MIRROR);throw new AssertionError("fabricated unproved mirrored word");}
        catch(IllegalStateException e){expect(e.getMessage().contains("IWRAM no convertido"),"wrong word failure");}
        System.out.println("PASS IWRAM mirrored STR/STRB; signed/unsigned lane2; unknown neighbor stays opaque");
    }
}
