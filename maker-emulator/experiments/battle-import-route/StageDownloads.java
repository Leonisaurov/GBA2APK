package app.gbamaker.lab.battledownloads;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.ArrayList;

/** Publishes the three built-in authored fixtures as an ordinary Downloads owner. */
public final class StageDownloads extends Instrumentation {
    private static final String[] NAMES={"BattleLabCart.gba","BattleLabDenied.bps","BattleLabSigned.bps"};
    private static final String DIRECTORY=Environment.DIRECTORY_DOWNLOADS+"/";
    private static final Uri DOWNLOADS=MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
    private String mode;
    @Override public void onCreate(Bundle args){super.onCreate(args);mode=args.getString("mode");start();}
    private static Uri find(ContentResolver resolver,String name) {
        try(Cursor c=resolver.query(DOWNLOADS,new String[]{MediaStore.MediaColumns._ID},
                MediaStore.MediaColumns.DISPLAY_NAME+"=? AND "+MediaStore.MediaColumns.RELATIVE_PATH+"=?",
                new String[]{name,DIRECTORY},null)){
            if(c==null)throw new IllegalStateException();
            if(!c.moveToFirst())return null;
            Uri row=ContentUris.withAppendedId(DOWNLOADS,c.getLong(0));
            if(c.moveToNext())throw new IllegalStateException();
            return row;
        }
    }
    private static final class Witness {
        final int size;
        final byte[] hash;
        Witness(int n,byte[] bytes){size=n;hash=bytes;}
        String text(String name){
            StringBuilder line=new StringBuilder("MAKER_AUTHORED_DOWNLOAD_OK ").append(name).append(' ').append(size).append(' ');
            for(byte b:hash)line.append(Character.forDigit((b>>>4)&15,16)).append(Character.forDigit(b&15,16));
            return line.append('\n').toString();
        }
    }
    private static Witness stream(InputStream in,OutputStream copy,int max)throws Exception {
        if(in==null)throw new IOException("fixture stream unavailable");
        MessageDigest sha=MessageDigest.getInstance("SHA-256");
        byte[] buf=new byte[65536];int total=0;
        for(int n;(n=in.read(buf))!=-1;){
            if(n==0 || (total+=n)>max)throw new IOException("fixture stream exceeds bounds");
            sha.update(buf,0,n);
            if(copy!=null)copy.write(buf,0,n);
        }
        return new Witness(total,sha.digest());
    }
    @Override public void onStart() {
        Bundle report=new Bundle();
        ContentResolver resolver=getTargetContext().getContentResolver();
        ArrayList<Uri> inserted=new ArrayList<>();
        try {
            boolean write="write".equals(mode);
            if(!write&&!"verify".equals(mode))throw new IllegalArgumentException();
            StringBuilder witness=new StringBuilder();
            for(String name:NAMES){
                Uri row=find(resolver,name);
                int max=name.endsWith(".gba")?16*1024*1024:1024;
                Witness wanted;
                if(write){
                    if(row!=null)throw new IllegalStateException();
                    ContentValues v=new ContentValues();
                    v.put(MediaStore.MediaColumns.DISPLAY_NAME,name);
                    v.put(MediaStore.MediaColumns.RELATIVE_PATH,DIRECTORY);
                    v.put(MediaStore.MediaColumns.MIME_TYPE,"application/octet-stream");
                    v.put(MediaStore.MediaColumns.IS_PENDING,1);
                    row=resolver.insert(DOWNLOADS,v);
                    if(row==null)throw new IllegalStateException();
                    inserted.add(row);
                    try(InputStream in=getTargetContext().getAssets().open(name);
                        OutputStream out=resolver.openOutputStream(row,"w")){
                        if(out==null)throw new IOException("fixture row unavailable");
                        wanted=stream(in,out,max);
                    }
                    v.clear();v.put(MediaStore.MediaColumns.IS_PENDING,0);
                    if(resolver.update(row,v,null,null)!=1)throw new IllegalStateException();
                }else try(InputStream in=getTargetContext().getAssets().open(name)){
                    wanted=stream(in,null,max);
                }
                if(wanted.size<=0||(name.endsWith(".gba")&&wanted.size!=max)||
                   row==null||!row.equals(find(resolver,name)))throw new IllegalStateException();
                try(Cursor c=resolver.query(row,new String[]{MediaStore.MediaColumns.SIZE,MediaStore.MediaColumns.IS_PENDING},null,null,null)){
                    if(c==null||!c.moveToFirst()||c.getLong(0)!=wanted.size||c.getInt(1)!=0||c.moveToNext())
                        throw new IllegalStateException();
                }
                try(InputStream in=resolver.openInputStream(row)){
                    Witness got=stream(in,null,max);
                    if(got.size!=wanted.size||!MessageDigest.isEqual(got.hash,wanted.hash))throw new IllegalStateException();
                    witness.append(got.text(name));
                }
            }
            report.putString("stream",witness.toString());
            finish(Activity.RESULT_OK,report);
        }catch(Exception e){
            for(Uri row:inserted)try{resolver.delete(row,null,null);}catch(RuntimeException ignored){}
            report.putString("stream","MAKER_AUTHORED_DOWNLOAD_FAILED "+e.getClass().getSimpleName()+"\n");
            finish(Activity.RESULT_CANCELED,report);
        }
    }
}
