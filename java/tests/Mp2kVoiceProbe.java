package com.gba2apk.game;
public final class Mp2kVoiceProbe {
    public static void main(String[] args){
        int fn=Integer.parseInt(args[0]),score=Integer.parseInt(args[1]),group=Integer.parseInt(args[2]),
            wave=Integer.parseInt(args[3]),ret=Integer.parseInt(args[4]),slot=Integer.parseInt(args[5]);
        int player=0x02004000,track=0x02004100;
        Game g=new Game(new byte[0]);g.R[0]=player;g.R[1]=track;g.R[14]=ret|1;g.CPSR|=32;g.R[15]=fn;
        g.ww(player+48,group);g.ww(track+64,score+1);
        for(int i=0;i<30&&g.R[15]!=ret;i++){
            if(Program.run(g,g.R[15]|1)==0)throw new AssertionError("untranslated tone control flow");
        }
        if(g.R[15]!=ret||g.rw(track+36)!=0x00643c00||g.rw(track+40)!=wave||
            g.rw(track+44)!=0xdb94a313||g.rw(track+64)!=score+2)throw new AssertionError("tone fields");
        g.ww(track+76,0xab551100);
        if(NativeMp2kTrack.voice0(g,track+72,1)!=0xab551100)throw new AssertionError("RAM fallback");
        try{NativeMp2kTrack.voice0(g,group+12*slot+2,1);throw new AssertionError("unaligned tone");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS translated MP2K VOICE command preserves three tone fields and cursor");
    }
}
