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
    private static final String FIRERED_REV1="729041b940afe031302d630fdbe57c0c145f3f7b6d9b8eca5e98678d0ca4d059";
    private static final String SNEK_V11="953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140";
    private static final String PCM_NAME="pcm-[0-9a-f]{8}-[01]\\.wav";
    private static final String PLACEHOLDER="com.gba2apk.install.g0000000000000000";
    private static final String[] GAME={"Game.java","TouchKeys.java","MainActivity.java"};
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
        private final boolean detached;
        private int pcmExports;
        private long pcmSamples;
        Bridge(byte[] r,Path i,Path o,String d,Progress p,boolean detach){
            rom=r;input=i;out=o;digest=d;progress=p;detached=detach;
        }
        public boolean detached(){return detached;}
        public boolean snekAssets(){return detached&&digest.equals(SNEK_V11);}
        public int octet(int i){return rom[i]&255;}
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
        public String pointerWords() throws IOException{
            final int base=0x08000000, end=base+rom.length;
            StringBuilder out=new StringBuilder("[");
            BitSet seen=new BitSet(rom.length);
            int count=0;
            for(int i=0;i+4<=rom.length;i+=4){
                int value=half(i)|(half(i+2)<<16);
                if(value<base||value>=end||(value&3)==2||seen.get(value-base))continue;
                if(++count>524288)throw new IOException("La ROM contiene demasiados punteros candidatos");
                if(count>1)out.append(',');
                out.append(value);seen.set(value-base);
            }
            return out.append(']').toString();
        }
        public String ascii(int a,int b){return new String(rom,a,b-a,StandardCharsets.US_ASCII);}
        public String sha256(){return digest;}
        public String read(String name) throws IOException{
            if(!Arrays.asList("arm.js","recompiler.js","java_backend.js","profile.json","exec_seeds.json","iwram_relocs.json",
                    "pcm-lowering.js","find-pcm-loaders.js","video-lowering.js","halfword-candidates.js",
                    "irq-table-lowering.js","crt-resource-audit.js","copied-interworking-proof.js","record-cursor-lowering.js","mono-glyph-lowering.js","local-arm-dispatch.js","bios-visual-lowering.js","snek-pcm.txt","snek-video.txt").contains(name))
                throw new FileNotFoundException(name);
            return new String(Files.readAllBytes(input.resolve(name)),StandardCharsets.UTF_8);
        }
        public void write(String name,String data) throws IOException{
            if(!name.equals("Program.java")&&!name.matches("JavaBlock[0-9]+\\.java")&&
                    !(detached&&name.matches("Native(Pcm|Video|CrtData|RecordCursor|MonoGlyph|LocalArmDispatch|BiosVisual)\\.java")))throw new IOException("Salida inválida del compilador");
            Files.write(out.resolve(name),data.getBytes(StandardCharsets.UTF_8),StandardOpenOption.CREATE_NEW);
        }
        public void log(String s){progress.report(s);}
    }
    static void extract(InputStream assets,Path folder)throws IOException{
        try(ZipInputStream in=new ZipInputStream(new BufferedInputStream(assets))){
            ZipEntry e;int files=0;long total=0;
            while((e=in.getNextEntry())!=null){
                if(e.isDirectory())continue;
                String name=e.getName();
                if(!name.matches("[A-Za-z0-9_.-]+")||name.equals(".")||name.equals("..")||++files>32)
                    throw new IOException("Recursos de compilación inválidos");
                try(OutputStream out=Files.newOutputStream(folder.resolve(name),StandardOpenOption.CREATE_NEW)){
                    byte[] buf=new byte[16384];int n;
                    while((n=in.read(buf))!=-1){total+=n;if(total>80L*1024*1024)throw new IOException("Recursos demasiado grandes");out.write(buf,0,n);}
                }
            }
        }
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
                if(Files.isDirectory(x))files(x,suffix,out);
                else if(x.getFileName().toString().endsWith(suffix))out.add(x);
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
        if(Files.isDirectory(p))try(DirectoryStream<Path> entries=Files.newDirectoryStream(p)){for(Path x:entries)safeDelete(x);}
        Files.deleteIfExists(p);
    }
    // Require both cartridge revision and the observed instruction prefix.
    // The optional user-supplied profile still takes precedence.
    static boolean matchesFireRedRev1(byte[] r) {
        if (r.length!=16*1024*1024 || r[0xac]!='B' || r[0xad]!='P'
                || r[0xae]!='R' || r[0xaf]!='E' || r[0xbc]!=1) return false;
        final String prefix="0133a0e3023c83e2002093e5b810d3e100004fe10f402de90000a0e3b800c3e1";
        for (int i=0;i<prefix.length()/2;i++)
            if ((r[0x248+i]&255)!=Integer.parseInt(prefix.substring(i*2,i*2+2),16)) return false;
        return true;
    }
    public static String convert(InputStream romIn,InputStream compilerAssets,byte[] profile,File workRoot,
            File signed,PrivateKey key,X509Certificate cert,int budget,boolean detached,Progress p,Preflight validator)throws Exception{
        if(budget<100||budget>100000)throw new IllegalArgumentException("Límite de bloques: 100–100000");
        byte[] rom=bytes(romIn,MAX_ROM);
        if(rom.length<192||(rom[3]&15)!=10||(rom[3]&0xe0)!=0xe0)
            throw new IOException("Se esperaba una ROM GBA con entrada ARM");
        String digest=sha256(rom), pkg="com.gba2apk.install.g"+digest.substring(0,16);
        Path temp=Files.createTempDirectory(workRoot.toPath(),"gba-build-");
        try{
            Path in=Files.createDirectory(temp.resolve("in")),java=Files.createDirectory(temp.resolve("generated")),
                 classes=Files.createDirectory(temp.resolve("classes")),dex=Files.createDirectory(temp.resolve("dex"));
            extract(compilerAssets,in);
            if(profile!=null)Files.write(in.resolve("profile.json"),profile);
            else if(Files.isRegularFile(in.resolve("profile-"+digest+".json"))){
                Files.copy(in.resolve("profile-"+digest+".json"),in.resolve("profile.json"),StandardCopyOption.REPLACE_EXISTING);
                if(digest.equals(FIRERED_REV1)){
                    budget=Math.max(budget,72000);
                    p.report("Perfil específico de FireRed Rev 1; presupuesto ampliado.");
                }
            }
            else if(!detached&&matchesFireRedRev1(rom)&&Files.isRegularFile(in.resolve("profile-firered.json"))){
                Files.copy(in.resolve("profile-firered.json"),in.resolve("profile.json"),StandardCopyOption.REPLACE_EXISTING);
                p.report("Aplicando perfil FireRed Rev 1 (BPRE).");
            }

            p.report("Traduciendo ARM/Thumb a Java…");
            emit(new Bridge(rom,in,java,digest,p,detached),in,budget);
            if(!Files.isRegularFile(java.resolve("Program.java")))throw new IOException("El compilador no produjo Program.java");
            List<Path> generated=new ArrayList<>();files(java,".java",generated);
            List<String> args=new ArrayList<>(Arrays.asList("-proc:none","-source","1.8","-target","1.8","-encoding","UTF-8",
                "-d",classes.toString(),"-bootclasspath",in.resolve("android.jar").toString(),"-nowarn"));
            for(String g:GAME)args.add(in.resolve(g).toString());
            for(Path x:generated)args.add(x.toString());
            p.report("Compilando las clases Java…");
            StringWriter diag=new StringWriter();PrintWriter log=new PrintWriter(diag);
            if(!BatchCompiler.compile(args.toArray(new String[0]),log,log,null))throw new IOException("Error Java: "+diag.toString());
            List<Path> classFiles=new ArrayList<>();files(classes,".class",classFiles);
            p.report("Generando bytecode DEX…");
            ExecutorService dexWorkers=Executors.newFixedThreadPool(2);
            try{
                D8.run(D8Command.builder().addProgramFiles(classFiles).setDisableDesugaring(true).setMinApiLevel(26)
                    .setOutput(dex,OutputMode.DexIndexed).build(),dexWorkers);
            } finally{dexWorkers.shutdownNow();}
            List<Path> ds=new ArrayList<>();files(dex,".dex",ds);Collections.sort(ds);
            if(ds.isEmpty())throw new IOException("D8 no produjo DEX");
            if(detached&&validator==null)throw new IOException("La salida sin ROM requiere una prueba de arranque");
            if(validator!=null){
                p.report("Probando el juego generado antes de firmar…");
                validator.verify(classes,ds,java,detached?new byte[0]:rom,p);
            }
            Path apk=temp.resolve("unsigned.apk");
            p.report("Empaquetando y firmando el APK…");
            try(ZipOutputStream zip=new ZipOutputStream(Files.newOutputStream(apk))){
                put(zip,"AndroidManifest.xml",manifest(Files.readAllBytes(in.resolve("ChildManifest.xml")),pkg));
                if(!detached)put(zip,"assets/rom.gba",rom);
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
            return pkg;
        }finally{safeDelete(temp);}
    }
}
