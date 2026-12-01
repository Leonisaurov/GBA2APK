package com.gba2apk.game;
public final class StringPointerCopiesProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached required");
        Game g=new Game(new byte[0]);
        int stack=Integer.parseInt(args[0]),src=Integer.parseInt(args[1]),id=Integer.parseInt(args[2]),prefix=Integer.parseInt(args[3]),count=args.length-4;
        g.ww(stack-4,0x711a871b);g.ww(stack+4*count,0x89112703);
        g.stepLogicFrame(700000);
        for(int i=0;i<count;i++){
            int pointer=Integer.parseInt(args[i+4]);
            if(g.rw(stack+4*i)!=pointer)throw new AssertionError("pointer "+i);
            String expected="Label "+id+"/"+i;
            for(int k=0;k<expected.length();k++){
                if(g.rb(pointer+k)!=expected.charAt(k)||g.rb(pointer+0x02000000+k)!=expected.charAt(k))
                    throw new AssertionError("string contents "+i+" "+k);
            }
            if(g.rb(pointer+expected.length())!=0)throw new AssertionError("string NUL");
            int beyond=(pointer+expected.length()+4)&~3;
            try{g.rb(beyond);throw new AssertionError("untyped bytes after string were exposed");}
            catch(IllegalStateException correct){}
        }
        if(g.R[src]!=Integer.parseInt(args[args.length-1])||g.rw(stack-4)!=0x711a871b||g.rw(stack+4*count)!=0x89112703)
            throw new AssertionError("writeback, scalar tail or stack guards");
        if(prefix!=0){
            try{g.rw(prefix);throw new AssertionError("skipped source prefix was exposed");}
            catch(IllegalStateException correct){}
        }
        System.out.println("PASS "+count+" typed string references, exact text and NUL, original writeback and guarded neighbors");
    }
}
