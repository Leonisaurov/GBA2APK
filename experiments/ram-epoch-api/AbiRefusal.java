package com.gba2apk.game;
public final class AbiRefusal {
    public static void main(String[] args) {
        Game g=new Game(new byte[0]);
        try{Program.run(g,Program.ENTRY);throw new AssertionError("unsupported ABI ran guest");}
        catch(IllegalStateException e){
            if(!e.getMessage().contains("incompatible executable image runtime ABI"))throw e;
        }
        if(g.epochImage()!=0||g.rw(0x02000000)!=0)throw new AssertionError("ABI check ran guest");
        System.out.println("PASS missing bridge compile failure; ABI mismatch before ordinary Program dispatch and side effects");
    }
}
