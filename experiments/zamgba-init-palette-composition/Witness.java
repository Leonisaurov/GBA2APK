package com.gba2apk.game;
import java.security.MessageDigest;
public final class Witness {
    static final int QBASE=0x02000000, PAL=0x05000200, RETURN=0x0800013b;
    static void expect(boolean b,String msg){if(!b)throw new AssertionError(msg);}
    static final class Stats {int writes,headers,exit,bg;boolean queued;}
    static String digest(Game g){
        try {
            MessageDigest md=MessageDigest.getInstance("SHA-256");
            for(int i=0;i<256;i++){
                int w=g.rh(PAL+2*i);
                md.update((byte)w);md.update((byte)(w>>>8));
            }
            StringBuilder b=new StringBuilder();
            for(byte x:md.digest())b.append(String.format("%02x",x&255));
            return b.toString();
        }catch(Exception e){throw new AssertionError(e);}
    }
    static Stats install(Game g, boolean imeControl) {
        Stats t=new Stats();
        g.zigWriteWitness=a->{if(!t.queued&&a>=QBASE&&a<QBASE+212)t.writes++;};
        g.blockObserver=k->{
            if(k==0x0800118d) {
                expect(t.exit==1&&g.R[14]==0x0800021b&&g.R[3]==0x08001acc,
                    "missing real BG caller/options ownership");
                t.bg++;
            }
            if(k==RETURN) {
            expect(t.writes==216,"queue original store count");
            for(int i=0;i<208;i++)expect(g.rb(QBASE+i)==0,"queue initialized index "+i);
            expect(g.rw(QBASE+208)==4096,"queue field");
            expect(g.R[14]==RETURN&&(g.CPSR&63)==0x30&&g.queueBootstrapImeOff(),"retired queue Thumb return/IME");
            t.queued=true;
            if(imeControl)g.wh(0x04000208,1);
        }};
        g.compositionPaletteWitness=end->{
            if(end!=0){
                t.exit++;
                expect(t.headers==256&&g.R[0]==0&&g.R[1]==0x08007d74&&g.R[2]==0x05000400,
                    "palette final original cursors "+t.headers+" "+Integer.toHexString(g.R[0])+" "+Integer.toHexString(g.R[1])+" "+Integer.toHexString(g.R[2])+" "+Integer.toHexString(g.CPSR));
                expect(g.CPSR==0x60000030&&g.objLiveImeOff(),"palette final BNE flags/IME");
            }else{
                final int idx=t.headers++;
                expect(t.queued&&idx<256&&g.R[0]==256-idx&&g.R[1]==0x08007b74+2*idx&&g.R[2]==PAL+2*idx,
                    "palette live index");
                expect(g.CPSR==(idx==0?0x30:0x20000030),"palette live flags at "+idx);
                expect(g.objLiveImeOff()!=imeControl,"palette requested IME state");
            }
        };
        return t;
    }
    static String run(Game g){
        try{g.stepLogicFrame(10000);return "completed F1";}
        catch(IllegalStateException e){return e.getMessage().split("historial=")[0].trim();}
    }
    public static void main(String[] a){
        expect(Program.NO_CARTRIDGE,"must be detached");
        Game actual=new Game(new byte[0]);
        Stats t=install(actual,false);
        String stop=run(actual);
        expect(t.queued&&t.exit==1&&t.headers==256,"composition did not complete palette: "+stop);
        expect(digest(actual).equals(a[0]),"actual 256 colors differ from independent author source hash");
        expect(t.bg==1&&stop.startsWith("lectura de cartucho no traducida: 0x8001ad5 PC=800118c"),
            "expected bounded BG options first failure: "+stop);
        System.out.println("cold normal: real queue return, 216 stores; 256 palette halfwords exact, flags verified; "+stop);
        Game ime=new Game(new byte[0]);
        Stats i=install(ime,true);
        String denied=run(ime);
        expect(i.queued&&i.exit==0&&i.headers==1&&denied.contains("unproved OBJ palette edge"),"IME control: "+denied);
        for(int p=0;p<256;p++)expect(ime.rh(PAL+2*p)==0,"IME control wrote palette");
        System.out.println("IME-on control after successful queue: rejected first palette read before any OBJ store");
    }
}
