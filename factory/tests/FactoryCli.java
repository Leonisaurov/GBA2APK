package com.gba2apk.factory;
import java.io.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.HashMap;
import java.util.Map;

public final class FactoryCli {
    public static void main(String[] a)throws Exception{
        java.util.Locale locale=java.util.Locale.getDefault();
        java.util.ResourceBundle.getBundle("org.eclipse.jdt.internal.compiler.batch.messages",
          locale, FactoryCli.class.getClassLoader());
        System.out.println("ECJ resource bundle: "+locale);
        boolean detached="1".equals(System.getenv("GBA2APK_FACTORY_DETACHED"));
        String emit=System.getenv("GBA2APK_FACTORY_EMIT_ONLY");
        if(emit!=null){
            java.nio.file.Path base=Files.createDirectories(Paths.get(emit));
            java.nio.file.Path in=Files.createDirectory(base.resolve("in")), out=Files.createDirectory(base.resolve("out"));
            byte[] rom=Files.readAllBytes(Paths.get(a[0]));
            String sha=Factory.sha256(rom);
            Factory.extract(new FileInputStream(a[1]),in);
            String tools=System.getenv("GBA2APK_COMPARE_TOOLS");
            if(tools!=null)for(String name:new String[]{"recompiler.js","arm.js","java_backend.js","node-shim.js"}){
                java.nio.file.Path override=Paths.get(tools,name);
                if(Files.isRegularFile(override))Files.copy(override,in.resolve(name),java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            }
            String selected=System.getenv("GBA2APK_COMPARE_PROFILE");
            java.nio.file.Path p=selected==null?in.resolve("profile-"+sha+".json"):Paths.get(selected);
            if(Files.isRegularFile(p))Files.copy(p,in.resolve("profile.json"),java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            int limit=Integer.parseInt(System.getenv().getOrDefault("RECOMP_BLOCKS","6000"));
            Factory.emit(new Factory.Bridge(rom,in,out,sha,System.out::println,detached),in,limit);
            return;
        }

        char[] password="android".toCharArray();
        KeyStore ks=KeyStore.getInstance("PKCS12");
        try(InputStream stream=new FileInputStream(a[2])){ks.load(stream,password);}
        String alias=ks.aliases().nextElement();
        System.out.println(Factory.convert(new FileInputStream(a[0]),new FileInputStream(a[1]),
          a.length>4?Files.readAllBytes(new File(a[4]).toPath()):null,
          new File(System.getProperty("java.io.tmpdir")),new File(a[3]),(PrivateKey)ks.getKey(alias,password),
          (X509Certificate)ks.getCertificate(alias),6000,detached,System.out::println,
          (classes,dex,resources,rom,progress)->{
              try(java.net.URLClassLoader loader=new java.net.URLClassLoader(
                  new java.net.URL[]{classes.toUri().toURL()},null)){
                  Factory.testFrames(loader,rom,resources,progress);
                  String replay=System.getenv("GBA2APK_FACTORY_REPLAY");
                  if(replay!=null)verifyReplay(loader,rom,resources,replay);
              }
          }));
    }
    // Runs the exact ECJ-compiled game classes about to be packaged as DEX.
    // The replay stays outside the compiler assets and Android app.
    private static void verifyReplay(ClassLoader loader,byte[] rom,java.nio.file.Path resources,String replay)throws Exception{
        Map<Integer,Integer> inputs=new HashMap<>(), expected=new HashMap<>();
        int end=0;
        for(String s:Files.readAllLines(Paths.get(replay),java.nio.charset.StandardCharsets.US_ASCII)){
            if(s.isEmpty()||s.startsWith("#"))continue;
            String[] pair=s.substring(1).split(":",-1);
            int frame=Integer.parseInt(pair[0]), value=(int)Long.parseLong(pair[1],16);
            if(s.charAt(0)=='K')inputs.put(frame,value);
            else if(s.charAt(0)=='F'){expected.put(frame,value);end=Math.max(frame,end);}
            else throw new IOException("Replay: se esperaba K o F");
        }
        if(end<1||end>12000)throw new IOException("Replay: no hay cuadro de control o excede el máximo");
        Class<?> game=Class.forName("com.gba2apk.game.Game",true,loader);
        Object g=Factory.newGame(loader,rom,resources);
        String inputSave=System.getenv("GBA2APK_FACTORY_REPLAY_INPUT_SAVE");
        if(inputSave!=null)game.getMethod("loadSave",byte[].class).invoke(g,
          (Object)Files.readAllBytes(Paths.get(inputSave)));
        java.lang.reflect.Method step=game.getMethod("stepFrame",int.class),keys=game.getMethod("keys",int.class),
            pixels=game.getMethod("pixels");
        for(int i=0;i<end;i++){
            Integer k=inputs.get(i);
            if(k!=null)keys.invoke(g,k.intValue());
            step.invoke(g,700000);
            Integer picture=expected.get(i+1);
            if(picture!=null){
                int seen=java.util.Arrays.hashCode((int[])pixels.invoke(g));
                if(seen!=picture)throw new IOException("Cuadro "+(i+1)+" diferente en código ECJ: "+Integer.toHexString(seen));
                System.out.println("PASS cuadro "+(i+1)+" del juego compilado con ECJ");
            }
        }
        String outputSave=System.getenv("GBA2APK_FACTORY_REPLAY_OUTPUT_SAVE");
        if(outputSave!=null)Files.write(Paths.get(outputSave),(byte[])game.getMethod("save").invoke(g));
    }
}
