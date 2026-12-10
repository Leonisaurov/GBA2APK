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
            String mas=new String(Files.readAllBytes(directory.resolve("maxmod-mas-pattern.js")),StandardCharsets.UTF_8)
                    .replaceAll("\\bconst\\b","let");
            cx.evaluateString(scope, "(function(){var module={exports:{}};" + mas +
                    "\nvar p=module.exports, b={length:1,readUInt8:function(){return 0;}};" +
                    "var direct=new p.PatternError(171,'synthetic');" +
                    "if(!(direct instanceof Error)||!(direct instanceof p.PatternError)||" +
                    "direct.constructor!==p.PatternError||direct.offset!==171||" +
                    "direct.message!=='MAS pattern +0xab: synthetic'||typeof direct.stack!=='string')throw Error('PatternError contract');" +
                    "try {p.parsePattern(b,0,1);}catch(e){" +
                    "if(!(e instanceof Error)||!(e instanceof p.PatternError)||e.offset!==1||" +
                    "e.message.indexOf('MAS pattern +0x1: truncated ')!==0)throw e;return;}" +
                    "throw Error('truncated pattern was accepted');})()", "maxmod-error-contract",1,null);
            System.out.println("PASS Rhino Maxmod native Error identity, message, stack, offset, and bounded parse failure");
        }finally{Context.exit();}
    }
}
