package app.gbamaker.maker;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.List;
import java.util.regex.Pattern;

/** Read-only, one-file URI handoff to the system installer. */
public final class InstallArchiveProvider extends ContentProvider {
    static final String MIME="application/vnd.android.package-archive";
    private static final String SUFFIX=".install";
    private static final Pattern SIGNED=Pattern.compile("signed-[a-zA-Z0-9-]+[.]apk");

    static File directory(Context c){return new File(c.getCacheDir(),"verified-installs");}

    static File find(Context c,String name) throws IOException {
        if(name==null || !SIGNED.matcher(name).matches())throw new FileNotFoundException();
        File root=directory(c);
        File file=new File(root,name);
        File canonicalRoot=root.getCanonicalFile();
        if(!new File(c.getCacheDir().getCanonicalFile(),root.getName()).equals(canonicalRoot)
                || !file.getCanonicalFile().equals(new File(canonicalRoot,name))
                || !file.isFile() || file.length()==0)throw new FileNotFoundException();
        return file;
    }

    static Uri forFile(Context c,File file) throws IOException {
        if(file==null || !find(c,file.getName()).equals(file))throw new FileNotFoundException();
        return new Uri.Builder().scheme("content").authority(c.getPackageName()+SUFFIX)
                .appendPath(file.getName()).build();
    }

    private File resolve(Uri uri) throws FileNotFoundException {
        Context c=getContext();
        List<String> path=uri.getPathSegments();
        if(c==null || !"content".equals(uri.getScheme())
                || !(c.getPackageName()+SUFFIX).equals(uri.getAuthority())
                || path.size()!=1 || uri.getQuery()!=null || uri.getFragment()!=null
                || !("/"+path.get(0)).equals(uri.getEncodedPath()))throw new FileNotFoundException();
        try{return find(c,path.get(0));}
        catch(IOException ex){throw new FileNotFoundException();}
    }

    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){
        try{resolve(uri);return MIME;}catch(FileNotFoundException e){return null;}
    }
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
        if(!"r".equals(mode))throw new FileNotFoundException("Read-only");
        return ParcelFileDescriptor.open(resolve(uri),ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String sort) {
        final String[] columns=projection==null
                ? new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE} : projection;
        MatrixCursor cursor=new MatrixCursor(columns,1);
        try{
            File f=resolve(uri);
            Object[] values=new Object[columns.length];
            for(int i=0;i<columns.length;i++){
                if(OpenableColumns.DISPLAY_NAME.equals(columns[i]))values[i]=f.getName();
                else if(OpenableColumns.SIZE.equals(columns[i]))values[i]=f.length();
            }
            cursor.addRow(values);
        }catch(FileNotFoundException ignored){}
        return cursor;
    }

    @Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
    @Override public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
}
