package com.gba2apk.factory;

import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** Runs the packaged bootstrap against the real Java/Rhino bridge. */
public final class FactoryRhinoPagingProbe {
    private static final int PAGE=131072, BASE=0x08000000;

    public static void main(String[] args)throws Exception{
        Path input=Files.createDirectories(Paths.get(args[1],"input"));
        Path output=Files.createDirectories(Paths.get(args[1],"output"));
        try(ZipFile bundle=new ZipFile(args[0])){
            ZipEntry shim=bundle.getEntry("node-shim.js");
            if(shim==null)throw new AssertionError("missing factory bootstrap");
            try(InputStream source=bundle.getInputStream(shim)){
                Files.copy(source,input.resolve("node-shim.js"),StandardCopyOption.REPLACE_EXISTING);
            }
        }
        byte[] rom=new byte[2*PAGE+11];
        ByteBuffer data=ByteBuffer.wrap(rom).order(ByteOrder.LITTLE_ENDIAN);
        data.putInt(PAGE-4,BASE+4).putInt(PAGE,BASE+5);
        data.putInt(PAGE+4,BASE+4).putInt(PAGE+8,BASE+6);
        data.putInt(2*PAGE,BASE+12);
        data.putShort(2*PAGE+4,(short)0xabcd).putShort(PAGE-6,(short)0xabcd);
        String probe=
            "var fs=require('fs'),r=fs.readFileSync('rom.gba');\n"+
            "function list(xs){var i=xs[Symbol.iterator](),a=[];"+
            "for(var n=0;n<16;n++){var s=i.next();if(s.done)return a.join(',');"+
            "a.push(s.value);}throw Error('paging probe did not terminate');}\n"+
            "var w=r.matchWords(0x08000004,0,r.length-3),tests=[];\n"+
            "console.error('Rhino paging probe: word traversal');tests.push(list(w),list(w));\n"+
            "console.error('Rhino paging probe: word limit');"+
            "tests.push(r.matchWords(0x08000004,0,r.length-3,2).length);"+
            "tests.push(r.matchWords(0x08000004,0,r.length-3,1).length);\n"+
            "console.error('Rhino paging probe: halfword traversal');"+
            "tests.push(list(r.matchHalfwords(65535,0xabcd,1,r.length-1)));\n"+
            "console.error('Rhino paging probe: pointer traversal');tests.push(list(r.gbaPointerWords()));\n"+
            "tests.push(r.readInt8("+ (2*PAGE+4) +"),r.readInt16LE("+ (2*PAGE+4) +"));\n"+
            "fs.writeFileSync('Program.java',tests.join('|'));\n";
        Files.write(input.resolve("recompiler.js"),probe.getBytes(StandardCharsets.UTF_8));
        Factory.emit(new Factory.Bridge(rom,input,output,"",System.out::println,true,false),input,20);
        String actual=new String(Files.readAllBytes(output.resolve("Program.java")),StandardCharsets.UTF_8);
        String words=(PAGE-4)+","+(PAGE+4);
        String expected=words+"|"+words+"|2|0|"+(PAGE-6)+","+(PAGE*2+4)+"|"+
            (BASE+4)+","+(BASE+5)+","+(BASE+12)+"|-51|-21555";
        if(!actual.equals(expected))throw new AssertionError("factory paging: "+actual+" != "+expected);
        System.out.println("PASS real Rhino/Java bridge: paged word, halfword and pointer scans and signed reads");
    }
}
