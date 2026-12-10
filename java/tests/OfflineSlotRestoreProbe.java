package com.gba2apk.game;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Comparator;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Stream;

public final class OfflineSlotRestoreProbe {
    private static final String ROM="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    private static void check(boolean yes,String message){if(!yes)throw new AssertionError(message);}
    private static byte[] bytes(String text){return text.getBytes(StandardCharsets.UTF_8);}
    private static String decode(byte[] input)throws IOException{
        String txt=new String(input,StandardCharsets.UTF_8);
        if(txt.equals("other-build"))throw new InstantSlots.IncompatibleSlotException("build");
        if(!txt.startsWith("frame:"))throw new InstantSlots.CorruptSlotException("malformed scratch state");
        return txt;
    }
    private static void run(Path folder)throws Exception{
        Path save=folder.resolve(ROM+".sav");
        Files.write(save,bytes("battery"));
        InstantSlots slots=new InstantSlots(folder,ROM,1);
        AtomicReference<String> owner=new AtomicReference<>("frame:old");
        GamePlayback playback=new GamePlayback(false);
        OfflineSlotRestore<String> restore=new OfflineSlotRestore<>(playback,slots,owner);
        check(restore.restore(1,()->true,OfflineSlotRestoreProbe::decode)==OfflineSlotRestore.Result.BUSY,"background");
        playback.foreground(true);
        check(restore.restore(1,()->true,OfflineSlotRestoreProbe::decode)==OfflineSlotRestore.Result.EMPTY,"empty");
        slots.save(1,bytes("frame:backup"));
        slots.save(1,bytes("bad payload with valid envelope"));
        check(playback.beginFrame(),"frame admitted");
        check(restore.restore(1,()->true,OfflineSlotRestoreProbe::decode)==OfflineSlotRestore.Result.BUSY,"frame is live");
        playback.endFrame();
        check(playback.claimLink(),"opening acquired");
        check(restore.restore(1,()->true,OfflineSlotRestoreProbe::decode)==OfflineSlotRestore.Result.BUSY,"Link owns lifecycle");
        playback.releaseLink();
        check(restore.restore(1,()->false,OfflineSlotRestoreProbe::decode)==OfflineSlotRestore.Result.BUSY,"actual Game attached");
        OfflineSlotRestore.Result recovered=restore.restore(1,()->true,input->{
            check(!playback.beginFrame()&&!playback.claimLink(),"decode runs under offline lease");
            check(owner.get().equals("frame:old"),"draft is not the live game");
            return decode(input);
        });
        check(recovered==OfflineSlotRestore.Result.RECOVERED&&owner.get().equals("frame:backup"),"atomic backup install");
        slots.save(1,bytes("frame:new"));
        check(restore.restore(1,()->true,input->{
            playback.foreground(false);playback.foreground(true);
            return decode(input);
        })==OfflineSlotRestore.Result.STALE&&owner.get().equals("frame:backup"),"no background/resume race publish");
        check(restore.restore(1,()->true,input->{
            owner.set("frame:replacement");
            return decode(input);
        })==OfflineSlotRestore.Result.STALE&&owner.get().equals("frame:replacement"),"does not overwrite replaced Game");
        slots.save(1,bytes("other-build"));
        try{
            restore.restore(1,()->true,OfflineSlotRestoreProbe::decode);
            throw new AssertionError("incompatible state accepted");
        }catch(InstantSlots.IncompatibleSlotException expected){}
        check(owner.get().equals("frame:replacement"),"incompatible state did not mutate the game");
        check(playback.beginFrame(),"lease released after failure");
        playback.endFrame();
        check(new String(Files.readAllBytes(save),StandardCharsets.UTF_8).equals("battery"),"battery save untouched");
    }
    public static void main(String[] args)throws Exception{
        Path folder=Files.createTempDirectory("gba-offline-slot-");
        try{run(folder);}finally{
            try(Stream<Path> paths=Files.walk(folder)){
                for(Path p:(Iterable<Path>)paths.sorted(Comparator.reverseOrder())::iterator)Files.delete(p);
            }
        }
        System.out.println("PASS staged owner swap, Link/frame exclusion, foreground and owner replacement races");
    }
}
