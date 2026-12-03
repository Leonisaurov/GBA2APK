import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.lang.management.*;
import org.mozilla.javascript.*;
public class RhinoArmBench {
  public static class Bridge {
    final byte[] rom; final Path stage; final String mode; int pages,maxSpan,items; String result; int writes;
    Bridge(Path dir,Path file,String m)throws Exception{stage=dir;rom=Files.readAllBytes(file);mode=m;}
    public boolean detached(){return true;} public boolean snekAssets(){return false;}
    public int size(){return rom.length;}
    public int octet(int i){return rom[i]&255;}
    public int half(int i){return octet(i)|(octet(i+1)<<8);}
    public long word(int i){return Integer.toUnsignedLong(half(i)|(half(i+2)<<16));}
    public String matchMaskedWords(long mask,long value,int start,int end)throws Exception{
      if((mask&~0xffffffffL)!=0||(value&~mask)!=0||start<0||end<start||end>rom.length-3||(start&3)!=0)
        throw new IllegalArgumentException("invalid search");
      maxSpan=Math.max(maxSpan,end-start);pages++;
      if(end-start>131072)throw new IllegalArgumentException("unbounded page");
      StringBuilder found=new StringBuilder("["); int n=0;
      for(int i=start;i<end;i+=4)if((word(i)&mask)==value){if(++n>1)found.append(',');found.append(i);}
      items+=n;return found.append(']').toString();
    }
    public String matchHalfwords(int mask,int val,int start,int end){
      StringBuilder found=new StringBuilder("[");int n=0;
      for(int i=(start+1)&~1;i<end;i+=2)if((half(i)&mask)==val){if(++n>1)found.append(',');found.append(i);}
      return found.append(']').toString();
    }
    public String pointerWords(int a,int b){
      if(a<0||b<a||b>(rom.length&~3)||(a&3)!=0||(b&3)!=0||b-a>131072)
        throw new IllegalArgumentException("invalid pointer page");
      StringBuilder out=new StringBuilder("[");int count=0;
      for(int i=a;i<b;i+=4){long v=word(i);if(v<0x08000000||v>=0x08000000+rom.length||(v&3)==2)continue;
        if(++count>1)out.append(',');out.append(v);}
      return out.append(']').toString();
    }
    public int indexOfAscii(String s){return -1;}
    public int erasedTailStart(){return rom.length;}
    public String ascii(int a,int b){return new String(rom,a,b-a,StandardCharsets.US_ASCII);}
    public String sha256()throws Exception{
      StringBuilder out=new StringBuilder();
      for(byte b:MessageDigest.getInstance("SHA-256").digest(rom))out.append(String.format("%02x",b&255));
      return out.toString();
    }
    public void log(String s){}
    public String read(String name)throws Exception {
      if(name.equals("recompiler.js")&&!mode.equals("ordinary"))
        return "var r=require('fs').readFileSync('rom.gba'),p=require('./local-arm-dispatch').findBoundedSwitches(r);require('fs').writeFileSync('Program.java',JSON.stringify({n:p.length,why:p.unavailable||null,sites:p.map(function(x){return [x.site,!!x.alternate]})}));";
      String text=new String(Files.readAllBytes(stage.resolve(name)),StandardCharsets.UTF_8);
      if(mode.equals("ordinary")&&name.equals("local-arm-dispatch.js"))
        return text+"\nexports.findBoundedSwitches=function(){throw Error('experimental bounded scan ran by default')};\n";
      return text;
    }
    public void write(String n,String s){writes++;if(n.equals("Program.java"))result=s;}
  }
  public static void main(String[] a)throws Exception{
    Path stage=Paths.get(a[0]); Bridge bridge=new Bridge(stage,Paths.get(a[1]),a[2]);
    Context cx=Context.enter();
    try{
      cx.setOptimizationLevel(-1);cx.setLanguageVersion(Context.VERSION_ES6);
      Scriptable scope=cx.initStandardObjects();ScriptableObject.putProperty(scope,"bridge",Context.javaToJS(bridge,scope));
      ScriptableObject.putProperty(scope,"blockLimit",128);
      String shim=new String(Files.readAllBytes(stage.resolve("node-shim.js")),StandardCharsets.UTF_8);
      for(MemoryPoolMXBean p:ManagementFactory.getMemoryPoolMXBeans())p.resetPeakUsage();
      long now=System.nanoTime();
      cx.evaluateString(scope,shim,"node-shim.js",1,null);
      if(bridge.maxSpan>131072||bridge.pages<1)throw new AssertionError("no bounded scan observed");
      if(bridge.result==null)throw new AssertionError("no result");
      if(!a[2].equals("ordinary")&&!bridge.result.equals(a[3]))throw new AssertionError(bridge.result+" != "+a[3]);
      long heap=0;for(MemoryPoolMXBean p:ManagementFactory.getMemoryPoolMXBeans())
        if(p.getType()==MemoryType.HEAP)heap+=p.getPeakUsage().getUsed();
      System.out.printf("%s %s pages=%d max-span=%d hits=%d elapsed=%.3f s sum-peak-heap=%d KiB%n",a[2],
        a[2].equals("ordinary")?"emitted "+bridge.writes+" files":bridge.result,bridge.pages,bridge.maxSpan,bridge.items,(System.nanoTime()-now)/1e9,heap/1024);
      Path proc=Paths.get("/proc/self/status");
      if(Files.isReadable(proc))
        for(String line:Files.readAllLines(proc))if(line.startsWith("VmHWM:"))System.out.println(line);
    }finally{Context.exit();}
  }
}
