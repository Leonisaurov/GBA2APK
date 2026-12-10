package com.gba2apk.factory;

import java.io.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.*;
import java.security.*;
import java.security.cert.X509Certificate;
import org.mozilla.javascript.*;
import org.eclipse.jdt.core.compiler.batch.BatchCompiler;
import com.android.tools.r8.*;
import com.android.apksig.ApkSigner;

/** Same portable conversion engine for Android and the JVM test. */
public final class Factory {
    private static final long MAX_ROM=32L*1024*1024;
    private static final String SNEK_V11="953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140";
    private static final String PCM_NAME="pcm-[0-9a-f]{8}-[01]\\.wav";
    private static final String PLACEHOLDER="com.gba2apk.install.g0000000000000000";
    private static final String[] GAME={"Game.java","FragmentedThumbCode.java","GamePlayback.java","TouchKeys.java","MainActivity.java","TimedDma.java","CpuCheckpoint.java","AffineLineLatch.java",
        "LinkConnection.java","TcpLink.java","BluetoothLink.java","MultiplayerSerial.java","WiredLinkSockets.java","UsbIpLink.java","UsbIpDiagnostic.java","UsbLinkMenu.java","LinkMailbox.java","MultiplayerSession.java","LinkAttempt.java","LanDiscovery.java","LanDiscoveryPolicy.java"};
    public interface Progress { void report(String stage); }
    public interface Preflight {
        void verify(Path classes,List<Path> dex,Path resources,byte[] rom,Progress p) throws Exception;
    }
    static Object newGame(ClassLoader loader,byte[] rom,Path resources)throws Exception{
        Class<?> game=Class.forName("com.gba2apk.game.Game",true,loader);
        Class<?> audio=Class.forName("com.gba2apk.game.Game$AudioResources",true,loader);
        Object source=java.lang.reflect.Proxy.newProxyInstance(loader,new Class<?>[]{audio},
            new java.lang.reflect.InvocationHandler(){
                @Override public Object invoke(Object proxy,java.lang.reflect.Method method,Object[] args)throws IOException{
                    if(!method.getName().equals("open")||args==null||args.length!=1||!(args[0] instanceof String)||
                            !((String)args[0]).matches(PCM_NAME))throw new IOException("Recurso no permitido");
                    return Files.newInputStream(resources.resolve((String)args[0]));
                }
            });
        return game.getConstructor(byte[].class,audio).newInstance(rom,source);
    }
    static void testFrames(ClassLoader loader,byte[] rom,Path resources,Progress p)throws Exception{
        Class<?> game=Class.forName("com.gba2apk.game.Game",true,loader);
        Object running=newGame(loader,rom,resources);
        java.lang.reflect.Method step=game.getMethod("stepFrame",int.class);
        try{
            for(int round=0;round<8;round++)step.invoke(running,700000);
        }catch(java.lang.reflect.InvocationTargetException e){
            Throwable cause=e.getCause();
            throw new IOException("La prueba de arranque se detuvo: "+cause.getMessage(),cause);
        }
        p.report("Prueba corta: 8 cuadros de código Java generado.");
    }

