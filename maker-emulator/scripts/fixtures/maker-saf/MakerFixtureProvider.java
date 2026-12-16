package app.gbamaker.qa.fixture;

import android.database.Cursor;
import android.database.MatrixCursor;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract.Document;
import android.provider.DocumentsContract.Root;
import android.provider.DocumentsProvider;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

/** Disposable CI APK only: private synthetic ROM and one exact export via SAF. */
public final class MakerFixtureProvider extends DocumentsProvider {
    static final String TITLE="Maker QA fixture";
    static final String IMPORT_NAME="MakerBatteryFixture.gba";
    static final String EXPORT_NAME="MakerBatteryFixture-GBA.apk";
    private static final String DIRECTORY="fixture", INPUT="input", OUTPUT="output";
    private static final String ROM_TYPE="application/octet-stream", APK_TYPE="application/vnd.android.package-archive";

    @Override public boolean onCreate(){return true;}
    private File input(){return new File(getContext().getFilesDir(),IMPORT_NAME);}
    private File output(){return new File(getContext().getFilesDir(),EXPORT_NAME);}
    private static MatrixCursor cursor(String[] projection,String... defaults){
        return new MatrixCursor(projection==null?defaults:projection);
    }
    private static void field(MatrixCursor.RowBuilder row,MatrixCursor cursor,String name,Object value){
        if(cursor.getColumnIndex(name)>=0)row.add(name,value);
    }
    @Override public Cursor queryRoots(String[] projection){
        MatrixCursor rows=cursor(projection,Root.COLUMN_ROOT_ID,Root.COLUMN_DOCUMENT_ID,
            Root.COLUMN_TITLE,Root.COLUMN_FLAGS,Root.COLUMN_MIME_TYPES);
        MatrixCursor.RowBuilder row=rows.newRow();
        field(row,rows,Root.COLUMN_ROOT_ID,DIRECTORY);
        field(row,rows,Root.COLUMN_DOCUMENT_ID,DIRECTORY);
        field(row,rows,Root.COLUMN_TITLE,TITLE);
        field(row,rows,Root.COLUMN_FLAGS,Root.FLAG_SUPPORTS_CREATE|Root.FLAG_LOCAL_ONLY);
        field(row,rows,Root.COLUMN_MIME_TYPES,ROM_TYPE+"\n"+APK_TYPE);
        return rows;
    }
    private MatrixCursor documents(String[] projection){
        return cursor(projection,Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,
            Document.COLUMN_MIME_TYPE,Document.COLUMN_FLAGS,Document.COLUMN_SIZE);
    }
    private void add(MatrixCursor rows,String id)throws FileNotFoundException{
        boolean dir=DIRECTORY.equals(id);
        if (!dir && !INPUT.equals(id) && !OUTPUT.equals(id)) throw new FileNotFoundException("Unknown QA document");
        File file=dir?null:INPUT.equals(id)?input():OUTPUT.equals(id)?output():null;
        if(!dir&&(file==null||!file.isFile()))throw new FileNotFoundException("Unknown QA document");
        MatrixCursor.RowBuilder row=rows.newRow();
        field(row,rows,Document.COLUMN_DOCUMENT_ID,id);
        field(row,rows,Document.COLUMN_DISPLAY_NAME,dir?TITLE:file.getName());
        field(row,rows,Document.COLUMN_MIME_TYPE,dir?Document.MIME_TYPE_DIR:INPUT.equals(id)?ROM_TYPE:APK_TYPE);
        field(row,rows,Document.COLUMN_FLAGS,dir?Document.FLAG_DIR_SUPPORTS_CREATE:
            OUTPUT.equals(id)?Document.FLAG_SUPPORTS_WRITE:0);
        field(row,rows,Document.COLUMN_SIZE,dir?null:file.length());
    }
    @Override public Cursor queryDocument(String id,String[] projection)throws FileNotFoundException{
        MatrixCursor rows=documents(projection);add(rows,id);return rows;
    }
    @Override public Cursor queryChildDocuments(String id,String[] projection,String sortOrder)
        throws FileNotFoundException{
        if(!DIRECTORY.equals(id))throw new FileNotFoundException("Unknown QA directory");
        MatrixCursor rows=documents(projection);
        if(input().isFile())add(rows,INPUT);
        if(output().isFile())add(rows,OUTPUT);
        return rows;
    }
    @Override public String createDocument(String parent,String mime,String name)throws FileNotFoundException{
        if(!DIRECTORY.equals(parent)||!APK_TYPE.equals(mime)||!EXPORT_NAME.equals(name))
            throw new FileNotFoundException("Unexpected QA export document");
        try{
            if(!output().createNewFile())throw new FileNotFoundException("QA export already exists");
            return OUTPUT;
        }catch(IOException failure){throw new FileNotFoundException(failure.toString());}
    }
    @Override public ParcelFileDescriptor openDocument(String id,String mode,CancellationSignal signal)
        throws FileNotFoundException{
        if(signal!=null)signal.throwIfCanceled();
        if(INPUT.equals(id)&&"r".equals(mode)&&input().isFile())
            return ParcelFileDescriptor.open(input(),ParcelFileDescriptor.MODE_READ_ONLY);
        if(OUTPUT.equals(id)&&output().isFile()){
            if("r".equals(mode))return ParcelFileDescriptor.open(output(),ParcelFileDescriptor.MODE_READ_ONLY);
            if("w".equals(mode)||"wt".equals(mode))
                return ParcelFileDescriptor.open(output(),ParcelFileDescriptor.MODE_WRITE_ONLY|ParcelFileDescriptor.MODE_TRUNCATE);
        }
        throw new FileNotFoundException("Unsupported QA document or mode");
    }
}
