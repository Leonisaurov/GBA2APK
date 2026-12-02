package com.gba2apk.game;

public final class ManagedSramDescriptorsProbe {
    private static void envelope(int pc,int spec){
        // Synthetic guest data, not a ZenF file parser. The translated media
        // descriptor gives usable capacity; the guest owns its envelope
        // and the detached host must transport these bytes unmodified.
        final int capacity=run(pc,spec,false),start=0x0e000000,header=29;
        for(int length:new int[]{205,207,3569,capacity-header}){
            Game writer=new Game(new byte[0]);
            byte[] wanted=new byte[header+length];
            for(int i=0;i<header;i++)wanted[i]=(byte)(0x80+i);
            wanted[27]=(byte)(length>>>8);
            wanted[28]=(byte)length;
            for(int i=0;i<length;i++)wanted[i+header]=(byte)((i*157+length*7+13)^0xc9);
            for(int i=0;i<wanted.length;i++)writer.wb(start+i,wanted[i]&255);
            byte[] exported=writer.save();
            if(exported.length!=2*capacity)throw new AssertionError("managed image size");
            for(int i=0;i<exported.length;i++){
                int expected=i<wanted.length?wanted[i]&255:255;
                if((exported[i]&255)!=expected)throw new AssertionError("outside write extent or wrong byte @"+i);
            }
            Game reader=new Game(new byte[0]);reader.loadSave(exported);
            exported[27]^=1; // files and returned buffers never share live SRAM.
            if(((reader.rb(start+27)<<8)|reader.rb(start+28))!=length)
                throw new AssertionError("guest envelope length not transported");
            for(int i=0;i<wanted.length;i++)if(reader.rb(start+i)!=(wanted[i]&255))
                throw new AssertionError("nonidentical guest payload @"+i);
            for(int size:new int[]{header+length-1,2*capacity-1,2*capacity+1}){
                try{reader.loadSave(new byte[size]);throw new AssertionError("malformed host size accepted");}
                catch(IllegalArgumentException expected){
                    if(!java.util.Arrays.equals(reader.save(),writer.save()))
                        throw new AssertionError("rejected input corrupted SRAM");
                }
            }
        }
    }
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
        envelope(pc,spec);
        System.out.println("PASS translated SRAM capacity, guarded vtable, RAM fallback and four exact guest envelopes");
    }
}
