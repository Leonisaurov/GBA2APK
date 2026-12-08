package com.gba2apk.factory;

import java.io.IOException;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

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
        Path nativeContracts=Files.createDirectory(out.resolve("native-contracts"));
        for(String model:new String[]{"ArmNulText","RamMixerPcm","ScriptRecords","ScriptSpecialVars","ScriptSpecialCall","ThumbEnumTables","VramTiles","WindowBorderTiles","WorldLayout"}){
            String name="Native"+model+".java",source="// "+model+"\n";
            reject(()->CompilerFiles.write(nativeContracts,name,source,false));
            CompilerFiles.write(nativeContracts,name,source,true);
            if(!new String(Files.readAllBytes(nativeContracts.resolve(name)),StandardCharsets.UTF_8).equals(source))
                throw new AssertionError("salida nativa distinta: "+name);
            reject(()->CompilerFiles.write(nativeContracts,name,source,true));
        }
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
        // The Factory producer includes all core .java files. It must be
        // able to unpack this runtime dependency without exposing it to JS.
        Path runtime=Files.createDirectory(out.resolve("runtime-source"));
        byte[] core="package com.gba2apk.game; final class FragmentedThumbCode {}\n".getBytes(StandardCharsets.UTF_8);
        Files.write(runtime.resolve("FragmentedThumbCode.java"),core);
        Path extracted=Files.createDirectory(out.resolve("runtime-extracted"));
        CompilerFiles.extract(new ByteArrayInputStream(zip(runtime,null)),extracted);
        if(!java.util.Arrays.equals(core,Files.readAllBytes(extracted.resolve("FragmentedThumbCode.java"))))
            throw new AssertionError("faltó la clase de código Thumb fragmentado del paquete");
        reject(()->CompilerFiles.read(extracted,"FragmentedThumbCode.java"));
        reject(()->CompilerFiles.extract(new ByteArrayInputStream(zip(null,"FragmentedThumbCodeExtra.java")),extracted));
        Path unpacked=Files.createDirectory(out.resolve("unpacked"));
        byte[] full=zip(inputs,null);
        CompilerFiles.extract(new ByteArrayInputStream(full),unpacked);
        try(Stream<Path> unpackedFiles=Files.list(unpacked)){
            if(unpackedFiles.count()<=32)throw new AssertionError("no ejercitó el límite anterior");
        }
        if(!Files.isRegularFile(unpacked.resolve("node-shim.js"))||
           !Files.isRegularFile(unpacked.resolve("menu-text-lowering.js"))||
           !Files.isRegularFile(unpacked.resolve("menu-option-rows.js")))
            throw new AssertionError("faltaron módulos del paquete");
        reject(()->CompilerFiles.extract(new ByteArrayInputStream(full),unpacked));
        reject(()->CompilerFiles.extract(new ByteArrayInputStream(zip(null,"../Program.java")),unpacked));
        reject(()->CompilerFiles.extract(new ByteArrayInputStream(zip(null,"profile-special.json")),unpacked));
        System.out.println("PASS extrae el paquete completo con lista exacta y rechaza rutas ajenas");
        System.out.println("PASS perfil general vacío incluso junto a un diagnóstico; perfil manual explícito");
        System.out.println("PASS contrato Java de entradas y salidas de Fábrica");
    }
    private static byte[] zip(Path source,String unknown)throws IOException{
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        try(ZipOutputStream z=new ZipOutputStream(bytes)){
            if(source!=null)try(Stream<Path> files=Files.list(source)){
                for(Path p:(Iterable<Path>)files::iterator){
                    z.putNextEntry(new ZipEntry(p.getFileName().toString()));
                    z.write(Files.readAllBytes(p));z.closeEntry();
                }
            }
            if(unknown!=null){z.putNextEntry(new ZipEntry(unknown));z.write(0);z.closeEntry();}
        }
        return bytes.toByteArray();
    }
}
