import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import org.mozilla.javascript.*;

public final class RhinoTilemapProbe {
    public static final class Bridge {
        private final Path stage,driver,out;
        private final byte[] rom;
        Bridge(String[] args) throws Exception {
            stage=Paths.get(args[0]);driver=Paths.get(args[1]);out=Paths.get(args[3]);
            rom=Files.readAllBytes(Paths.get(args[2]));
        }
        public boolean detached(){return true;}
        public boolean snekAssets(){return false;}
        public int size(){return rom.length;}
        public int octet(int i){return rom[i]&255;}
        public int half(int i){return octet(i)|(octet(i+1)<<8);}
        public long word(int i){return Integer.toUnsignedLong(half(i)|(half(i+2)<<16));}
        public String matchHalfwords(int mask,int val,int lo,int hi){
            if(lo<0||hi<lo||hi>rom.length-1||hi-lo>131072)throw new IllegalArgumentException("invalid halfword page");
            StringBuilder s=new StringBuilder("[");int count=0;
            for(int i=(lo+1)&~1;i<hi;i+=2)if((half(i)&mask)==val){if(count++>0)s.append(',');s.append(i);}
            return s.append(']').toString();
        }
        public String read(String n)throws Exception{
            if(!n.endsWith(".js")||!Paths.get(n).getFileName().toString().equals(n))throw new AssertionError(n);
            return new String(Files.readAllBytes(n.equals("recompiler.js")?driver:stage.resolve(n)),StandardCharsets.UTF_8);
        }
        public void write(String n,String s)throws Exception{
            if(!n.equals("NativeBgLayerLayout.java")&&!n.equals("report.json"))throw new AssertionError(n);
            Files.write(out.resolve(n),s.getBytes(StandardCharsets.UTF_8),StandardOpenOption.CREATE_NEW);
        }
    }
    public static void main(String[] args)throws Exception{
        Bridge bridge=new Bridge(args);Context cx=Context.enter();
        try{
            cx.setOptimizationLevel(-1);cx.setLanguageVersion(Context.VERSION_ES6);
            Scriptable scope=cx.initStandardObjects();
            ScriptableObject.putProperty(scope,"bridge",Context.javaToJS(bridge,scope));
            ScriptableObject.putProperty(scope,"blockLimit",128);
            cx.evaluateString(scope,bridge.read("node-shim.js"),"node-shim.js",1,null);
        }finally{Context.exit();}
    }
}
