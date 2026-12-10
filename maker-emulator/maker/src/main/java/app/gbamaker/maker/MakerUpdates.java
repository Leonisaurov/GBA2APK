package app.gbamaker.maker;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import com.android.apksig.ApkVerifier;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.cert.X509Certificate;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Checks designated public Maker releases; never starts the Android installer. */
public final class MakerUpdates {
    private static final String PACKAGE = "app.gbamaker.maker";
    private static final String ASSET = "GBA2APK-Maker.apk";
    private static final String CHECKSUM = ASSET+".sha256";
    private static final String API = "https://api.github.com/repos/Leonisaurov/GBA2APK_b/releases";
    private static final String DOWNLOAD = "https://github.com/Leonisaurov/GBA2APK_b/releases/download/";
    private static final int APK_MAX = 48 * 1024 * 1024;
    private static final int JSON_MAX = 2 * 1024 * 1024;
    private static final int CHECKSUM_MAX = 512;
    private static final int PAGE_SIZE = 30, PAGE_MAX = 4;
    private static final Pattern VERSION = Pattern.compile("(0|[1-9][0-9]{0,8})[.](0|[1-9][0-9]{0,8})[.](0|[1-9][0-9]{0,8})");
    private static final Pattern GITHUB_SUM = Pattern.compile("sha256:([0-9a-fA-F]{64})");
    private static final Pattern SUM_FILE = Pattern.compile("([0-9a-fA-F]{64})(?:[ \t]+[*]?GBA2APK-Maker[.]apk)?(?:\\r?\\n)?");
    private static final Pattern CDN_PATH = Pattern.compile("/github-production-release-asset(?:-2e65be)?/[0-9]+/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

    private MakerUpdates() {}

    public static final class Release {
        public final String version, tag;
        public final long size;
        private final String expected;
        private final Blob apk, sum;
        private Release(String version, Blob apk, Blob sum){
            this.version=version; this.tag="maker-v"+version;
            this.apk=apk; this.sum=sum; size=apk.size; expected=apk.sha;
        }
    }

    private static final class Blob {
        final URI uri;
        final long size;
        final String sha;
        Blob(URI uri,long size,String sha){this.uri=uri;this.size=size;this.sha=sha;}
    }

    /** Worker thread. Null means no higher stable tag was found in a complete scan. */
    public static Release find(Context context) throws IOException {
        PackageInfo installed=installed(context);
        if(!validVersion(installed.versionName))throw new IOException("La versión local del Maker no se puede comparar");
        String bestVersion=null;
        JSONObject bestRow=null;
        Set<String> observed=new HashSet<>();
        for(int page=1;page<=PAGE_MAX;page++){
            URI address=URI.create(API+"?per_page="+PAGE_SIZE+"&page="+page);
            JSONArray releases;
            try{
                releases=new JSONArray(new String(small(address,false,JSON_MAX,-1),StandardCharsets.UTF_8));
            }catch(JSONException e){throw new IOException("Respuesta de Releases no válida",e);}
            if(releases.length()>PAGE_SIZE)throw new IOException("Página de Releases demasiado grande");
            try{
                for(int i=0;i<releases.length();i++){
                    JSONObject row=releases.getJSONObject(i);
                    Object rawTag=row.opt("tag_name");
                    if(!(rawTag instanceof String))continue;
                    String tag=(String)rawTag;
                    if(!tag.startsWith("maker-v") || !validVersion(tag.substring(7))
                            || !Boolean.FALSE.equals(row.opt("draft")) || !Boolean.FALSE.equals(row.opt("prerelease")))
                        continue;
                    String version=tag.substring(7);
                    if(compareVersions(version,installed.versionName)<=0)continue;
                    if(!observed.add(tag))throw new IOException("La lista de Releases cambió durante la consulta");
                    if(bestVersion!=null && compareVersions(version,bestVersion)<=0)continue;
                    bestVersion=version;
                    bestRow=row;
                }
            }catch(JSONException e){throw new IOException("Metadatos del Maker no válidos",e);}
            if(releases.length()<PAGE_SIZE){
                if(bestRow==null)return null;
                try{return readRelease(bestRow,bestVersion,"maker-v"+bestVersion);}
                catch(JSONException e){throw new IOException("Metadatos del Maker no válidos",e);}
            }
        }
        throw new IOException("No pude completar la revisión de Releases dentro del límite");
    }

    private static Release readRelease(JSONObject row,String version,String tag)throws IOException,JSONException{
        JSONArray assets=row.getJSONArray("assets");
        if(assets.length()>100)throw new IOException("Demasiados archivos en el Release del Maker");
        JSONObject apk=null,sum=null;
        for(int i=0;i<assets.length();i++){
            JSONObject a=assets.getJSONObject(i);
            if(ASSET.equals(a.opt("name"))){
                if(apk!=null)throw new IOException("El Release contiene APKs duplicadas");
                apk=a;
            }else if(CHECKSUM.equals(a.opt("name"))){
                if(sum!=null)throw new IOException("El Release contiene sumas duplicadas");
                sum=a;
            }
        }
        if(apk==null)throw new IOException("El Release del Maker no contiene "+ASSET);
        Blob apkInfo=blob(apk,tag,ASSET,APK_MAX);
        Blob checksum=null;
        if(apkInfo.sha==null){
            if(sum==null)throw new IOException("La actualización no publica suma SHA-256");
            checksum=blob(sum,tag,CHECKSUM,CHECKSUM_MAX);
        }
        return new Release(version,apkInfo,checksum);
    }

    private static Blob blob(JSONObject value,String tag,String filename,long cap)throws IOException{
        URI expected=assetUri(tag,filename);
        if(!"uploaded".equals(value.opt("state"))||!expected.toString().equals(value.opt("browser_download_url")))
            throw new IOException("Archivo de Release fuera del repositorio admitido");
        Object raw=value.opt("size");
        if(!(raw instanceof Integer)&&!(raw instanceof Long))throw new IOException("Tamaño de Release no válido");
        long size=((Number)raw).longValue();
        if(size<=0 || size>cap)throw new IOException("Tamaño de Release fuera del límite");
        Object digest=value.opt("digest");
        String sha=digest==null || digest==JSONObject.NULL?null:parseDigest(digest);
        return new Blob(expected,size,sha);
    }

    /** Worker thread, after the user's explicit update choice. Returns private trusted APK. */
    public static File prepare(Context context,Release release)throws IOException {
        if(release==null)throw new IOException("Falta seleccionar una actualización");
        assertNewerTag(installed(context),release);
        String digest=release.expected;
        if(digest==null){
            byte[] checksum=small(release.sum.uri,true,CHECKSUM_MAX,release.sum.size);
            if(release.sum.sha!=null && !MessageDigest.isEqual(decode(release.sum.sha),sha256().digest(checksum)))
                throw new IOException("La suma del Release no coincide con GitHub");
            digest=parseChecksum(new String(checksum,StandardCharsets.US_ASCII));
        }
        File parent=InstallArchiveProvider.directory(context);
        File exactParent=new File(context.getCacheDir().getCanonicalFile(),parent.getName());
        if(!exactParent.equals(parent.getCanonicalFile()))throw new IOException("Directorio privado no válido");
        Files.createDirectories(parent.toPath());
        Path part=Files.createTempFile(parent.toPath(),"unverified-update-",".part");
        Path finalApk=null;
        try{
            MessageDigest checked=sha256();
            long t=System.nanoTime();
            HttpsURLConnection remote=open(release.apk.uri,true,t,120);
            try(InputStream in=remote.getInputStream();FileOutputStream out=new FileOutputStream(part.toFile())){
                headerSize(remote,APK_MAX,release.apk.size);
                copy(in,out,checked,APK_MAX,release.apk.size,t,120);
                out.getFD().sync();
            }finally{remote.disconnect();}
            if(!MessageDigest.isEqual(checked.digest(),decode(digest)))
                throw new IOException("La actualización no coincide con su SHA-256");
            // Android's archive parser expects a .apk extension on some systems.
            // Inspect in a private subdirectory, which the single-file provider never serves.
            Path inspect=Files.createTempDirectory(context.getCacheDir().toPath(),"maker-update-check-");
            Path archive=inspect.resolve(ASSET);
            try{
                Files.move(part,archive,StandardCopyOption.ATOMIC_MOVE);
                validateArchive(context,archive.toFile(),release);
                finalApk=Files.createTempFile(parent.toPath(),"signed-update-",".apk");
                Files.move(archive,finalApk,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
            }finally{
                Files.deleteIfExists(archive);
                Files.deleteIfExists(inspect);
            }
            File verified=InstallArchiveProvider.find(context,finalApk.getFileName().toString());
            finalApk=null;
            return verified;
        }finally{
            Files.deleteIfExists(part);
            if(finalApk!=null)Files.deleteIfExists(finalApk);
        }
    }

    private static void validateArchive(Context context,File file,Release release)throws IOException{
        PackageInfo local=installed(context);
        assertNewerTag(local,release);
        PackageInfo apk=context.getPackageManager().getPackageArchiveInfo(file.getAbsolutePath(),0);
        if(apk==null || !PACKAGE.equals(apk.packageName))throw new IOException("La APK no es GBA2APK Maker");
        if(!release.version.equals(apk.versionName) || versionCode(apk)<=versionCode(local))
            throw new IOException("La APK no tiene una versión del Maker estrictamente más nueva");
        if(apk.applicationInfo==null || apk.applicationInfo.minSdkVersion>Build.VERSION.SDK_INT)
            throw new IOException("La actualización no es compatible con esta versión de Android");
        try{
            ApkVerifier.Result result=new ApkVerifier.Builder(file).setMinCheckedPlatformVersion(26).build().verify();
            if(!result.isVerified()||!result.isVerifiedUsingV2Scheme())
                throw new IOException("La firma de la APK no es válida");
            Set<String> target=new HashSet<>();
            for(X509Certificate cert:result.getSignerCertificates())target.add(hex(sha256().digest(cert.getEncoded())));
            Set<String> have=installedSigners(local);
            if(have.isEmpty() || !have.equals(target))
                throw new IOException("La actualización no tiene el mismo certificado que tu Maker");
        }catch(IOException e){throw e;}
        catch(Exception e){throw new IOException("No pude verificar la firma de la actualización",e);}
    }

    private static void assertNewerTag(PackageInfo local,Release release)throws IOException{
        if(!validVersion(local.versionName)||compareVersions(release.version,local.versionName)<=0)
            throw new IOException("La versión publicada ya no es más nueva");
    }
    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo x){
        return Build.VERSION.SDK_INT>=28?x.getLongVersionCode():x.versionCode;
    }
    @SuppressWarnings("deprecation")
    private static PackageInfo installed(Context context)throws IOException{
        if(!PACKAGE.equals(context.getPackageName()))throw new IOException("Paquete local no admitido");
        try{
            PackageInfo result=context.getPackageManager().getPackageInfo(PACKAGE,
                    Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES);
            if(result==null||!PACKAGE.equals(result.packageName))throw new IOException("No pude comprobar el Maker instalado");
            return result;
        }catch(PackageManager.NameNotFoundException e){throw new IOException("No pude comprobar el Maker instalado",e);}
    }
    @SuppressWarnings("deprecation")
    private static Set<String> installedSigners(PackageInfo info)throws IOException{
        Signature[] s=Build.VERSION.SDK_INT>=28?
                (info.signingInfo==null?null:info.signingInfo.getApkContentsSigners()):info.signatures;
        Set<String> r=new HashSet<>();
        if(s!=null)for(Signature x:s)r.add(hex(sha256().digest(x.toByteArray())));
        return r;
    }

    private static byte[] small(URI trusted,boolean redirects,int cap,long exact)throws IOException{
        long start=System.nanoTime();
        HttpsURLConnection conn=open(trusted,redirects,start,45);
        try(InputStream in=conn.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
            headerSize(conn,cap,exact);
            copy(in,out,null,cap,exact,start,45);
            return out.toByteArray();
        }finally{conn.disconnect();}
    }

    // Initial URIs are constructed only from constants + validated tag numbers.
    private static HttpsURLConnection open(URI start,boolean redirects,long began,int seconds)throws IOException{
        URI current=start;
        for(int i=0;i<=2;i++){
            beforeDeadline(began,seconds);
            HttpsURLConnection c=(HttpsURLConnection)current.toURL().openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(12000);c.setReadTimeout(15000);
            c.setUseCaches(false);
            c.setRequestProperty("User-Agent","GBA2APK-Maker");
            c.setRequestProperty("Accept-Encoding","identity");
            if(!redirects){
                c.setRequestProperty("Accept","application/vnd.github+json");
                c.setRequestProperty("X-GitHub-Api-Version","2022-11-28");
            }
            try{
                int status=c.getResponseCode();
                if(status==200)return c;
                if(redirects && i<2 && (status==301 || status==302 || status==303 || status==307 || status==308))
                    current=trustedRedirect(current,c.getHeaderField("Location"));
                else throw new IOException("GitHub no entregó la actualización (HTTP "+status+")");
            }catch(IOException|RuntimeException e){
                c.disconnect();
                throw e;
            }
            c.disconnect();
        }
        throw new IOException("Demasiadas redirecciones de descarga");
    }

    static URI trustedRedirect(URI old,String location)throws IOException{
        if(location==null || location.length()>8192)throw new IOException("Redirección de descarga no válida");
        try{
            URI where=new URI(location);
            if(!"https".equals(where.getScheme()) || where.getRawUserInfo()!=null || where.getPort()!=-1
                    || where.getRawFragment()!=null || !where.toString().equals(where.normalize().toString()))
                throw new IOException("Redirección fuera de GitHub Releases");
            String host=where.getHost(),raw=where.getRawPath(), query=where.getRawQuery();
            if(!"release-assets.githubusercontent.com".equals(host) && !"objects.githubusercontent.com".equals(host))
                throw new IOException("Redirección fuera del almacén de GitHub Releases");
            if(raw==null || !CDN_PATH.matcher(raw).matches() || query==null || query.isEmpty())
                throw new IOException("Ruta de redirección no admitida");
            // Do not allow a second CDN link to switch to a different asset ID.
            if(!"github.com".equals(old.getHost()) && !raw.equals(old.getRawPath()))
                throw new IOException("GitHub intentó cambiar el archivo redirigido");
            return where;
        }catch(URISyntaxException e){throw new IOException("Redirección de descarga no válida",e);}
    }

    static URI assetUri(String tag,String name)throws IOException{
        if(tag==null || !tag.startsWith("maker-v") || !validVersion(tag.substring(7))
                || (!ASSET.equals(name) && !CHECKSUM.equals(name)))
            throw new IOException("Nombre de Release o archivo fuera de la política");
        return URI.create(DOWNLOAD+tag+"/"+name);
    }

    private static void headerSize(HttpsURLConnection c,long cap,long exact)throws IOException{
        String encoding=c.getHeaderField("Content-Encoding");
        if(encoding!=null && !"identity".equalsIgnoreCase(encoding))throw new IOException("Codificación de descarga no admitida");
        long announced=c.getContentLengthLong();
        if(announced>cap || (announced>=0 && exact>=0 && announced!=exact))
            throw new IOException("Longitud de descarga inesperada");
    }

    static long copy(InputStream in,OutputStream out,MessageDigest sha,long max,long exact,long start,int seconds)throws IOException{
        byte[] buffer=new byte[65536];
        long count=0, limit=exact>=0?Math.min(max,exact):max;
        for(;;){
            beforeDeadline(start,seconds);
            int n=in.read(buffer);
            if(n<0)break;
            if(n==0)throw new IOException("Descarga interrumpida");
            if(n>limit-count)throw new IOException("Descarga mayor de lo esperado");
            out.write(buffer,0,n);
            if(sha!=null)sha.update(buffer,0,n);
            count+=n;
        }
        if(count==0 || (exact>=0&&count!=exact))throw new IOException("Descarga incompleta");
        return count;
    }

    private static void beforeDeadline(long start,int seconds)throws IOException{
        if(System.nanoTime()-start>TimeUnit.SECONDS.toNanos(seconds))throw new IOException("GitHub tardó demasiado");
    }

    static boolean validVersion(String s){return s!=null&&VERSION.matcher(s).matches();}
    static int compareVersions(String left,String right){
        Matcher a=VERSION.matcher(left),b=VERSION.matcher(right);
        if(!a.matches()||!b.matches())throw new IllegalArgumentException("Versión del Maker no válida");
        for(int i=1;i<=3;i++){
            int c=Integer.compare(Integer.parseInt(a.group(i)),Integer.parseInt(b.group(i)));
            if(c!=0)return c;
        }
        return 0;
    }
    static String parseDigest(Object value)throws IOException{
        if(!(value instanceof String))throw new IOException("Suma SHA-256 no válida en GitHub");
        Matcher sum=GITHUB_SUM.matcher((String)value);
        if(!sum.matches())throw new IOException("Suma SHA-256 no válida en GitHub");
        return sum.group(1).toLowerCase(Locale.ROOT);
    }
    static String parseChecksum(String value)throws IOException{
        Matcher sum=SUM_FILE.matcher(value);
        if(!sum.matches())throw new IOException("El archivo de suma no identifica la APK del Maker");
        return sum.group(1).toLowerCase(Locale.ROOT);
    }
    static MessageDigest sha256()throws IOException{
        try{return MessageDigest.getInstance("SHA-256");}
        catch(NoSuchAlgorithmException e){throw new IOException("SHA-256 no disponible",e);}
    }
    private static byte[] decode(String h){
        byte[] bytes=new byte[32];
        for(int i=0;i<bytes.length;i++)bytes[i]=(byte)Integer.parseInt(h.substring(i*2,i*2+2),16);
        return bytes;
    }
    private static String hex(byte[] d){
        final String digits="0123456789abcdef";
        StringBuilder b=new StringBuilder(d.length*2);
        for(byte v:d){int x=v&255;b.append(digits.charAt(x>>>4));b.append(digits.charAt(x&15));}
        return b.toString();
    }
}
