import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import org.mozilla.javascript.*;
public class RhinoLz77Compiler {
  public static class Bridge {
    final byte[] rom; final Path stage,out;
    Bridge(Path dir,Path file,Path output)throws Exception{stage=dir;rom=Files.readAllBytes(file);out=output;}
    public boolean detached(){return true;} public boolean snekAssets(){return false;}
    public int size(){return rom.length;}
    public int octet(int i){return rom[i]&255;}
    public int half(int i){return octet(i)|(octet(i+1)<<8);}
    public long word(int i){return Integer.toUnsignedLong(half(i)|(half(i+2)<<16));}
    public String matchMaskedWords(long mask,long value,int start,int end)throws Exception{
      if((mask&~0xffffffffL)!=0||(value&~mask)!=0||start<0||end<start||end>rom.length-3||(start&3)!=0)
        throw new IllegalArgumentException("invalid search");
      if(end-start>131072)throw new IllegalArgumentException("unbounded page");
      StringBuilder found=new StringBuilder("["); int n=0;
      for(int i=start;i<end;i+=4)if((word(i)&mask)==value){if(++n>1)found.append(',');found.append(i);}
      return found.append(']').toString();
    }
    public String matchHalfwords(int mask,int val,int start,int end){
      StringBuilder found=new StringBuilder("[");int n=0;
      for(int i=(start+1)&~1;i<end;i+=2)if((half(i)&mask)==val){if(++n>1)found.append(',');found.append(i);}
      return found.append(']').toString();
    }
    public String pointerWords(int a,int b){
      StringBuilder found=new StringBuilder("[");int n=0;
      for(int i=a;i<b;i+=4){
        long v=word(i);if(v<0x08000000||v>=0x08000000+rom.length||(v&3)==2)continue;
        if(n++>0)found.append(',');found.append(v);
      }
      return found.append(']').toString();
    }
    public int indexOfAscii(String s){
      byte[] needle=s.getBytes(StandardCharsets.US_ASCII);
      outer:for(int a=0;a+needle.length<=rom.length;a++){
        for(int i=0;i<needle.length;i++)if(needle[i]!=rom[a+i])continue outer;
        return a;
      }
      return -1;
    }
    public int erasedTailStart(){return rom.length;}
    public String ascii(int a,int b){return new String(rom,a,b-a,StandardCharsets.US_ASCII);}
    public String sha256()throws Exception{
      StringBuilder out=new StringBuilder();
      for(byte b:MessageDigest.getInstance("SHA-256").digest(rom))out.append(String.format("%02x",b&255));
      return out.toString();
    }
    public void log(String s){}
    public String read(String n)throws Exception {
      if(!Paths.get(n).getFileName().toString().equals(n))throw new AssertionError(n);
      return new String(Files.readAllBytes(stage.resolve(n)),StandardCharsets.UTF_8);
    }
    public void write(String n,String s)throws Exception {
      if(!n.matches("[A-Za-z0-9]+[.]java"))throw new AssertionError(n);
      Files.write(out.resolve(n),s.getBytes(StandardCharsets.UTF_8),StandardOpenOption.CREATE_NEW);
    }
  }
  public static void main(String[] args)throws Exception {
    Path stage=Paths.get(args[0]); Bridge bridge=new Bridge(stage,Paths.get(args[1]),Paths.get(args[2]));
    Context cx=Context.enter();
    try {
      cx.setOptimizationLevel(-1);cx.setLanguageVersion(Context.VERSION_ES6);
      Scriptable scope=cx.initStandardObjects();
      ScriptableObject.putProperty(scope,"bridge",Context.javaToJS(bridge,scope));
      ScriptableObject.putProperty(scope,"blockLimit",180);
      cx.evaluateString(scope,bridge.read("node-shim.js"),"node-shim.js",1,null);
    }finally{Context.exit();}
  }
}
