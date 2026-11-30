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
        Path automatic=Files.createDirectory(out.resolve("automatic"));
        byte[] diagnostic="{\"seeds\":[\"0x08000501\"],\"relocations\":[],\"observed\":[\"0x08001001\"]}".getBytes(StandardCharsets.UTF_8);
        Files.write(automatic.resolve("profile.json"),diagnostic);
        Files.write(automatic.resolve("profile-0000000000000000000000000000000000000000000000000000000000000000.json"),diagnostic);
        CompilerFiles.configureProfile(automatic,null);
        String empty="{\"seeds\":[],\"relocations\":[]}\n";
        if(!CompilerFiles.read(automatic,"profile.json").equals(empty))
            throw new AssertionError("la selección automática leyó un perfil");
        CompilerFiles.configureProfile(automatic,diagnostic);
        if(!java.util.Arrays.equals(Files.readAllBytes(automatic.resolve("profile.json")),diagnostic))
            throw new AssertionError("no usó el perfil explícito");
        CompilerFiles.configureProfile(automatic,null);
        if(!CompilerFiles.read(automatic,"profile.json").equals(empty))
            throw new AssertionError("quedaron datos del diagnóstico al quitar el perfil");
        System.out.println("PASS perfil general vacío incluso junto a un diagnóstico; perfil manual explícito");
        System.out.println("PASS contrato Java de entradas y salidas de Fábrica");
    }
}
