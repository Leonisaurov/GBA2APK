package com.gitsnup.mgbaandroid;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

public final class StartupResumeTest {
    private static void expect(int actual,int expected,List<Integer> attempts,Integer... order){
        if(actual!=expected||!attempts.equals(Arrays.asList(order)))
            throw new AssertionError("Expected "+expected+" "+Arrays.toString(order)+", got "+actual+" "+attempts);
        attempts.clear();
    }
    private static void stamped(Path path,long time)throws Exception{
        Files.write(path,new byte[]{1});
        Files.setLastModifiedTime(path,FileTime.fromMillis(time));
    }
    public static void main(String[] args)throws Exception{
        Path root=Files.createTempDirectory("startup-resume");
        try{
            File cart=root.resolve("cartridge.gba").toFile();
            Path quick=root.resolve("cartridge.gba.quick.state");
            Path auto=root.resolve("cartridge.gba.auto.state");
            List<Integer> attempts=new ArrayList<>();
            java.util.function.IntPredicate accept=slot->{attempts.add(slot);return true;};
            // Never consider preview metadata, staging, manual slots or battery.
            stamped(root.resolve("cartridge.gba.slot5.state"),9000);
            stamped(root.resolve("cartridge.gba.auto.state.XXXXXX"),9000);
            stamped(root.resolve("cartridge.sav"),9000);
            expect(StartupResume.restore(cart,true,()->false,accept),1,attempts);
            stamped(quick,3000);
            expect(StartupResume.restore(cart,true,()->false,accept),-1,attempts,-1);
            stamped(auto,4000);
            expect(StartupResume.restore(cart,true,()->false,accept),0,attempts,0);
            expect(StartupResume.restore(cart,true,()->false,slot->{attempts.add(slot);return slot==-1;}),-1,attempts,0,-1);
            expect(StartupResume.restore(cart,true,()->false,slot->{attempts.add(slot);return false;}),1,attempts,0,-1);
            expect(StartupResume.restore(cart,false,()->false,accept),1,attempts);
            expect(StartupResume.restore(cart,true,()->true,accept),1,attempts);
            AtomicBoolean linked=new AtomicBoolean(false);
            expect(StartupResume.restore(cart,true,linked::get,slot->{attempts.add(slot);linked.set(true);return false;}),1,attempts,0);
            stamped(quick,5000);
            expect(StartupResume.restore(cart,true,()->false,accept),-1,attempts,-1);
            expect(StartupResume.restore(cart,true,()->false,slot->{attempts.add(slot);return slot==0;}),0,attempts,-1,0);
            stamped(auto,5000);
            expect(StartupResume.restore(cart,true,()->false,accept),-1,attempts,-1);
            Files.delete(quick);
            Files.createDirectory(quick);
            expect(StartupResume.restore(cart,true,()->false,accept),0,attempts,0);
            Files.delete(quick);
            Files.createSymbolicLink(quick,auto);
            expect(StartupResume.restore(cart,true,()->false,accept),0,attempts,0);
        }finally{
            try(java.util.stream.Stream<Path> paths=Files.walk(root)){
                for(Path file:(Iterable<Path>)paths.sorted(Comparator.reverseOrder())::iterator)Files.delete(file);
            }
        }
        System.out.println("PASS startup quick/auto recency, native rejection fallback, no manual slots/battery, opt-out and Link lock");
    }
}
