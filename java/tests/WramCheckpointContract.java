package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;

/** Diagnostic JVM checkpoints, not Android saves or battery SRAM. */
final class WramCheckpointContract {
    static void eq(String label,int actual,int expected){
        if(actual!=expected)throw new AssertionError(label+": "+actual+" != "+expected);
    }
    static Game frame(int addr,int width,int write,int idle){
        Game g=new Game(new byte[0]);
        g.R[1]=1; // guest skips its RAM call until the checkpoint is restored
        g.R[4]=addr;g.R[6]=width;g.R[7]=write;
        g.stepFrame(400000);
        eq("full guest frame",g.frames(),1);
        eq("guest idle PC",g.R[15],idle);
        return g;
    }
    static void runLeaf(Game g,int key,boolean admitted,boolean first){
        g.R[0]=57;
        try{
            int spent=Program.run(g,key);
            if(!admitted||spent<=0)throw new AssertionError("wrong WRAM dispatch at "+Integer.toHexString(key));
            if(first)eq("translated guest effect",g.R[0],42);
        }catch(IllegalStateException e){
            if(admitted||!e.getMessage().contains("todavía no preparada"))throw e;
            eq("no translated effect on refusal",g.R[0],57);
        }
    }
    static void checkBytes(Game g,int start,int width,int data){
        for(int j=0;j<width;j++)eq("restored aliased guest byte",g.rb(start+j)&255,j==0?data:0);
    }
    static void hidden(Game g,int addr){
        try{g.rb(addr);throw new AssertionError("hidden translated opcode became readable");}
        catch(IllegalStateException e){if(!e.getMessage().contains("no convertido"))throw e;}
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("unexpected cartridge");
        int base=Integer.parseInt(args[0]),mirror=Integer.parseInt(args[1]),entry=Integer.parseInt(args[2]),
            size=Integer.parseInt(args[3]),idle=Integer.parseInt(args[4]),unit=size/2;
        Path cleanPath=Paths.get("before.state"), changedPath=Paths.get("after.state"), copyPath=Paths.get("copy.state");
        // Distinguish first and second instruction, including ARM's
        // lanes above its low halfword. A neighboring write must not
        // invalidate either instruction.
        int total=0;
        for(int width:new int[]{1,2,4})for(int off:new int[]{0,unit-1,unit,size-1,size}){
            int physical=off&-width;
            boolean first=physical<unit&&physical+width>0;
            boolean second=physical<size&&physical+width>unit;
            Game clean=frame(mirror+off,width,0,idle), changed=frame(mirror+off,width,1,idle);
            Headless.checkpointOutsideRaster(clean,cleanPath,true);
            Headless.checkpointOutsideRaster(changed,changedPath,true);
            checkBytes(changed,base+physical,width,0x91);
            runLeaf(changed,entry,!first,true);runLeaf(changed,entry+unit,!second,false);
            // Restoring over an initialized target must replace its byte and
            // validity maps, not retain either map from the recipient.
            Headless.checkpointOutsideRaster(clean,changedPath,false);
            Headless.checkpointOutsideRaster(clean,copyPath,true);
            if(!Arrays.equals(Files.readAllBytes(changedPath),Files.readAllBytes(copyPath)))
                throw new AssertionError("restored invalidation image changed");
            checkBytes(clean,base+physical,width,0x91);
            checkBytes(clean,mirror+physical,width,0x91);
            for(int i=0;i<size;i++)if(i<physical||i>=physical+width){
                hidden(clean,base+i);hidden(clean,mirror+i);
            }
            runLeaf(clean,entry,!first,true);runLeaf(clean,entry+unit,!second,false);
            Headless.checkpointOutsideRaster(changed,cleanPath,false);
            Headless.checkpointOutsideRaster(changed,copyPath,true);
            if(!Arrays.equals(Files.readAllBytes(cleanPath),Files.readAllBytes(copyPath)))
                throw new AssertionError("restored prepared image changed");
            if(physical<size){hidden(changed,base+physical);hidden(changed,mirror+physical);}
            runLeaf(changed,entry,true,true);runLeaf(changed,entry+unit,true,false);
            total++;
        }
        System.out.println("PASS "+total+" detached WRAM diagnostic checkpoint pairs");
    }
}