    static byte[] bytes(InputStream input, long max) throws IOException{
        try(InputStream in=input;ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] b=new byte[16384];int n;
            while((n=in.read(b))!=-1){if(out.size()+n>max)throw new IOException("El archivo supera el límite");out.write(b,0,n);}
            return out.toByteArray();
        }
    }
    static String sha256(byte[] bytes){
        try {
            byte[] out=MessageDigest.getInstance("SHA-256").digest(bytes);
            StringBuilder s=new StringBuilder();
            for(byte b:out){s.append(Character.forDigit((b>>4)&15,16));s.append(Character.forDigit(b&15,16));}
            return s.toString();
        }catch(NoSuchAlgorithmException e){throw new AssertionError(e);}
    }
    public static final class Bridge {
        private final byte[] rom;
        private final Path input,out;
        private final Progress progress;
        private final String digest;
        private final boolean detached,diagnosticProfile;
        private int pcmExports;
        private long pcmSamples;
        Bridge(byte[] r,Path i,Path o,String d,Progress p,boolean detach,boolean diagnostic){
            rom=r;input=i;out=o;digest=d;progress=p;detached=detach;diagnosticProfile=diagnostic;
        }
        public boolean detached(){return detached;}
        public boolean snekAssets(){return detached&&diagnosticProfile&&digest.equals(SNEK_V11);}
        public int octet(int i){return rom[i]&255;}
        public int erasedTailStart(){
            int i=rom.length;
            while(i>0xc0&&rom[i-1]==(byte)255)i--;
            return i;
        }
        public int indexOfAscii(String s){
            byte[] token=s.getBytes(StandardCharsets.US_ASCII);
            if(token.length==0||token.length>32)throw new IllegalArgumentException("Marcador no válido");
            outer:for(int i=0;i<=rom.length-token.length;i++){
                for(int j=0;j<token.length;j++)if(rom[i+j]!=token[j])continue outer;
                return i;
            }
            return -1;
        }
        public String matchWords(long value,int start,int end)throws IOException{
            return matchMaskedWords(0xffffffffL,value,start,end);
        }
        public String matchMaskedWords(long mask,long value,int start,int end)throws IOException{
            if((mask&~0xffffffffL)!=0||(value&~mask)!=0)throw new IOException("Máscara inválida");
            if(start<0||end<start||end>rom.length-3||(start&3)!=0)throw new IOException("Búsqueda fuera de ROM");
            StringBuilder found=new StringBuilder("[");
            int matches=0;
            for(int i=start;i<end;i+=4)if((word(i)&mask)==value){
                if(++matches>524288)throw new IOException("Demasiadas coincidencias de palabras");
                if(matches>1)found.append(',');
                found.append(i);
            }
            return found.append(']').toString();
        }
        public String matchHalfwords(int mask,int value,int start,int end)throws IOException{
            if(start<0||end<start||end>rom.length-1)throw new IOException("Búsqueda fuera de ROM");
            StringBuilder found=new StringBuilder("[");
            int matches=0;
            for(int i=(start+1)&~1;i<end;i+=2)if((half(i)&mask)==value){
                if(++matches>524288)throw new IOException("Demasiadas coincidencias de instrucciones");
                if(matches>1)found.append(',');
                found.append(i);
            }
            return found.append(']').toString();
        }
        public void writePcmWav(String name,int start,int count,int rate)throws IOException{
            if(!detached||!name.matches(PCM_NAME)||start<0xc0||count<=0||count>rom.length-start||
                rate<1||rate>16777216||++pcmExports>64||(pcmSamples+=count)>32L*1024*1024)
                throw new IOException("Recurso PCM fuera de límites");
            try(DataOutputStream outStream=new DataOutputStream(new BufferedOutputStream(
                    Files.newOutputStream(out.resolve(name),StandardOpenOption.CREATE_NEW)))){
                outStream.writeBytes("RIFF");le32(outStream,36+2*count);outStream.writeBytes("WAVEfmt ");
                le32(outStream,16);le16(outStream,1);le16(outStream,1);
                le32(outStream,rate);le32(outStream,rate*2);le16(outStream,2);le16(outStream,16);
                outStream.writeBytes("data");le32(outStream,2*count);
                for(int i=0;i<count;i++)le16(outStream,rom[start+i]*128);
            }
        }
        private static void le32(DataOutputStream stream,int n)throws IOException{stream.writeInt(Integer.reverseBytes(n));}
        private static void le16(DataOutputStream stream,int n)throws IOException{stream.writeShort(Short.reverseBytes((short)n));}
        public int size(){return rom.length;}
        public long word(int i){return Integer.toUnsignedLong(half(i)|(half(i+2)<<16));}
        public int half(int i){return (rom[i]&255)|((rom[i+1]&255)<<8);}
        public String pointerWords(int start,int end) throws IOException{
            if(start<0||end<start||end>(rom.length&~3)||(start&3)!=0||
                    (end&3)!=0||end-start>131072)throw new IOException("Búsqueda de punteros fuera de ROM");
            final int base=0x08000000, limit=base+rom.length;
            StringBuilder out=new StringBuilder("[");
            int count=0;
            for(int i=start;i<end;i+=4){
                int value=half(i)|(half(i+2)<<16);
                if(value<base||value>=limit||(value&3)==2)continue;
                if(++count>1)out.append(',');
                out.append(value);
            }
            return out.append(']').toString();
        }
        public String ascii(int a,int b){return new String(rom,a,b-a,StandardCharsets.US_ASCII);}
        public String sha256(){return digest;}
        public String read(String name) throws IOException{
            return CompilerFiles.read(input,name);
        }
        public void write(String name,String data) throws IOException{
            CompilerFiles.write(out,name,data,detached);
        }
        public void log(String s){progress.report(s);}
    }
    static void extract(InputStream assets,Path folder)throws IOException{
        CompilerFiles.extract(assets,folder);
    }
    static void emit(Bridge bridge,Path inputs,int budget)throws IOException{
        Context cx=Context.enter();
        try{
            cx.setOptimizationLevel(-1);cx.setLanguageVersion(Context.VERSION_ES6);
            cx.setClassShutter(new ClassShutter(){public boolean visibleToScripts(String n){
                return n.equals(Bridge.class.getName())||n.equals("java.lang.String")||n.equals("java.lang.Number");
            }});
            Scriptable scope=cx.initSafeStandardObjects();
            ScriptableObject.putProperty(scope,"bridge",Context.javaToJS(bridge,scope));
            ScriptableObject.putProperty(scope,"blockLimit",budget);
            try(Reader script=Files.newBufferedReader(inputs.resolve("node-shim.js"),StandardCharsets.UTF_8)){
                cx.evaluateReader(scope,script,"bundled-recompiler",1,null);
            }
        }finally{Context.exit();}
    }
    private static void files(Path p,String suffix,List<Path> out)throws IOException{
        try(DirectoryStream<Path> all=Files.newDirectoryStream(p)){
            for(Path x:all){
                if(Files.isDirectory(x,LinkOption.NOFOLLOW_LINKS))files(x,suffix,out);
                else if(Files.isRegularFile(x,LinkOption.NOFOLLOW_LINKS)&&x.getFileName().toString().endsWith(suffix))out.add(x);
            }
        }
    }
    private static byte[] manifest(byte[] template, String name)throws IOException{
        byte[] copy=template.clone();int n=0;
        for(java.nio.charset.Charset enc:new java.nio.charset.Charset[]{StandardCharsets.UTF_8,StandardCharsets.UTF_16LE}){
            byte[] from=PLACEHOLDER.getBytes(enc),to=name.getBytes(enc);
            for(int i=0;i<=copy.length-from.length;i++){
                int k=0;while(k<from.length&&from[k]==copy[i+k])k++;
                if(k==from.length){System.arraycopy(to,0,copy,i,to.length);n++;i+=from.length-1;}
            }
        }
        if(n!=1)throw new IOException("La plantilla del paquete no es válida: "+n);
        return copy;
    }
    private static void put(ZipOutputStream zip,String name,byte[] data)throws IOException{
        ZipEntry entry=new ZipEntry(name);entry.setTime(0);zip.putNextEntry(entry);zip.write(data);zip.closeEntry();
    }
    private static void safeDelete(Path p)throws IOException{
        if(Files.isDirectory(p,LinkOption.NOFOLLOW_LINKS))try(DirectoryStream<Path> entries=Files.newDirectoryStream(p)){for(Path x:entries)safeDelete(x);}
        Files.deleteIfExists(p);
    }
    /**
     * Output of ahead-of-time translation in a private, temporary workspace.
     * The handoff owns only generated sources/resources and Android build inputs.
     */
    public static final class PreparedGame implements AutoCloseable {
        private final Path temp,android,generated;
        private final String pkg;
        private boolean closed,building;
        private PreparedGame(Path temp,Path android,Path generated,String pkg){
            this.temp=temp;this.android=android;this.generated=generated;this.pkg=pkg;
        }
        @Override public synchronized void close()throws IOException{
            if(building)throw new IOException("La traducción preparada se está compilando");
            closed=true;
            safeDelete(temp);
        }
    }

    private static byte[] readRom(InputStream romIn,int budget)throws IOException{
        if(budget<100||budget>100000)throw new IllegalArgumentException("Límite de bloques: 100–100000");
        byte[] rom=bytes(romIn,MAX_ROM);
        if(rom.length<192||(rom[3]&15)!=10||(rom[3]&0xe0)!=0xe0)
            throw new IOException("Se esperaba una ROM GBA con entrada ARM");
        return rom;
    }

    public static PreparedGame prepare(InputStream romIn,InputStream compilerAssets,byte[] profile,
            File workRoot,int budget,Progress p)throws IOException{
        PreparedGame prepared=null;
        try(InputStream assets=compilerAssets;InputStream input=romIn){
            prepared=translate(readRom(borrowed(input),budget),borrowed(assets),profile,workRoot,budget,true,p);
        }catch(IOException|RuntimeException|Error failure){
            if(prepared!=null)try{prepared.close();}catch(IOException cleanup){failure.addSuppressed(cleanup);}
            throw failure;
        }
        return prepared;
    }

    // The orchestration owns the streams even if validation fails before extraction.
    private static InputStream borrowed(InputStream stream){
        return new FilterInputStream(stream){@Override public void close(){}};
    }

    private static PreparedGame translate(byte[] rom,InputStream compilerAssets,byte[] profile,
            File workRoot,int budget,boolean detached,Progress p)throws IOException{
        String digest=sha256(rom),pkg="com.gba2apk.install.g"+digest.substring(0,16);
        Path temp=Files.createTempDirectory(workRoot.toPath(),"gba-translation-");
        boolean handedOff=false;
        try{
            Path in=Files.createDirectory(temp.resolve("translator")),
                 generated=Files.createDirectory(temp.resolve("generated")),
                 android=Files.createDirectory(temp.resolve("android"));
            extract(compilerAssets,in);
            CompilerFiles.configureProfile(in,profile);
            p.report(profile==null?"Traducción general, sin perfil manual.":"Usando el perfil de diagnóstico seleccionado.");
            p.report("Traduciendo ARM/Thumb a Java…");
            emit(new Bridge(rom,in,generated,digest,p,detached,profile!=null),in,budget);
            if(!Files.isRegularFile(generated.resolve("Program.java")))throw new IOException("El traductor no produjo Program.java");
            for(String g:GAME)Files.move(in.resolve(g),android.resolve(g));
            for(String name:new String[]{"android.jar","ChildManifest.xml"})
                Files.move(in.resolve(name),android.resolve(name));
            safeDelete(in); // no translator scripts or profile survive the handoff
            p.report("Traducción terminada. Código y recursos listos para Android.");
            PreparedGame game=new PreparedGame(temp,android,generated,pkg);
            handedOff=true;
            return game;
        }finally{if(!handedOff)safeDelete(temp);}
    }

    /** Compile and sign a prepared game. No cartridge or translation input. */
    public static String buildPrepared(PreparedGame game,File signed,PrivateKey key,
            X509Certificate cert,Progress p,Preflight validator)throws Exception{
        if(validator==null)throw new IOException("La salida sin ROM requiere una prueba de arranque");
        return build(game,signed,key,cert,p,validator,null);
    }

    public static String convert(InputStream romIn,InputStream compilerAssets,byte[] profile,File workRoot,
            File signed,PrivateKey key,X509Certificate cert,int budget,boolean detached,Progress p,Preflight validator)throws Exception{
        if(detached){
            try(PreparedGame game=prepare(romIn,compilerAssets,profile,workRoot,budget,p)){
                return buildPrepared(game,signed,key,cert,p,validator);
            }
        }
        // Historical diagnostic route: intentionally not part of buildPrepared.
        try(InputStream assets=compilerAssets;InputStream input=romIn){
            byte[] rom=readRom(borrowed(input),budget);
            try(PreparedGame game=translate(rom,borrowed(assets),profile,workRoot,budget,false,p)){
                return build(game,signed,key,cert,p,validator,rom);
            }
        }
    }

    private static String build(PreparedGame game,File signed,PrivateKey key,X509Certificate cert,
            Progress p,Preflight validator,byte[] diagnosticRom)throws Exception{
        synchronized(game){
            if(game.closed)throw new IOException("La traducción preparada ya está cerrada");
            if(game.building)throw new IOException("La traducción preparada se está compilando");
            game.building=true;
            try{
                Path temp=Files.createTempDirectory(game.temp,"android-build-");
                try{return assemble(game,temp,signed,key,cert,p,validator,diagnosticRom);}
                finally{safeDelete(temp);}
            }finally{game.building=false;}
        }
    }

    private static String assemble(PreparedGame game,Path temp,File signed,PrivateKey key,X509Certificate cert,
            Progress p,Preflight validator,byte[] diagnosticRom)throws Exception{
        Path in=game.android,java=game.generated,classes=Files.createDirectory(temp.resolve("classes")),
             dex=Files.createDirectory(temp.resolve("dex"));
        boolean detached=diagnosticRom==null;
        List<Path> generated=new ArrayList<>();files(java,".java",generated);Collections.sort(generated);
        List<String> args=new ArrayList<>(Arrays.asList("-proc:none","-source","1.8","-target","1.8","-encoding","UTF-8",
            "-d",classes.toString(),"-bootclasspath",in.resolve("android.jar").toString(),"-nowarn"));
        for(String g:GAME)args.add(in.resolve(g).toString());
        for(Path x:generated)args.add(x.toString());
        p.report("Compilando las clases Java…");
        StringWriter diag=new StringWriter();PrintWriter log=new PrintWriter(diag);
        if(!BatchCompiler.compile(args.toArray(new String[0]),log,log,null))throw new IOException("Error Java: "+diag.toString());
        List<Path> classFiles=new ArrayList<>();files(classes,".class",classFiles);Collections.sort(classFiles);
        p.report("Generando bytecode DEX…");
        ExecutorService dexWorkers=Executors.newFixedThreadPool(2);
        try{
            D8.run(D8Command.builder().addProgramFiles(classFiles).setDisableDesugaring(true).setMinApiLevel(26)
                .setOutput(dex,OutputMode.DexIndexed).build(),dexWorkers);
        } finally{dexWorkers.shutdownNow();}
        List<Path> ds=new ArrayList<>();files(dex,".dex",ds);Collections.sort(ds);
        if(ds.isEmpty())throw new IOException("D8 no produjo DEX");
        if(validator!=null){
            p.report("Probando el juego generado antes de firmar…");
            validator.verify(classes,ds,java,detached?new byte[0]:diagnosticRom,p);
        }
        Path apk=temp.resolve("unsigned.apk");
        p.report("Empaquetando y firmando el APK…");
        try(ZipOutputStream zip=new ZipOutputStream(Files.newOutputStream(apk))){
            put(zip,"AndroidManifest.xml",manifest(Files.readAllBytes(in.resolve("ChildManifest.xml")),game.pkg));
            if(!detached)put(zip,"assets/rom.gba",diagnosticRom);
            else {
                List<Path> resources=new ArrayList<>();
                try(DirectoryStream<Path> entries=Files.newDirectoryStream(java,"*.wav")){
                    for(Path resource:entries)resources.add(resource);
                }
                Collections.sort(resources);
                for(Path resource:resources){
                    String name=resource.getFileName().toString();
                    if(!name.matches(PCM_NAME))throw new IOException("Salida PCM inválida");
                    put(zip,"assets/"+name,Files.readAllBytes(resource));
                }
            }
            for(Path d:ds)put(zip,d.getFileName().toString(),Files.readAllBytes(d));
        }
        File built=temp.resolve("signed.apk").toFile();
        ApkSigner.SignerConfig signer=new ApkSigner.SignerConfig.Builder("GBA2APK",key,Collections.singletonList(cert)).build();
        new ApkSigner.Builder(Collections.singletonList(signer)).setMinSdkVersion(26).setV1SigningEnabled(false)
            .setV2SigningEnabled(true).setV3SigningEnabled(false).setInputApk(apk.toFile()).setOutputApk(built).build().sign();
        Files.copy(built.toPath(),signed.toPath(),StandardCopyOption.REPLACE_EXISTING);
        return game.pkg;
    }
}
