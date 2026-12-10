package app.gbamaker.maker;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Enumeration;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

public final class PackageIdTest {
    static final String CUSTOM="app.gbamaker.game.mexico_demo.art";
    static final String LABEL="Latín 🦊 中文";
    static int checks;
    static void yes(boolean cond,String name){checks++;if(!cond)throw new AssertionError(name);}
    interface Work{void run()throws IOException;}
    static void deny(Work w,String why)throws IOException{
        checks++;try{w.run();}catch(IOException e){return;}
        throw new AssertionError(why);
    }
    static int u(byte[] b,int p){return (b[p]&255)|(b[p+1]&255)<<8;}
    static int i(byte[] b,int p){return u(b,p)|(u(b,p+2)<<16);}
    static void set(byte[] b,int p,int v){for(int j=0;j<4;j++)b[p+j]=(byte)(v>>>(j*8));}
    static byte[] data(InputStream in)throws IOException{
        ByteArrayOutputStream d=new ByteArrayOutputStream();byte[] buf=new byte[8192];int n;
        while((n=in.read(buf))>=0)d.write(buf,0,n);return d.toByteArray();
    }
    static byte[] original(Path apk)throws IOException{
        try(ZipFile f=new ZipFile(apk.toFile());InputStream in=f.getInputStream(f.getEntry("AndroidManifest.xml"))){return data(in);}
    }
    static void apk(Path before,Path after,byte[] xml)throws IOException{
        try(ZipFile in=new ZipFile(before.toFile());ZipOutputStream out=new ZipOutputStream(Files.newOutputStream(after))){
            Enumeration<? extends ZipEntry> e=in.entries();
            while(e.hasMoreElements()){
                ZipEntry entry=e.nextElement();String name=entry.getName();
                out.putNextEntry(new ZipEntry(name));
                try(InputStream content=in.getInputStream(entry)){
                    out.write(name.equals("AndroidManifest.xml")?xml:data(content));
                }
                out.closeEntry();
            }
        }
    }
    static byte[] utf8(byte[] orig)throws IOException{
        int oldSize=i(orig,12),count=i(orig,16),strings=i(orig,28),start=8;
        yes(u(orig,start)==1&&i(orig,20)==0&&(i(orig,24)&256)==0,"start with unstyled AAPT2 UTF-16");
        int[] refs=new int[count];
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        for(int n=0;n<count;n++){
            int p=start+strings+i(orig,start+28+4*n),units=u(orig,p);
            yes(units<32768,"test includes short strings only");
            byte[] content=new String(orig,p+2,units*2,StandardCharsets.UTF_16LE).getBytes(StandardCharsets.UTF_8);
            refs[n]=out.size();
            if(units>=128)out.write(128|(units>>>8));out.write(units&255);
            if(content.length>=128)out.write(128|(content.length>>>8));out.write(content.length&255);
            out.write(content);out.write(0);
        }
        while((out.size()&3)!=0)out.write(0);
        int newSize=strings+out.size();
        byte[] result=new byte[orig.length+newSize-oldSize];
        System.arraycopy(orig,0,result,0,start+strings);
        System.arraycopy(out.toByteArray(),0,result,start+strings,out.size());
        System.arraycopy(orig,start+oldSize,result,start+newSize,orig.length-start-oldSize);
        set(result,4,result.length);set(result,12,newSize);set(result,24,0x100);
        for(int j=0;j<count;j++)set(result,start+28+4*j,refs[j]);
        return result;
    }
    static String aapt(String binary,Path apk,String... options)throws Exception{
        java.util.List<String> cmd=new java.util.ArrayList<>();
        cmd.add(binary);cmd.addAll(Arrays.asList(options));cmd.add(apk.toString());
        Process p=new ProcessBuilder(cmd).redirectErrorStream(true).start();
        String out=new String(data(p.getInputStream()),StandardCharsets.UTF_8);
        yes(p.waitFor()==0,"aapt2 "+cmd+" "+out);
        return out;
    }
    public static void main(String[] args)throws Exception{
        if(args.length<3)throw new IllegalArgumentException("aapt2 path, output folder, AAPT2 fixture APK(s)");
        Path out=Paths.get(args[1]);Files.createDirectories(out);
        String defaultGenerated=PackageId.forDigest(new byte[32]);
        yes(defaultGenerated.equals(PackageId.TEMPLATE),"SHA package unchanged");
        String oldStyle=PackageId.forDigest(new byte[]{1,2,3,4,5,6,7,8,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0});
        yes(oldStyle.equals("app.gbamaker.game.g0102030405060708"),"digest prefix");
        deny(()->PackageId.validateId("com.android.settings"),"external namespace");
        deny(()->PackageId.validateId(PackageId.PREFIX+"1val"),"segment must start with letter");
        deny(()->PackageId.validateId(PackageId.PREFIX+"foo..bar"),"empty segment");
        deny(()->PackageId.validateLabel("hola\u202E mundo"),"bidi overrides");
        deny(()->PackageId.validateLabel(" \t "),"only invisible text");
        deny(()->PackageId.validateLabel("bad\uD800"),"invalid surrogate");
        for(int t=2;t<args.length;t++){
            Path before=Paths.get(args[t]);
            byte[] source=original(before),untouched=source.clone();
            for(int mode=0;mode<2;mode++){
                byte[] variant=mode==0?source:utf8(source);
                byte[] view=PackageId.replace(variant,CUSTOM,LABEL);
                yes(Arrays.equals(PackageId.replace(variant,PackageId.TEMPLATE),variant),"same keys and label bytes unchanged");
                Path branded=out.resolve("custom-"+t+"-"+mode+".apk");
                apk(before,branded,view);
                String dump=aapt(args[0],branded,"dump","badging");
                yes(dump.contains("package: name='"+CUSTOM+"'"),"real badging id");
                yes((dump.contains("application-label:'"+LABEL+"'")||dump.contains("application: label='"+LABEL+"'")),"real badging label "+dump);
                Path clean=out.resolve("default-"+t+"-"+mode+".apk");
                apk(before,clean,PackageId.replace(variant,oldStyle));
                dump=aapt(args[0],clean,"dump","badging");
                yes(dump.contains("package: name='"+oldStyle+"'")&&(dump.contains("application-label:'Juego GBA'")||dump.contains("application: label='Juego GBA'")),"old API badging");
                deny(()->PackageId.replace(view,oldStyle),"cannot rewrite already branded input");
                byte[] trimmed=Arrays.copyOf(variant,variant.length-1);
                deny(()->PackageId.replace(trimmed,CUSTOM,LABEL),"truncated tree");
                byte[] malformed=variant.clone();set(malformed,16,Integer.MAX_VALUE);
                deny(()->PackageId.replace(malformed,CUSTOM,LABEL),"invalid string count");
                if(before.getFileName().toString().startsWith("typed")){
                    String xml=aapt(args[0],branded,"dump","xmltree","--file","AndroidManifest.xml");
                    yes(xml.contains("Pó🦊友")&&xml.contains("android:label(0x01010001)=\"Juego GBA\""),"shared activity label and unrelated metadata untouched");
                }
            }
            yes(Arrays.equals(source,untouched),"parser never mutates caller bytes");
        }
        System.out.println("PASS branded binary XML: "+checks+" checks");
    }
}
