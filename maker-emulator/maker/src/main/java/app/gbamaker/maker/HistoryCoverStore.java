package app.gbamaker.maker;

import java.io.*;
import java.nio.channels.Channels;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/** Only normalized PNG + credits, in an app-private directory; history keeps a random reference. */
final class HistoryCoverStore {
    private static final int MAGIC=0x47424331, MAX_CREDITS=16*1024;
    private static final Pattern ID=Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
    private static final String SUFFIX=".art";
    // Internal provenance for locally selected artwork. It is not a license or
    // an attribution assertion, and must not be emitted into a generated APK.
    private static final String LOCAL="gbaa:local-image:v1";
    private final Path root;

    static final class Cover {
        final byte[] png;
        final String credits;
        Cover(byte[] png,String credits){this.png=png;this.credits=credits;}
        static Cover local(byte[] png){return new Cover(png,LOCAL);}
    }

    HistoryCoverStore(Path root){this.root=root;}

    static boolean isLocal(String credits){return LOCAL.equals(credits);}
    static String apkCredits(String credits){return isLocal(credits)?null:credits;}

    static boolean validId(String id){return id!=null && ID.matcher(id).matches();}

    private Path reference(String id) throws IOException {
        if(!validId(id))throw new IOException("Referencia de portada inválida.");
        return root.resolve(id+SUFFIX);
    }

    private boolean ready(boolean create) throws IOException {
        if(!Files.exists(root,LinkOption.NOFOLLOW_LINKS)){
            if(!create)return false;
            Files.createDirectory(root);
        }
        if(!Files.isDirectory(root,LinkOption.NOFOLLOW_LINKS))throw new IOException("Almacenamiento de portadas inválido.");
        return true;
    }

    String put(byte[] png,String credits) throws IOException {
        if(png==null || credits==null)throw new IOException("Portada incompleta.");
        byte[] attribution=credits.getBytes(StandardCharsets.UTF_8);
        if(attribution.length==0 || attribution.length>MAX_CREDITS)throw new IOException("Créditos de portada inválidos.");
        TemplateApk.verifyIcon(png);
        ready(true);
        String id=UUID.randomUUID().toString();
        Path record=reference(id);
        boolean created=false;
        try(FileChannel channel=FileChannel.open(record,StandardOpenOption.WRITE,StandardOpenOption.CREATE_NEW,
                                                    LinkOption.NOFOLLOW_LINKS)){
            created=true;
            DataOutputStream out=new DataOutputStream(Channels.newOutputStream(channel));
            out.writeInt(MAGIC);
            out.writeInt(png.length);
            out.writeInt(attribution.length);
            out.write(png);
            out.write(attribution);
            out.flush();
            channel.force(true);
        }catch(IOException ex){
            if(created)try{remove(id);}catch(IOException cleanup){ex.addSuppressed(cleanup);}
            throw ex;
        }
        return id;
    }

    Cover get(String id) throws IOException {
        Path record=reference(id);
        if(!ready(false) || !Files.isRegularFile(record,LinkOption.NOFOLLOW_LINKS))
            throw new IOException("La portada guardada ya no está disponible.");
        try(DataInputStream in=new DataInputStream(Files.newInputStream(record,LinkOption.NOFOLLOW_LINKS))){
            if(in.readInt()!=MAGIC)throw new IOException("Portada guardada inválida.");
            int pixels=in.readInt(), credit=in.readInt();
            if(pixels<=0 || pixels>TemplateApk.MAX_ICON_BYTES || credit<=0 || credit>MAX_CREDITS)
                throw new IOException("Portada guardada fuera de tamaño.");
            byte[] png=new byte[pixels], text=new byte[credit];
            in.readFully(png);
            in.readFully(text);
            if(in.read()!=-1)throw new IOException("Portada guardada inválida.");
            TemplateApk.verifyIcon(png);
            return new Cover(png,new String(text,StandardCharsets.UTF_8));
        }
    }

    void remove(String id) throws IOException {
        Path record=reference(id);
        if(ready(false))Files.deleteIfExists(record);
    }

    void prune(Set<String> retained) throws IOException {
        if(!ready(false))return;
        try(DirectoryStream<Path> owned=Files.newDirectoryStream(root)){
            for(Path candidate:owned){
                String name=candidate.getFileName().toString();
                if(!name.endsWith(SUFFIX))continue;
                String id=name.substring(0,name.length()-SUFFIX.length());
                if(validId(id) && !retained.contains(id) && !Files.isDirectory(candidate,LinkOption.NOFOLLOW_LINKS))
                    Files.deleteIfExists(candidate);
            }
        }
    }
}
