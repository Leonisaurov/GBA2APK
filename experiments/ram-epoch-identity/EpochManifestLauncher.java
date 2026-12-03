import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.SecureRandom;
import java.util.Arrays;

/** Both synthetic programs share a one-off in-process signer, not its bytes on disk. */
public final class EpochManifestLauncher {
    public static void main(String[] args)throws Exception{
        byte[] key=new byte[32];new SecureRandom().nextBytes(key);
        Path envelope=Paths.get(args[2]);
        try{
            for(int i=0;i<2;i++){
                URL classes=Paths.get(args[i]).toUri().toURL();
                try(URLClassLoader loader=new URLClassLoader(new URL[]{classes},null)){
                    Class<?> probe=Class.forName("com.gba2apk.game.EpochManifestProbe",true,loader);
                    probe.getMethod("run",int.class,byte[].class,Path.class)
                       .invoke(null,i==0?120:63,key,envelope);
                }
            }
        }finally{Arrays.fill(key,(byte)0);}
    }
}
