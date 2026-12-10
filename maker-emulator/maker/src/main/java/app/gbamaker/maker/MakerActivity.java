package app.gbamaker.maker;

import android.app.Activity;
import android.content.Intent;
import android.content.ClipData;
import android.content.ActivityNotFoundException;
import android.provider.DocumentsContract;
import android.view.WindowInsets;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.*;
import java.nio.file.Files;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

public final class MakerActivity extends Activity {
    private static final int PICK=21, SAVE=22, INSTALL_PERMISSION=23, INSTALL=24, PICK_PATCH_BASE=25, PICK_PATCH=26, MAX=32*1024*1024;
    private static final String KEY="gba-maker-player-v1";
    private final ExecutorService executor=Executors.newSingleThreadExecutor();
    private Button pick, pickPatch, save, install;
    private Uri patchBase;
    private String installing;
    private TextView status;
    private File pending;
    private String fileName;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView scroll=new ScrollView(this);
        LinearLayout column=new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        int margin=(int)(24*getResources().getDisplayMetrics().density);
        column.setPadding(margin,margin,margin,margin);
        scroll.setOnApplyWindowInsetsListener((view,insets)->{
            if(android.os.Build.VERSION.SDK_INT>=30){
                android.graphics.Insets edges=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                column.setPadding(margin+edges.left,margin+edges.top,margin+edges.right,margin+edges.bottom);
            }
            return insets;
        });
        scroll.addView(column);
        setContentView(scroll);
        TextView title=new TextView(this);
        title.setText("GBA2APK Maker"); title.setTextSize(28);
        column.addView(title);
        TextView help=new TextView(this);
        help.setText("Elige tu ROM .gba y conviértela en una app independiente. Maker no sube tu ROM. Instálala directamente o guarda una copia de la APK. La ROM queda incluida: no compartas esa APK si no tienes permiso para distribuir el juego.");
        help.setPadding(0,margin,0,margin);
        column.addView(help);
        pick=new Button(this);
        pick.setText("Elegir ROM .gba");
        pick.setOnClickListener(v->chooseDocument(PICK));
        column.addView(pick);
        pickPatch=new Button(this);
        pickPatch.setText("Elegir ROM + parche BPS/UPS");
        pickPatch.setOnClickListener(v->chooseDocument(PICK_PATCH_BASE));
        column.addView(pickPatch);
        install=new Button(this);
        install.setText("Instalar");
        install.setEnabled(false);
        install.setOnClickListener(v->requestInstall());
        column.addView(install);
        save=new Button(this);
        save.setText("Guardar APK firmada");
        save.setEnabled(false);
        save.setOnClickListener(v->{
            if(pending==null)return;
            Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("application/vnd.android.package-archive");
            i.putExtra(Intent.EXTRA_TITLE,fileName);
            launch(i,SAVE);
        });
        column.addView(save);
        status=new TextView(this);
        status.setPadding(0,margin,0,0);
        column.addView(status);
        if(state!=null){
            String base=state.getString("patchBase");
            if(base!=null){
                patchBase=Uri.parse(base);
                busy("Elige el parche BPS o UPS de tu ROM.");
            }
            String cached=state.getString("pending");
            if(cached!=null){
                try{
                    pending=InstallArchiveProvider.find(this,cached);
                    fileName=state.getString("filename","Juego-GBA.apk");
                    installing=cached.equals(state.getString("installing"))?cached:null;
                    if(installing!=null)busy("Esperando la confirmación de Android…");
                    else if(patchBase==null)ready();
                }catch(IOException ex){status.setText("El archivo temporal ya no está disponible. Vuelve a crear la APK.");}
            }
        }
    }

    @Override protected void onSaveInstanceState(Bundle state){
        if(pending!=null){state.putString("pending",pending.getName());state.putString("filename",fileName);}
        if(installing!=null)state.putString("installing",installing);
        if(patchBase!=null)state.putString("patchBase",patchBase.toString());
        super.onSaveInstanceState(state);
    }

    private void chooseDocument(int code){
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.setType("*/*");
        i.addCategory(Intent.CATEGORY_OPENABLE);
        launch(i,code);
    }

    private void launch(Intent i,int code){
        try{startActivityForResult(i,code);}
        catch(ActivityNotFoundException e){
            if(code==PICK_PATCH)patchBase=null;
            finishStatus("No encontré un selector de archivos en este Android.");
        }
    }

    private void requestInstall(){
        if(pending==null || installing!=null)return;
        try{
            InstallArchiveProvider.forFile(this,pending);
            installing=pending.getName();
            if(!getPackageManager().canRequestPackageInstalls()){
                busy("Permite la instalación desde GBA2APK Maker y vuelve para continuar.");
                Intent settings=new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.fromParts("package",getPackageName(),null));
                startActivityForResult(settings,INSTALL_PERMISSION);
            }else openInstaller();
        }catch(IOException | ActivityNotFoundException | SecurityException ex){
            finishInstall("No pude abrir la instalación; puedes guardar la APK.");
        }
    }

    private void openInstaller() throws IOException {
        Uri uri=InstallArchiveProvider.forFile(this,pending);
        if(!pending.getName().equals(installing))throw new FileNotFoundException();
        Intent i=new Intent(Intent.ACTION_INSTALL_PACKAGE);
        i.setDataAndType(uri,InstallArchiveProvider.MIME);
        i.setClipData(ClipData.newRawUri("APK",uri));
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        i.putExtra(Intent.EXTRA_RETURN_RESULT,true);
        busy("Confirma la instalación en Android.");
        startActivityForResult(i,INSTALL);
    }

    private void finishInstall(String message){
        installing=null;
        finishStatus(message);
    }

    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==INSTALL_PERMISSION){
            if(installing==null || pending==null || !pending.getName().equals(installing)
                    || !getPackageManager().canRequestPackageInstalls()){
                finishInstall("No se concedió permiso para instalar. Puedes intentarlo de nuevo o guardar la APK.");
            }else try{openInstaller();}
            catch(IOException | ActivityNotFoundException | SecurityException ex){
                finishInstall("No pude abrir la instalación; puedes guardar la APK.");
            }
            return;
        }
        if(request==INSTALL){
            finishInstall(result==RESULT_OK?"Android confirmó la instalación.":result==RESULT_CANCELED
                    ?"Android no confirmó la instalación. Puedes volver a intentarlo o guardar la APK."
                    :"Android no pudo completar la instalación. Puedes guardar la APK.");
            return;
        }
        if(result!=RESULT_OK || data==null || data.getData()==null){
            if(request==PICK_PATCH){patchBase=null;finishStatus("No se seleccionó un parche.");}
            return;
        }
        Uri uri=data.getData();
        if(request==PICK_PATCH_BASE){
            patchBase=uri;
            busy("Elige el parche BPS o UPS de tu ROM.");
            chooseDocument(PICK_PATCH);
        }else if(request==PICK_PATCH){
            final Uri base=patchBase;
            patchBase=null;
            if(base==null){finishStatus("Vuelve a elegir la ROM y el parche.");return;}
            beginBuild(base,uri);
        }else if(request==PICK){
            beginBuild(uri,null);
        }else if(request==SAVE){
            if(pending==null){finishStatus("La APK temporal ya no está disponible. Vuelve a crearla.");return;}
            final File source=pending;
            busy("Guardando la APK…");
            executor.execute(()->{
                try(InputStream in=new FileInputStream(source);OutputStream out=getContentResolver().openOutputStream(uri,"wt")){
                    if(out==null)throw new IOException("No se pudo abrir el destino");
                    copy(in,out,Long.MAX_VALUE);
                }catch(Exception ex){
                    boolean removed=false;
                    try{removed=DocumentsContract.deleteDocument(getContentResolver(),uri);}catch(Exception ignored){}
                    finishStatus("No pude escribir la APK: "+message(ex)+(removed?"":" El archivo de destino puede haber quedado incompleto."));
                    return;
                }
                finishStatus("APK guardada. Ábrela desde Archivos para instalarla. Android puede pedirte permiso para instalar desde esa aplicación.");
            });
        }
    }

    private void beginBuild(Uri rom,Uri patch){
        // Never present a previously signed (different) game as the new result.
        delete(pending);
        pending=null;
        busy(patch==null?"Preparando tu APK…":"Verificando y aplicando el parche…");
        executor.execute(()->{
            String name=sourceName(rom);
            if(patch!=null)name+="-"+sourceName(patch);
            build(rom,name.substring(0,Math.min(name.length(),70)),patch);
        });
    }

    private static long copy(InputStream in,OutputStream out,long limit) throws IOException {
        byte[] bytes=new byte[65536];long total=0;
        for(int n;(n=in.read(bytes))!=-1;){
            if(n>limit-total)throw new IOException(limit==RomPatches.MAX_PATCH_BYTES
                    ?"El parche supera 128 MiB.":"La ROM supera 32 MiB.");
            out.write(bytes,0,n);total+=n;
        }
        return total;
    }

    private void build(Uri uri,String name,Uri patchUri){
        File scratch=null,un=null,signed=null,patch=null,patched=null;
        try{
            scratch=File.createTempFile("import-",".bin",getCacheDir());
            un=File.createTempFile("unsigned-",".apk",getCacheDir());
            File folder=InstallArchiveProvider.directory(this);
            if(!folder.isDirectory() && !folder.mkdir())throw new IOException("No pude preparar la APK temporal");
            signed=File.createTempFile("signed-",".apk",folder);
            try(InputStream raw=getContentResolver().openInputStream(uri);OutputStream out=new FileOutputStream(scratch)){
                if(raw==null)throw new IOException("No se pudo abrir la ROM");
                if(copy(raw,out,MAX)<192)throw new IOException("El archivo no tiene una cabecera GBA");
            }
            File game=scratch;
            if(patchUri!=null){
                patch=File.createTempFile("patch-",".bin",getCacheDir());
                patched=File.createTempFile("patched-",".gba",getCacheDir());
                try(InputStream raw=getContentResolver().openInputStream(patchUri);OutputStream out=new FileOutputStream(patch)){
                    if(raw==null)throw new IOException("No se pudo abrir el parche.");
                    copy(raw,out,RomPatches.MAX_PATCH_BYTES);
                }
                RomPatches.apply(scratch,patch,patched);
                if(patched.length()<192 || patched.length()>MAX)throw new IOException("La ROM parcheada tiene un tamaño incompatible.");
                game=patched;
            }
            MessageDigest sha=MessageDigest.getInstance("SHA-256");
            try(InputStream in=new DigestInputStream(new FileInputStream(game),sha)){
                byte[] block=new byte[65536];
                while(in.read(block)!=-1){ /* Digest verified output bytes. */ }
            }
            String id=PackageId.forDigest(sha.digest());
            try(InputStream tpl=getAssets().open("player.apk");
                    InputStream rom=new FileInputStream(game);OutputStream out=new FileOutputStream(un)){
                TemplateApk.materialize(tpl,rom,out,manifest->PackageId.replace(manifest,id));
            }
            KeyStore store=KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            if(!store.containsAlias(KEY)){
                KeyPairGenerator gen=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA,"AndroidKeyStore");
                gen.initialize(new KeyGenParameterSpec.Builder(KEY,KeyProperties.PURPOSE_SIGN|KeyProperties.PURPOSE_VERIFY)
                    .setKeySize(2048).setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1,KeyProperties.SIGNATURE_PADDING_RSA_PSS)
                    .setDigests(KeyProperties.DIGEST_SHA256,KeyProperties.DIGEST_SHA512).build());
                gen.generateKeyPair();
            }
            final PrivateKey key=(PrivateKey)store.getKey(KEY,null);
            final X509Certificate cert=(X509Certificate)store.getCertificate(KEY);
            ApkSigner.SignerConfig signer=new ApkSigner.SignerConfig.Builder("GBA2APK-Maker",key,Collections.singletonList(cert)).build();
            new ApkSigner.Builder(Collections.singletonList(signer)).setMinSdkVersion(26)
                .setV1SigningEnabled(false).setV2SigningEnabled(true).setV3SigningEnabled(false)
                .setInputApk(un).setOutputApk(signed).build().sign();
            ApkVerifier.Result check=new ApkVerifier.Builder(signed)
                .setMinCheckedPlatformVersion(26).build().verify();
            if(!check.isVerified() || !check.isVerifiedUsingV2Scheme())
                throw new IOException("La APK no superó la verificación de firma v2");
            final File finished=signed;
            signed=null;
            runOnUiThread(()->{
                delete(pending);
                pending=finished;
                fileName=name+"-GBA.apk";
                finishStatus(patchUri==null
                        ?"APK creada y firma verificada. Puedes instalarla o guardar una copia."
                        :"Parche verificado. Puedes instalar la APK o guardar una copia.");
            });
        }catch(Exception failure){finishStatus("No pude crear la APK: "+message(failure));}
        finally{delete(scratch);delete(un);delete(signed);delete(patch);delete(patched);}
    }

    private void busy(String text){
        pick.setEnabled(false);pickPatch.setEnabled(false);save.setEnabled(false);install.setEnabled(false);status.setText(text);
    }
    private void ready(){
        pick.setEnabled(true);pickPatch.setEnabled(true);save.setEnabled(pending!=null);install.setEnabled(pending!=null);
    }
    private void finishStatus(String text){runOnUiThread(()->{
        ready();status.setText(text);
    });}
    private static void delete(File file){if(file!=null)try{Files.deleteIfExists(file.toPath());}catch(IOException ignored){}}
    private static String message(Exception error){return error.getMessage()==null?error.getClass().getSimpleName():error.getMessage();}
    private String sourceName(Uri uri){
        String name="Mi juego";
        try(android.database.Cursor rows=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){
            if(rows!=null&&rows.moveToFirst()&&rows.getString(0)!=null)name=rows.getString(0);
        }catch(RuntimeException ignored){}
        name=name.replaceFirst("(?i)\\.(gba|bps|ups)$","").replaceAll("[^\\p{L}\\p{N} _.-]","_").trim();
        return name.isEmpty()?"Mi juego":name.substring(0,Math.min(name.length(),70));
    }
}
