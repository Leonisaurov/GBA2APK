package com.gitsnup.mgbaandroid;
import java.nio.file.*;
import java.util.*;

public final class SlotPreviewStoreTest {
    private static void require(boolean ok,String failure){if(!ok)throw new AssertionError(failure);}
    public static void main(String[] args)throws Exception{
        Path tmp=Files.createTempDirectory("maker-preview-test");
        try{
            byte[] cart=new byte[32];cart[0]=123;
            SlotPreviewStore box=new SlotPreviewStore(tmp.toFile(),cart);
            Path save=tmp.resolve("cartridge.gba.slot3.state");
            Path thumbnail=tmp.resolve("cartridge.gba.slot3.state.preview");
            for(int k=1;k<=5;k++)require(!box.get(k).occupied,"empty "+k);
            byte[] state=new byte[100];state[42]=55;Files.write(save,state);
            require(box.get(3).occupied&&box.get(3).image==null,"legacy state without thumbnail");
            int[] px=new int[240*160];// Sample distinct corners.
            px[0]=0x00667788;px[(158*240)+238]=0x00112233;
            box.record(3,px);
            SlotPreviewStore.Entry entry=box.get(3);
            require(entry.occupied&&entry.modified>0,"dated state");
            require(entry.image[0]==0xff667788&&entry.image[9599]==0xff112233,"sample exact pixels");
            require(Arrays.equals(Files.readAllBytes(save),state),"state stays untouched");
            SlotPreviewStore restored=new SlotPreviewStore(tmp.toFile(),cart);
            require(Arrays.equals(restored.get(3).image,entry.image),"restored preview");
            byte[] other=cart.clone();other[0]^=1;
            require(new SlotPreviewStore(tmp.toFile(),other).get(3).image==null,"different ROM");
            state[55]=99;Files.write(save,state);
            require(restored.get(3).image==null&&restored.get(3).occupied,"changed state");
            box.record(3,px);
            Files.write(thumbnail,new byte[]{42});
            require(box.get(3).image==null,"truncated sidecar");
            box.record(3,px);box.record(3,null);
            require(!Files.exists(thumbnail)&&box.get(3).occupied,"overwrite without known frame");
            Path outside=tmp.resolve("arbitrary");
            Files.write(outside,new byte[100]);
            Files.delete(save);Files.createSymbolicLink(save,outside);
            require(!box.get(3).occupied,"state symlink must not read");
            require(box.get(1).image==null&&box.get(5).image==null,"other slots isolated");
            try{box.get(0);throw new AssertionError("slot zero accepted");}catch(IllegalArgumentException expected){}
            try{box.record(6,px);throw new AssertionError("slot six accepted");}catch(IllegalArgumentException expected){}
            System.out.println("PASS numbered slot previews: exact pixels, persisted, legacy, stale, cross-ROM, malformed, missing frame and path bounds");
        }finally{
            try(java.util.stream.Stream<Path> files=Files.list(tmp)){
                for(Path p:files.toArray(Path[]::new))Files.delete(p);
            }
            Files.delete(tmp);
        }
    }
}
