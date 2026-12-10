package com.gba2apk.game;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.Stream;

public final class InstantSlotsProbe {
    private static final String A="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    private static final String B="a123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    private interface Action {void run()throws Exception;}
    private static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    private static void fail(Class<? extends Throwable> type,Action action)throws Exception{
        try{action.run();throw new AssertionError("expected "+type.getSimpleName());}
        catch(Exception error){if(!type.isInstance(error))throw error;}
    }
    private static byte[] bytes(String s){return s.getBytes(StandardCharsets.UTF_8);}
    private static void value(InstantSlots slot,int n,String payload,boolean recovered)throws Exception{
        InstantSlots.Loaded loaded=slot.load(n);
        check(loaded!=null&&loaded.recovered==recovered&&Arrays.equals(loaded.payload(),bytes(payload)),"slot "+n+" value");
    }
    private static Path item(Path p,String sha,int slot,String suffix){
        return p.resolve("instant-states").resolve(sha).resolve("slot-"+slot+"."+suffix);
    }
    private static void basic(Path p)throws Exception{
        Files.write(p.resolve(A+".sav"),bytes("cartridge"));
        InstantSlots store=new InstantSlots(p,A.toUpperCase(Locale.ROOT),7);
        check(store.load(1)==null&&store.load(2)==null&&store.load(3)==null,"three initially empty slots");
        fail(IllegalArgumentException.class,()->store.load(0));
        fail(IllegalArgumentException.class,()->store.save(4,bytes("x")));
        fail(IllegalArgumentException.class,()->store.save(1,new byte[0]));
        fail(IllegalArgumentException.class,()->store.save(1,new byte[InstantSlots.MAX_PAYLOAD+1]));
        fail(IllegalArgumentException.class,()->new InstantSlots(p,"../out",7));
        fail(IllegalArgumentException.class,()->new InstantSlots(p,A,0));
        for(int i=1;i<=3;i++)store.save(i,bytes("slot"+i));
        for(int i=1;i<=3;i++)value(store,i,"slot"+i,false);
        byte[] returned=store.load(1).payload();returned[0]=0;
        value(store,1,"slot1",false);
        check(Arrays.equals(Files.readAllBytes(p.resolve(A+".sav")),bytes("cartridge")),"cartridge save untouched");
    }
    private static void recovery(Path p)throws Exception{
        InstantSlots store=new InstantSlots(p,A,7);
        Path main=item(p,A,1,"state"),backup=item(p,A,1,"previous");
        store.save(1,bytes("first"));store.save(1,bytes("second"));
        Path stranded=main.resolveSibling(".slot-1-interrupted.tmp");
        Files.write(stranded,bytes("incomplete temp"));
        value(store,1,"second",false);
        byte[] damaged=Files.readAllBytes(main);damaged[damaged.length-1]^=0x40;
        Files.write(main,damaged);value(store,1,"first",true);
        check(Arrays.equals(Files.readAllBytes(main),damaged),"load does not rewrite primary");
        Files.delete(main);value(store,1,"first",true);
        store.save(1,bytes("repaired"));value(store,1,"repaired",false);
        Files.write(main,bytes("truncated"));value(store,1,"first",true);
        Files.write(backup,bytes("both truncated"));
        fail(InstantSlots.CorruptSlotException.class,()->store.load(1));
        store.save(1,bytes("third"));value(store,1,"third",false);
        check(Files.exists(stranded),"staging files are not treated as generations");
        store.save(1,bytes("fourth"));
        try(OutputStream out=Files.newOutputStream(main,StandardOpenOption.APPEND)){out.write(4);}
        value(store,1,"third",true);
    }
    private static void decodedRecovery(Path p)throws Exception{
        InstantSlots store=new InstantSlots(p,A,7);
        Files.write(p.resolve(A+".sav"),bytes("battery"));
        Path main=item(p,A,1,"state"),backup=item(p,A,1,"previous");
        List<String> calls=new ArrayList<>();
        InstantSlots.PayloadDecoder<Integer> decode=payload->{
            String word=new String(payload,StandardCharsets.UTF_8);
            calls.add(word);
            if(word.startsWith("build:"))throw new InstantSlots.IncompatibleSlotException("generated code differs");
            if(word.equals("io"))throw new IOException("decoder dependency not available");
            if(!word.startsWith("state:"))throw new InstantSlots.CorruptSlotException("inner state invalid");
            return Integer.parseInt(word.substring(6));
        };
        check(store.loadValidated(1,decode)==null&&calls.isEmpty(),"empty slot does not decode");
        store.save(1,bytes("state:17"));
        InstantSlots.Decoded<Integer> preferred=store.loadValidated(1,decode);
        check(preferred.value==17&&!preferred.recovered,"prefer latest valid state");
        store.save(1,bytes("payload valid hash but malformed content"));
        byte[] original=Files.readAllBytes(main),previous=Files.readAllBytes(backup);
        calls.clear();
        InstantSlots.Decoded<Integer> recovered=store.loadValidated(1,decode);
        check(recovered!=null&&recovered.recovered&&recovered.value==17,"recover malformed inner state");
        check(calls.equals(Arrays.asList("payload valid hash but malformed content","state:17")),"two staged parses");
        check(Arrays.equals(original,Files.readAllBytes(main))&&Arrays.equals(previous,Files.readAllBytes(backup)),
                "staged recovery never rewrites slot files");
        store.save(1,bytes("state:19"));store.save(1,bytes("build:other-translation"));
        calls.clear();
        fail(InstantSlots.IncompatibleSlotException.class,()->store.loadValidated(1,decode));
        check(calls.equals(Collections.singletonList("build:other-translation")),"do not hide incompatibility by rolling back");
        store.save(1,bytes("state:19"));store.save(1,bytes("io"));
        calls.clear();fail(IOException.class,()->store.loadValidated(1,decode));
        check(calls.equals(Collections.singletonList("io")),"ambiguous I/O does not roll back");
        store.save(1,bytes("damaged backup"));store.save(1,bytes("damaged primary"));
        try{store.loadValidated(1,decode);throw new AssertionError("both damaged accepted");}
        catch(InstantSlots.CorruptSlotException e){check(e.getSuppressed().length==1,"both damaged causes retained");}
        check(Arrays.equals(Files.readAllBytes(p.resolve(A+".sav")),bytes("battery")),"no battery mutation after recovery");
        store.save(2,bytes("state:23"));store.save(2,bytes("broken but hash-valid"));
        Path primary2=item(p,A,2,"state"),backup2=item(p,A,2,"previous");
        byte[] existingPrimary=Files.readAllBytes(primary2),existingBackup=Files.readAllBytes(backup2);
        fail(InstantSlots.CorruptSlotException.class,()->store.saveValidated(2,bytes("also broken"),decode));
        check(Arrays.equals(existingPrimary,Files.readAllBytes(primary2))&&
                Arrays.equals(existingBackup,Files.readAllBytes(backup2)),"invalid next save changes neither generation");
        store.saveValidated(2,bytes("state:24"),decode);
        check(Arrays.equals(existingBackup,Files.readAllBytes(backup2)),"bad primary cannot replace good backup");
        Files.write(primary2,bytes("truncated"));
        InstantSlots.Decoded<Integer> fromRetainedBackup=store.loadValidated(2,decode);
        check(fromRetainedBackup.value==23&&fromRetainedBackup.recovered,"recover the last validated state");
        store.save(3,bytes("state:27"));store.save(3,bytes("build:other-translation"));
        Path primary3=item(p,A,3,"state"),backup3=item(p,A,3,"previous");
        byte[] differentBuild=Files.readAllBytes(primary3),backup3Before=Files.readAllBytes(backup3);
        fail(InstantSlots.IncompatibleSlotException.class,()->store.saveValidated(3,bytes("state:28"),decode));
        check(Arrays.equals(differentBuild,Files.readAllBytes(primary3))&&
                Arrays.equals(backup3Before,Files.readAllBytes(backup3)),"incompatible generations not overwritten");
        store.saveValidated(2,bytes("state:29"),payload->{int state=decode.decode(payload);payload[0]=0;return state;});
        check(store.loadValidated(2,decode).value==29,"decoder does not mutate persisted input");
    }
    private static void identity(Path p)throws Exception{
        InstantSlots store=new InstantSlots(p,A,7),old=new InstantSlots(p,A,6),other=new InstantSlots(p,B,7);
        store.save(1,bytes("new schema"));
        Path main=item(p,A,1,"state");byte[] unmodified=Files.readAllBytes(main);
        fail(InstantSlots.IncompatibleSlotException.class,()->old.load(1));
        fail(InstantSlots.IncompatibleSlotException.class,()->old.save(1,bytes("clobber")));
        check(Arrays.equals(unmodified,Files.readAllBytes(main)),"new schema protected on write");
        check(other.load(1)==null,"namespace isolation");
        Files.copy(main,item(p,B,1,"state"));
        fail(InstantSlots.IncompatibleSlotException.class,()->other.load(1));
        Files.copy(main,item(p,A,2,"state"));
        fail(InstantSlots.IncompatibleSlotException.class,()->store.load(2));
        store.save(1,bytes("latest"));
        Files.delete(main);
        fail(InstantSlots.IncompatibleSlotException.class,()->old.save(1,bytes("clobber backup")));
        value(store,1,"new schema",true);
    }
    private static void specialPath(Path p)throws Exception{
        InstantSlots store=new InstantSlots(p,A,7);check(store.load(2)==null,"init namespace");
        Path target=p.resolve("unrelated.sav");Files.write(target,bytes("untouched"));
        Files.createSymbolicLink(item(p,A,2,"state"),target);
        fail(IOException.class,()->store.load(2));
        fail(IOException.class,()->store.save(2,bytes("new")));
        check(Arrays.equals(Files.readAllBytes(target),bytes("untouched")),"no symlink traversal");
        byte[] boundary=new byte[InstantSlots.MAX_PAYLOAD];
        boundary[0]=73;boundary[boundary.length-1]=29;
        store.save(1,boundary);
        check(Arrays.equals(store.load(1).payload(),boundary),"maximum valid payload");
    }
    private static void failedPublish(Path p)throws Exception{
        InstantSlots store=new InstantSlots(p,A,7);store.save(3,bytes("old"));
        Files.createDirectory(item(p,A,3,"previous"));
        try{store.save(3,bytes("must not replace"));throw new AssertionError("simulated backup rename failure");}
        catch(IOException expected){}
        value(store,3,"old",false);
        Path namespace=item(p,A,3,"state").getParent();
        try(DirectoryStream<Path> staging=Files.newDirectoryStream(namespace,".slot-3-*.tmp")){
            check(!staging.iterator().hasNext(),"failed transaction cleans staging");
        }
    }
    private static void concurrent(Path p)throws Exception{
        ExecutorService actors=Executors.newFixedThreadPool(2);
        InstantSlots left=new InstantSlots(p,A,7),right=new InstantSlots(p,A,7);
        left.save(1,bytes("before"));
        try{
            Future<?> a=actors.submit(()->{for(int i=0;i<8;i++){left.save(1,bytes("left"));}return null;});
            Future<?> b=actors.submit(()->{for(int i=0;i<8;i++){
                String word=new String(right.load(1).payload(),StandardCharsets.UTF_8);
                check(word.equals("before")||word.equals("left")||word.equals("right"),"no partial generation");
                right.save(1,bytes("right"));
            }return null;});
            a.get(10,TimeUnit.SECONDS);b.get(10,TimeUnit.SECONDS);
        }finally{actors.shutdownNow();}
    }
    public static void main(String[] args)throws Exception{
        Path p=Files.createTempDirectory("gba-instant-slots-");
        try{
            basic(Files.createDirectory(p.resolve("basic")));
            recovery(Files.createDirectory(p.resolve("recovery")));
            decodedRecovery(Files.createDirectory(p.resolve("decoded")));
            identity(Files.createDirectory(p.resolve("identity")));
            failedPublish(Files.createDirectory(p.resolve("failed")));
            specialPath(Files.createDirectory(p.resolve("paths")));
            concurrent(Files.createDirectory(p.resolve("concurrent")));
        }finally{
            try(Stream<Path> paths=Files.walk(p)){
                for(Path x:(Iterable<Path>)paths.sorted(Comparator.reverseOrder())::iterator)Files.delete(x);
            }
        }
        System.out.println("PASS three slots, SHA/version/hash, staged decoding and recovery, failed atomic publish and competing writers");
    }
}
