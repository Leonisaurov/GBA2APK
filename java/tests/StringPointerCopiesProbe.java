package com.gba2apk.game;
public final class StringPointerCopiesProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached required");
        Game g=new Game(new byte[0]);
        int stack=Integer.parseInt(args[0]),src=Integer.parseInt(args[1]),id=Integer.parseInt(args[2]),prefix=Integer.parseInt(args[3]);
        int first=id>=4?6:id>=2?5:4,count=args.length-first;
        g.ww(stack-4,0x711a871b);g.ww(stack+4*count,0x89112703);
        g.stepLogicFrame(700000);
        for(int i=0;i<count;i++){
            int pointer=Integer.parseInt(args[i+first]);
            if(g.rw(stack+4*i)!=pointer)throw new AssertionError("pointer "+i);
            String expected=(id==4&&i==0||id==5&&i==8)?"ON":"Label "+id+"/"+i;
            for(int k=0;k<expected.length();k++){
                if(g.rb(pointer+k)!=expected.charAt(k)||g.rb(pointer+0x02000000+k)!=expected.charAt(k))
                    throw new AssertionError("string contents "+i+" "+k);
            }
            if(g.rb(pointer+expected.length())!=0)throw new AssertionError("string NUL");
            int beyond=(pointer+expected.length()+4)&~3;
            try{g.rb(beyond);throw new AssertionError("untyped bytes after string were exposed");}
            catch(IllegalStateException correct){}
        }
        int lastSource=Integer.parseInt(id>=4?args[4]:args[args.length-1]);
        if(g.R[src]!=lastSource||g.rw(stack-4)!=0x711a871b||g.rw(stack+4*count)!=0x89112703||
            id>=4&&g.R[Integer.parseInt(args[5])]!=stack+4*count)
            throw new AssertionError("writeback, tail or stack guards");
        if(prefix!=0){
            try{g.rw(prefix);throw new AssertionError("skipped source prefix was exposed");}
            catch(IllegalStateException correct){}
        }
        if(id>=2&&id<4){
            // Its catalog destination is physically in IWRAM, but its
            // allocated frame starts in a mirror outside either canonical
            // region. A destination-only check would accept the copy.
            Game badFrame=new Game(new byte[0]);
            badFrame.R[13]=0x03000000-4+Integer.parseInt(args[4]);
            try{
                badFrame.stepLogicFrame(700000);
                throw new AssertionError("cross-region frame was accepted");
            }catch(IllegalStateException e){
                if(!e.getMessage().contains("cartucho no traducida"))throw e;
            }
        }
        System.out.println("PASS "+count+" typed string references, exact text and NUL, original writeback and guarded neighbors");
    }
}
