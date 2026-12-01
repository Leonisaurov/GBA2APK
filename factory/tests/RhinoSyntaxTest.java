package com.gba2apk.factory;

import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.Scriptable;

/** Parses the exact staged trusted compiler using the factory's Rhino mode. */
public final class RhinoSyntaxTest {
    public static void main(String[] args)throws Exception{
        Path directory=Paths.get(args[0]);
        Context cx=Context.enter();
        try{
            cx.setOptimizationLevel(-1);
            cx.setLanguageVersion(Context.VERSION_ES6);
            Scriptable scope=cx.initStandardObjects();
            int count=0;
            try(DirectoryStream<Path> entries=Files.newDirectoryStream(directory,"*.js")){
                for(Path file:entries){
                    String name=file.getFileName().toString();
                    String source=new String(Files.readAllBytes(file),StandardCharsets.UTF_8);
                    if(name.equals("node-shim.js"))cx.compileString(source,name,1,null);
                    else {
                        // Match node-shim portable(), preserving original line numbering.
                        source=source.replaceFirst("^#![^\\n]*\\n","\n").replaceAll("\\bconst\\b","let");
                        cx.compileFunction(scope,"function module(){\n"+source+"\n}",name,0,null);
                    }
                    count++;
                }
            }
            if(count<2)throw new AssertionError("missing staged compiler sources");
            System.out.println("PASS Rhino parses "+count+" lowered compiler scripts");
        }finally{Context.exit();}
    }
}
