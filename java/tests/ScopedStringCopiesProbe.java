package com.gba2apk.game;
public final class ScopedStringCopiesProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached required");
        int dest=Integer.parseInt(args[0]),source=Integer.parseInt(args[1]),id=Integer.parseInt(args[2]),count=args.length-3;
        Game g=new Game(new byte[0]);g.ww(dest-4,0x77711122);g.ww(dest+count*4,0x79913344);
        g.stepLogicFrame(700000);
        if(g.R[0]!=dest||g.rw(dest-4)!=0x77711122||g.rw(dest+count*4)!=0x79913344)
            throw new AssertionError("ARM routine changed destination outside the copy or lost its return value");
        for(int i=0;i<count;i++){
            int ptr=Integer.parseInt(args[i+3]);
            if(g.rw(dest+i*4)!=ptr)throw new AssertionError("wrong copied reference "+i);
            String want="Label "+id+"/"+i;
            for(int j=0;j<want.length();j++)if(g.rb(ptr+j)!=want.charAt(j))throw new AssertionError("wrong text");
        }
        try{g.rw(source);throw new AssertionError("catalog unexpectedly exposed outside the copy");}
        catch(IllegalStateException correct){}
        Game other=new Game(new byte[0]);other.R[0]=1;
        try{other.stepLogicFrame(700000);throw new AssertionError("unproved caller could use the catalog");}
        catch(IllegalStateException correct){
            if(!correct.getMessage().contains(Integer.toHexString(source)))throw correct;
        }
        System.out.println("PASS "+count+" typed references across ARM burst and tail, guards preserved; unrelated caller denied");
    }
}
