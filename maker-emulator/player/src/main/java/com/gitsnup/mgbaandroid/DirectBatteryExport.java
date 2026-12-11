package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.ProviderInfo;
import android.net.Uri;
import android.os.Handler;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.widget.Toast;
import java.io.FileDescriptor;
import java.io.IOException;
import java.util.function.LongSupplier;

/** Manual export to a local SAF document, separate from savestate slots. */
final class DirectBatteryExport {
    static final int REQUEST=7288;
    private static native byte[] snapshot(long core);
    private final Activity screen;
    private boolean reading,writing,closed;
    private byte[] pending;

    DirectBatteryExport(Activity screen){this.screen=screen;}

    /** Main thread only: the snapshot runs on the mGBA core owner, not on the UI thread. */
    void offer(Handler owner,LongSupplier core){
        if(closed || reading || writing || pending!=null || owner==null)return;
        reading=true;
        if(!owner.post(()->{
            try{
                long ptr=core.getAsLong();
                byte[] bytes=ptr==0?null:snapshot(ptr);
                screen.runOnUiThread(()->{
                    reading=false;
                    if(!visible())return;
                    if(ptr==0){tell("El juego aún no está disponible");return;}
                    if(bytes==null){tell("No hay datos de partida. Guarda dentro del juego primero.");return;}
                    if(!BatteryBackup.validLength(bytes.length)){tell("El formato del guardado no es compatible");return;}
                    pick(bytes);
                });
            }catch(RuntimeException e){
                screen.runOnUiThread(()->{
                    reading=false;
                    if(visible())tell(e instanceof IllegalStateException?
                        e.getMessage():"No pude leer el guardado de cartucho");
                });
            }
        }))reading=false;
    }

    private void pick(byte[] bytes){
        CharSequence game=screen.getApplicationInfo().loadLabel(screen.getPackageManager());
        Intent pick=new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE,BatteryBackup.filename(game))
            .putExtra(Intent.EXTRA_LOCAL_ONLY,true)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        pending=bytes;
        try{screen.startActivityForResult(pick,REQUEST);}
        catch(ActivityNotFoundException e){pending=null;tell("No encontré un selector de archivos locales");}
        catch(SecurityException e){pending=null;tell("Android no permitió abrir el selector de archivos");}
    }

    /** Main thread, before dispatching other activity-result handlers. */
    boolean result(int request,int status,Intent data){
        if(request!=REQUEST)return false;
        byte[] bytes=pending;
        pending=null;
        if(closed || status!=Activity.RESULT_OK)return true;
        final Uri uri=data==null?null:data.getData();
        if(bytes==null){tell("La copia expiró. Vuelve a solicitar el respaldo.");return true;}
        if(!isLocal(uri)){
            tell("Elige una carpeta local del dispositivo, no un servicio en línea.");
            return true;
        }
        writing=true;
        new Thread(()->{
            final boolean success;
            try{write(uri,bytes);success=true;}
            catch(IOException|RuntimeException e){
                screen.runOnUiThread(()->finish(false,bytes.length));return;
            }
            screen.runOnUiThread(()->finish(success,bytes.length));
        },"MakerBatteryExport").start();
        return true;
    }

    void close(){closed=true;pending=null;}
    private boolean visible(){return !closed && !screen.isFinishing() && !screen.isDestroyed();}
    private void tell(String text){Toast.makeText(screen,text,Toast.LENGTH_LONG).show();}
    private void finish(boolean success,int count){
        writing=false;
        if(visible())tell(success?"Respaldo .sav guardado ("+count+" bytes).":
            "No pude verificar la copia .sav. El archivo elegido puede estar incompleto; tu partida no cambió.");
    }

    private boolean isLocal(Uri uri){
        if(uri==null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()))return false;
        String authority=uri.getAuthority();
        boolean files="com.android.externalstorage.documents".equals(authority);
        boolean downloads="com.android.providers.downloads.documents".equals(authority);
        if(!files && !downloads)return false;
        try{
            ProviderInfo p=screen.getPackageManager().resolveContentProvider(authority,0);
            if(p==null || p.applicationInfo==null || (p.applicationInfo.flags&ApplicationInfo.FLAG_SYSTEM)==0)
                return false;
            return DocumentsContract.isDocumentUri(screen,uri);
        }catch(RuntimeException exception){return false;}
    }

    private void write(Uri uri,byte[] bytes) throws IOException {
        // "rw", not "rwt": refuse an existing nonempty target before changing a byte.
        try(ParcelFileDescriptor parcel=screen.getContentResolver().openFileDescriptor(uri,"rw")){
            if(parcel==null)throw new IOException("No document descriptor");
            FileDescriptor fd=parcel.getFileDescriptor();
            try{
                if(!OsConstants.S_ISREG(Os.fstat(fd).st_mode))throw new IOException("Not a local regular file");
            }catch(ErrnoException e){throw new IOException(e);}
            BatteryBackup.writeExact(new BatteryBackup.Target(){
                @Override public long length() throws IOException {
                    try{return Os.fstat(fd).st_size;}catch(ErrnoException e){throw new IOException(e);}
                }
                @Override public void rewind() throws IOException {
                    try{Os.lseek(fd,0,OsConstants.SEEK_SET);}catch(ErrnoException e){throw new IOException(e);}
                }
                @Override public int write(byte[] data,int offset,int count)throws IOException{
                    try{return Os.write(fd,data,offset,count);}catch(ErrnoException e){throw new IOException(e);}
                }
                @Override public int read(byte[] data,int count)throws IOException {
                    try{
                        int n=Os.read(fd,data,0,count);
                        return n==0?-1:n;
                    }catch(ErrnoException e){throw new IOException(e);}
                }
                @Override public void sync() throws IOException {fd.sync();}
            },bytes);
        }
    }
}
