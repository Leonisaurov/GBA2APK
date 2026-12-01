package com.gba2apk.game;

public final class ManagedSramDescriptorsProbe {
    private static int run(int pc,int ptr,boolean reject){
        Game g=new Game(new byte[0]);
        int obj=0x02002400,ram=0x02002520;
        g.ww(obj+16,ptr);g.ww(ram,0);g.ww(ram+4,4096);
        g.CPSR|=Game.CPSR_T;g.R[15]=pc&~1;g.R[0]=obj;
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached required");
        try{
            if(Program.run(g,pc)==0||g.R[3]!=0)throw new AssertionError("capacity setup");
        }catch(IllegalStateException e){
            if(!reject||!e.getMessage().contains("cartucho no traducida"))throw e;
            return -1;
        }
        if(reject)throw new AssertionError("misaligned or unrelated descriptor accepted");
        return g.R[2];
    }
    public static void main(String[] args){
        int pc=Integer.parseInt(args[0]),spec=Integer.parseInt(args[1]);
        if(run(pc,spec,false)!=32768||run(pc,0x02002520,false)!=4096||run(pc,spec+4,true)!=-1)
            throw new AssertionError("managed SRAM descriptor boundary");
        int caller=Integer.parseInt(args[2]),vtable=Integer.parseInt(args[3]),expected=Integer.parseInt(args[4]);
        for(int table:new int[]{vtable,0x02002900,vtable+4}){
            Game g=new Game(new byte[0]);int obj=0x02002400;
            g.R[15]=caller&~1;g.CPSR|=Game.CPSR_T;
            g.ww(g.R[13]+48,obj);g.ww(obj+8,obj);g.ww(obj+12,table);g.ww(0x02002900+28,0x0800ff01);
            try{
                if(Program.run(g,caller)==0||Program.run(g,g.pc()|1)==0||table==vtable+4||g.R[6]!=(table==vtable?expected:0x0800ff01))
                    throw new AssertionError("guarded write slot");
            }catch(IllegalStateException e){
                if(table!=vtable+4||!e.getMessage().contains("cartucho no traducida"))throw e;
            }
        }
        System.out.println("PASS translated managed SRAM capacity, guarded write slot and live RAM fallback");
    }
}
