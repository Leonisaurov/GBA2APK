package com.gba2apk.factory;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.stream.Stream;

public final class CompilerFilesTest {
    interface Attempt { void run()throws IOException; }
    private static void reject(Attempt a)throws IOException{
        try{a.run();}
        catch(IOException expected){return;}
        throw new AssertionError("se aceptó un acceso fuera del contrato");
    }
    public static void main(String[] args)throws Exception{
        Path inputs=Paths.get(args[0]),generated=Paths.get(args[1]),out=Paths.get(args[2]);
        Files.createDirectories(out);
        try(Stream<Path> files=Files.list(inputs)){
            for(Path p:(Iterable<Path>)files::iterator){
                String name=p.getFileName().toString();
                if(name.equals("node-shim.js"))continue;
                if(!CompilerFiles.read(inputs,name).equals(new String(Files.readAllBytes(p),StandardCharsets.UTF_8)))
                    throw new AssertionError("lectura distinta: "+name);
            }
        }
        try(Stream<Path> files=Files.walk(generated)){
            for(Path p:(Iterable<Path>)files.filter(Files::isRegularFile)::iterator){
                String name=p.getFileName().toString(),source=new String(Files.readAllBytes(p),StandardCharsets.UTF_8);
                Path dir=out.resolve(p.getParent().getFileName());Files.createDirectories(dir);
                CompilerFiles.write(dir,name,source,true);
                reject(()->CompilerFiles.write(dir,name,source,true));
            }
        }
        reject(()->CompilerFiles.read(inputs,"../local-thumb-dispatch.js"));
        reject(()->CompilerFiles.read(inputs,"node-shim.js"));
        reject(()->CompilerFiles.write(out,"NativeLocalThumbDispatch.java","",false));
        reject(()->CompilerFiles.write(out,"NativeUnexpected.java","",true));
        reject(()->CompilerFiles.write(out,"../Program.java","",true));
        if(!Files.isRegularFile(out.resolve("thumb-local-7/NativeLocalThumbDispatch.java")))
            throw new AssertionError("faltó la clase del despacho Thumb");
        System.out.println("PASS contrato Java de entradas y salidas de Fábrica");
    }
}
