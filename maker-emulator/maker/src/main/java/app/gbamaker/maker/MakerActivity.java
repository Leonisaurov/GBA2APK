package app.gbamaker.maker;

import com.gba2apk.coop.CoopTrust;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.ComponentName;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import java.util.ArrayList;
import android.content.ClipData;
import android.content.ActivityNotFoundException;
import android.provider.DocumentsContract;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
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
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

public final class MakerActivity extends Activity {
    private static final int PICK=21, SAVE=22, INSTALL_PERMISSION=23, INSTALL=24, PICK_PATCH_BASE=25, PICK_PATCH=26, PICK_ICON=27, MAX=32*1024*1024;
    private static final String KEY="gba-maker-player-v1";
    private final ExecutorService executor=Executors.newSingleThreadExecutor();
    private final ExecutorService updates=Executors.newSingleThreadExecutor();
    private final ExecutorService coverWorkers=Executors.newFixedThreadPool(CoverProvider.values().length);
    private Button pick, pickPatch, save, install, update;
    private MakerHome home;
    private MakerUpdates.Release availableUpdate;
    private boolean checkingUpdate, controlsBusy, resumed, updatePromptShown;
    private File updateArchive;
    private MakerHistory history;
    private Prepared prepared;
    private Choice draft;
    private Uri patchBase;
    private String installing;
    private TextView status;
    private File pending;
    private String fileName;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        history=new MakerHistory(this);
        home=new MakerHome(this);
        setContentView(home);
        pick=home.pick;
        pickPatch=home.pickPatch;
        install=home.install;
        save=home.save;
        update=home.update;
        status=home.status;
        pick.setOnClickListener(v->chooseDocument(PICK));
        pickPatch.setOnClickListener(v->chooseDocument(PICK_PATCH_BASE));
        install.setOnClickListener(v->requestInstall());
        save.setOnClickListener(v->{
            if(pending==null)return;
            Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("application/vnd.android.package-archive");
            i.putExtra(Intent.EXTRA_TITLE,fileName);
            launch(i,SAVE);
        });
        update.setOnClickListener(v->{
            if(updateArchive!=null)requestInstall(updateArchive);
            else if(availableUpdate==null)checkUpdates(true);else downloadUpdate(availableUpdate);
        });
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
            String updateFile=state.getString("installing");
            if(updateFile!=null && updateFile.startsWith("signed-update-")){
                try{
                    updateArchive=InstallArchiveProvider.find(this,updateFile);
                    installing=updateFile;
                    busy("Esperando la confirmación de Android…");
                }catch(IOException ex){status.setText("La actualización temporal ya no está disponible.");}
            }
        }
        refreshHistory();
        // Check once for this cold open, but never interrupt a restored installer.
        if(state==null&&!controlsBusy)checkUpdates(false);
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
        requestInstall(pending);
    }

    private File selectedInstall(){
        if(installing==null)return null;
        if(updateArchive!=null && installing.equals(updateArchive.getName()))return updateArchive;
        return pending!=null && installing.equals(pending.getName())?pending:null;
    }

    private void requestInstall(File archive){
        if(archive==null || installing!=null)return;
        try{
            InstallArchiveProvider.forFile(this,archive);
            installing=archive.getName();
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
        Uri uri=InstallArchiveProvider.forFile(this,selectedInstall());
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
        delete(updateArchive);
        updateArchive=null;
        finishStatus(message);
    }

    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==INSTALL_PERMISSION){
            if(selectedInstall()==null || !getPackageManager().canRequestPackageInstalls()){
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
        if(request==PICK_ICON){
            if(prepared!=null && draft!=null){
                if(result==RESULT_OK && data!=null && data.getData()!=null)
                    loadLocalCover(prepared,draft,data.getData());
                else showOptions(prepared,draft);
            }else finishStatus("Vuelve a elegir el juego para cambiar su ícono.");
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

    private static final String CUSTOM_PREFIX="app.gbamaker.game.custom.";

    private static final class Prepared {
        final File game;
        final Uri rom,patch;
        final String romName,patchName,defaultLabel,defaultId,sha;
        final MakerHistory.Entry previous;
        final CoverIdentity coverIdentity;
        final byte[] coopRecord;
        final CoverComparison<CoverCatalog.Cover> coverComparison=new CoverComparison<>(CoverCatalog.Cover::samePreview);
        java.util.EnumSet<CoverProvider> lastCoverSources=java.util.EnumSet.of(CoverProvider.LIBRETRO);
        String lastCoverTitle,lastCoverMotif="";
        int lastCoverRegion;
        Prepared(File game,Uri rom,Uri patch,String romName,String patchName,String label,
                 byte[] digest,MakerHistory.Entry previous,CoverIdentity coverIdentity,byte[] coopRecord){
            this.game=game;this.rom=rom;this.patch=patch;this.romName=romName;this.patchName=patchName;
            this.defaultLabel=label;this.defaultId=PackageId.forDigest(digest);
            StringBuilder h=new StringBuilder(64);
            for(byte v:digest)h.append(Character.forDigit((v>>>4)&15,16)).append(Character.forDigit(v&15,16));
            sha=h.toString();
            this.previous=previous;this.coverIdentity=coverIdentity;
            this.coopRecord=coopRecord==null?null:coopRecord.clone();
        }
    }

    private static final class Choice {
        final String label,id;
        final byte[] coverPng;
        final String coverCredits;
        Choice(String label,String id,byte[] coverPng,String coverCredits){
            this.label=label;this.id=id;this.coverPng=coverPng;this.coverCredits=coverCredits;
        }
    }

    private HistoryCoverStore.Cover localCover(Uri artwork)throws IOException{
        if(!android.content.ContentResolver.SCHEME_CONTENT.equals(artwork.getScheme()) ||
            artwork.getAuthority()==null || artwork.getAuthority().isEmpty())
            throw new IOException("Usa el selector de archivos de Android para elegir la imagen.");
        try(InputStream in=getContentResolver().openInputStream(artwork)){
            if(in==null)throw new IOException("No pude abrir la imagen elegida.");
            return HistoryCoverStore.Cover.local(GameArtwork.fromImage(in));
        }
    }

    private HistoryCoverStore.Cover savedCover(MakerHistory.Entry entry)throws IOException{
        HistoryCoverStore.Cover archived=history.readCover(entry);
        if(archived!=null || entry.iconUri==null)return archived;
        // Existing profiles used to keep only a SAF URI. Read it if the
        // already-persisted grant works; the next build archives the PNG.
        if(!history.hasReadGrant(entry.iconUri))throw new IOException("La portada guardada ya no está disponible.");
        return localCover(entry.iconUri);
    }

    private void loadLocalCover(Prepared stage,Choice previous,Uri artwork){
        status.setText("Abriendo tu imagen…");
        executor.execute(()->{
            HistoryCoverStore.Cover decoded=null;
            try{decoded=localCover(artwork);}
            catch(IOException | RuntimeException ignored){/* Keep the previous choice on failure. */}
            final HistoryCoverStore.Cover cover=decoded;
            runOnUiThread(()->{
                if(prepared!=stage||isFinishing()||isDestroyed())return;
                if(cover==null){
                    String error="No pude abrir la imagen. Se conservó la portada anterior.";
                    status.setText(error);
                    android.widget.Toast.makeText(this,error,android.widget.Toast.LENGTH_LONG).show();
                    showOptions(stage,previous);
                }else{
                    status.setText("Imagen lista.");
                    showOptions(stage,new Choice(previous.label,previous.id,cover.png,cover.credits));
                }
            });
        });
    }

    private void beginBuild(Uri rom,Uri patch){prepare(rom,patch,null,true);}

    private void prepare(Uri rom,Uri patch,MakerHistory.Entry previous,boolean edit){
        delete(pending);
        pending=null;
        busy(patch==null?"Preparando tu juego…":"Verificando y aplicando el parche…");
        executor.execute(()->{
            File base=null,patchFile=null,game=null;
            try{
                if(previous!=null){
                    MakerHistory.ReadState romAccess=history.readState(rom);
                    if(romAccess!=MakerHistory.ReadState.AVAILABLE){
                        sourceUnavailable(previous,false,romAccess);
                        return;
                    }
                    if(patch!=null){
                        MakerHistory.ReadState patchAccess=history.readState(patch);
                        if(patchAccess!=MakerHistory.ReadState.AVAILABLE){
                            sourceUnavailable(previous,true,patchAccess);
                            return;
                        }
                    }
                }
                base=File.createTempFile("import-",".bin",getCacheDir());
                try(InputStream raw=getContentResolver().openInputStream(rom);OutputStream out=new FileOutputStream(base)){
                    if(raw==null)throw new IOException("No se pudo abrir la ROM.");
                    if(copy(raw,out,MAX)<192)throw new IOException("El archivo no tiene una cabecera GBA.");
                }
                game=base;
                if(patch!=null){
                    patchFile=File.createTempFile("patch-",".bin",getCacheDir());
                    game=File.createTempFile("patched-",".gba",getCacheDir());
                    try(InputStream raw=getContentResolver().openInputStream(patch);OutputStream out=new FileOutputStream(patchFile)){
                        if(raw==null)throw new IOException("No se pudo abrir el parche.");
                        copy(raw,out,RomPatches.MAX_PATCH_BYTES);
                    }
                    RomPatches.apply(base,patchFile,game);
                    if(game.length()<192 || game.length()>MAX)
                        throw new IOException("La ROM parcheada tiene un tamaño incompatible.");
                }
                byte[] gameDigest=digestOf(game);
                byte[] coopRecord=patchFile==null?null:CoopTrust.admitBuilt(patchFile,
                    digestOf(base),base.length(),gameDigest,game.length());
                String romName=sourceName(rom),patchName=patch==null?null:sourceName(patch);
                String recommendation=labelText(RomPresentation.title(game,romName));
                Prepared stage=new Prepared(game,rom,patch,romName,patchName,recommendation,gameDigest,previous,CoverIdentity.read(game),coopRecord);
                if(base.equals(game))base=null;
                game=null;
                HistoryCoverStore.Cover archived=null;
                boolean lostCover=false;
                if(previous!=null && (previous.coverId!=null || previous.iconUri!=null)){
                    try{archived=savedCover(previous);lostCover=archived==null;}
                    catch(IOException | RuntimeException ex){lostCover=true;}
                }
                final boolean coverMissing=lostCover;
                Choice c=new Choice(previous!=null&&!previous.label.isEmpty()?previous.label:recommendation,
                    previous!=null&&previous.packageName.startsWith(CUSTOM_PREFIX)?previous.packageName:stage.defaultId,
                    archived==null?null:archived.png,archived==null?null:archived.credits);
                runOnUiThread(()->{
                    if(isFinishing()||isDestroyed()){delete(stage.game);return;}
                    prepared=stage;
                    if(edit || coverMissing){
                        showOptions(stage,c);
                        if(coverMissing)status.setText("La portada guardada ya no está disponible. Elige otra o usa el ícono pixelado.");
                    }
                    else try{confirmOptions(stage,c);}catch(IOException e){showOptions(stage,c);status.setText(message(e));}
                });
            }catch(Exception e){finishStatus("No pude preparar el juego: "+message(e));}
            finally{delete(base);delete(game);delete(patchFile);}
        });
    }

    private void sourceUnavailable(MakerHistory.Entry entry,boolean patch,MakerHistory.ReadState state){
        runOnUiThread(()->{
            if(isFinishing()||isDestroyed())return;
            ready();
            String file=patch?"El parche":"La ROM";
            home.noteGame(entry.id,file+(state==MakerHistory.ReadState.NO_PERSISTED_READ
                ?" requiere permiso.":" ya no se puede abrir."));
            new AlertDialog.Builder(this).setTitle("No se puede regenerar")
                .setMessage(file+" original ya no está disponible para Maker. El historial guarda "
                    +"la referencia, no una copia. Si instalaste la APK, Jugar sigue disponible; "
                    +"tus partidas no se borraron.")
                .setNegativeButton("Volver",null)
                .setPositiveButton("Elegir archivos",(d,w)->chooseDocument(patch||entry.patchUri!=null?PICK_PATCH_BASE:PICK))
                .show();
        });
    }

    private static byte[] digestOf(File file) throws IOException, java.security.NoSuchAlgorithmException {
        MessageDigest sha=MessageDigest.getInstance("SHA-256");
        try(InputStream in=new DigestInputStream(new FileInputStream(file),sha)){
            byte[] block=new byte[65536];
            while(in.read(block)!=-1){ /* Hash the locally staged file. */ }
        }
        return sha.digest();
    }

    private static String labelText(String raw){
        String text=raw==null?"":raw.replaceAll("[\\p{Cc}\\p{Cf}]","").trim();
        if(text.isEmpty())return "Juego GBA";
        int chars=text.codePointCount(0,text.length());
        return chars<=48?text:text.substring(0,text.offsetByCodePoints(0,48));
    }

    private void showOptions(Prepared stage,Choice c){
        draft=c;
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);
        int margin=dp(20);
        ScrollView content=new ScrollView(this);content.addView(form);
        form.setPadding(margin,dp(10),margin,dp(12));
        if(stage.coopRecord!=null){
            form.addView(optionHeading("Parche cooperativo compatible"));
            TextView tip=new TextView(this);
            tip.setText("Empareja por Wi-Fi desde Co-op. Luego envía o acepta una invitación dentro del juego.");
            form.addView(tip);
        }
        TextView titleLabel=optionHeading("Nombre del juego");
        form.addView(titleLabel);
        EditText label=new EditText(this);label.setSingleLine(true);label.setText(c.label);
        label.setId(View.generateViewId());titleLabel.setLabelFor(label.getId());
        form.addView(label);
        TextView artworkLabel=optionHeading("Portada");
        LinearLayout.LayoutParams artworkLabelParams=new LinearLayout.LayoutParams(-1,-2);
        artworkLabelParams.topMargin=dp(12);
        form.addView(artworkLabel,artworkLabelParams);
        LinearLayout artDetails=new LinearLayout(this);
        artDetails.setGravity(android.view.Gravity.CENTER_VERTICAL);
        android.widget.ImageView thumbnail=new android.widget.ImageView(this);
        thumbnail.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
        thumbnail.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout.LayoutParams thumbnailParams=new LinearLayout.LayoutParams(dp(48),dp(48));
        thumbnailParams.setMarginEnd(dp(10));
        artDetails.addView(thumbnail,thumbnailParams);
        TextView icon=new TextView(this);
        icon.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        artDetails.addView(icon,new LinearLayout.LayoutParams(0,-2,1));
        form.addView(artDetails);

        final byte[][] cover={c.coverPng};
        final String[] credits={c.coverCredits};
        Button defaultIcon=optionButton("Restaurar ícono pixelado");
        Runnable showArt=()->{
            if(cover[0]!=null){
                thumbnail.setImageBitmap(BitmapFactory.decodeByteArray(cover[0],0,cover[0].length));
                icon.setText(coverLabel(credits[0]));
            }else{
                thumbnail.setImageResource(android.R.drawable.ic_menu_gallery);
                icon.setText("Ícono pixelado, según el nombre");
            }
            defaultIcon.setVisibility(cover[0]!=null?View.VISIBLE:View.GONE);
        };
        Button search=optionButton("Buscar portada");
        form.addView(search);
        Button own=optionButton("Elegir ícono");
        form.addView(own);
        Button original=optionButton("Ver diseños sin internet");
        form.addView(original);
        form.addView(defaultIcon);
        defaultIcon.setOnClickListener(v->{cover[0]=null;credits[0]=null;showArt.run();});
        showArt.run();

        final LinearLayout advanced=new LinearLayout(this);
        advanced.setOrientation(LinearLayout.VERTICAL);
        Button showAdvanced=optionButton("");
        form.addView(showAdvanced);
        form.addView(advanced);
        final boolean[] advancedOpen={!stage.defaultId.equals(c.id)};
        Runnable drawAdvanced=()->{
            advanced.setVisibility(advancedOpen[0]?View.VISIBLE:View.GONE);
            showAdvanced.setText(advancedOpen[0]?"Ocultar paquete de Android":"Editar paquete de Android");
        };
        showAdvanced.setOnClickListener(v->{advancedOpen[0]=!advancedOpen[0];drawAdvanced.run();});
        drawAdvanced.run();
        TextView packageLabel=optionHeading("Paquete de Android");
        advanced.addView(packageLabel);
        EditText id=new EditText(this);id.setSingleLine(true);id.setText(c.id);
        id.setId(View.generateViewId());packageLabel.setLabelFor(id.getId());
        advanced.addView(id);
        TextView packageHelp=new TextView(this);
        packageHelp.setText("Para elegir otro, empieza con "+CUSTOM_PREFIX);
        advanced.addView(packageHelp);
        Button reset=optionButton("Usar paquete recomendado");
        reset.setOnClickListener(v->{id.setText(stage.defaultId);id.setError(null);});
        advanced.addView(reset);

        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Personalizar juego").setView(content)
                .setPositiveButton("Crear APK",null)
                .setNegativeButton("Cancelar",(d,b)->cancelPrepared(stage)).create();
        dialog.setOnCancelListener(d->cancelPrepared(stage));
        dialog.show();
        CoverChoice applyCover=(png,credit)->{
            cover[0]=png;credits[0]=credit;showArt.run();
        };
        original.setOnClickListener(v->previewOriginal(stage,label.getText().toString(),dialog,search,applyCover));
        Runnable chooseOwnImage=()->{
            if(!coverDialogActive(stage,dialog))return;
            draft=new Choice(label.getText().toString(),id.getText().toString(),cover[0],credits[0]);
            dialog.dismiss();
            Intent pickIcon=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*")
                    .addCategory(Intent.CATEGORY_OPENABLE);
            try{startActivityForResult(pickIcon,PICK_ICON);}
            catch(ActivityNotFoundException e){showOptions(stage,draft);}
        };
        search.setOnClickListener(v->openCoverGallery(stage,label.getText().toString(),dialog,search,applyCover,chooseOwnImage));
        own.setOnClickListener(v->chooseOwnImage.run());
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            String title=label.getText().toString().trim();
            try{PackageId.validateLabel(title);}catch(IOException ex){label.requestFocus();label.setError(message(ex));return;}
            try{
                confirmOptions(stage,new Choice(title,id.getText().toString().trim(),cover[0],credits[0]));
                dialog.dismiss();
            }catch(IOException ex){
                advancedOpen[0]=true;drawAdvanced.run();
                id.requestFocus();id.setError(message(ex));
            }
        });
    }
    private int dp(int dp){return Math.round(dp*getResources().getDisplayMetrics().density);}
    private TextView optionHeading(String text){
        TextView title=new TextView(this);
        title.setText(text);title.setTextSize(16);
        title.setTypeface(android.graphics.Typeface.DEFAULT,android.graphics.Typeface.BOLD);
        if(android.os.Build.VERSION.SDK_INT>=28)title.setAccessibilityHeading(true);
        return title;
    }
    private Button optionButton(String text){
        Button button=new Button(this);
        button.setText(text);button.setAllCaps(false);
        button.setMinHeight(dp(48));button.setMinimumHeight(dp(48));
        return button;
    }

    @FunctionalInterface private interface CoverChoice {
        void accept(byte[] png,String attribution);
    }

    private static String coverLabel(String credits){
        if(HistoryCoverStore.isLocal(credits))return "Ícono: imagen elegida de tus archivos";
        if(LaunchBoxArtPolicy.attribution(credits))return "Ícono: carátula elegida de LaunchBox";
        if(RetailCoverCatalog.retailerAttribution(credits))return "Ícono: imagen del editor · sin licencia libre verificada";
        return CoverCatalog.ORIGINAL_CREDIT.equals(credits)?"Ícono: diseño original":"Ícono: portada elegida";
    }

    private void previewOriginal(Prepared stage,String name,AlertDialog owner,Button search,CoverChoice result){
        new CoverGallery(stage,name,owner,search,result,null).open();
    }

    private void showCoverPreview(Prepared stage,AlertDialog owner,String title,String license,String message,
                                  byte[] png,String credits,CoverChoice result){
        if(!coverDialogActive(stage,owner))return;
        boolean retailerArt=RetailCoverCatalog.retailerAttribution(credits)||LaunchBoxArtPolicy.attribution(credits);
        ScrollView scroll=new ScrollView(this);
        LinearLayout content=new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(20),dp(4),dp(20),dp(4));
        scroll.addView(content,new ScrollView.LayoutParams(-1,-2));

        android.widget.ImageView image=new android.widget.ImageView(this);
        image.setImageBitmap(android.graphics.BitmapFactory.decodeByteArray(png,0,png.length));
        image.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
        image.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        content.addView(image,new LinearLayout.LayoutParams(-1,dp(136)));
        TextView summary=new TextView(this);
        summary.setGravity(android.view.Gravity.CENTER);
        summary.setPadding(0,dp(5),0,0);
        summary.setText(retailerArt?"Al usarla confirmas que tienes permiso.":license);
        content.addView(summary,new LinearLayout.LayoutParams(-1,-2));

        TextView details=new TextView(this);
        details.setPadding(0,0,0,dp(8));
        details.setTextIsSelectable(true);
        details.setText(retailerArt?message+"\n\nMaker no comparte tu APK. Si la compartes, comprueba que tu permiso también lo permita.":
            message);
        details.setVisibility(View.GONE);
        Button disclosure=new Button(this,null,android.R.attr.borderlessButtonStyle);
        disclosure.setText("Detalles");
        disclosure.setAllCaps(false);
        disclosure.setMinHeight(dp(48));disclosure.setMinimumHeight(dp(48));
        disclosure.setGravity(android.view.Gravity.START|android.view.Gravity.CENTER_VERTICAL);
        disclosure.setOnClickListener(v->{
            boolean expanded=details.getVisibility()!=View.VISIBLE;
            details.setVisibility(expanded?View.VISIBLE:View.GONE);
            disclosure.setText(expanded?"Ocultar detalles":"Detalles");
        });
        content.addView(disclosure,new LinearLayout.LayoutParams(-1,-2));
        content.addView(details,new LinearLayout.LayoutParams(-1,-2));

        // Leave the button panel outside the single scrolling view, even when
        // attribution has long URLs or uses the system's large text setting.
        new AlertDialog.Builder(this).setTitle(labelText(title)).setView(scroll)
            .setNegativeButton("Descartar",null).setPositiveButton("Usar portada",(dialog,w)->{
                if(coverDialogActive(stage,owner))result.accept(png,credits);
            }).show();
    }

    private void openCoverGallery(Prepared stage,String title,AlertDialog owner,Button search,
                                  CoverChoice result,Runnable chooseOwnImage){
        if(!coverDialogActive(stage,owner))return;
        CoverGallery gallery=new CoverGallery(stage,title,owner,search,result,chooseOwnImage);
        gallery.open();
        if(!stage.coverComparison.hasConsulted()){
            String name=stage.coverIdentity.suggestedQuery(title,stage.patch!=null).trim();
            if(name.length()<2||name.indexOf('/')>=0||name.indexOf('\\')>=0){
                gallery.setStatus("Edita el título en Filtros y fuentes.",false);
            }else{
                java.util.EnumMap<CoverProvider,ProviderQuery> defaults=new java.util.EnumMap<>(CoverProvider.class);
                defaults.put(CoverProvider.LIBRETRO,retailQuery(stage,name,name,0));
                gallery.load(defaults);
            }
        }
    }

    private void chooseSuggestionSources(CoverGallery gallery){
        Prepared stage=gallery.stage;
        String title=gallery.title;
        if(!gallery.isOpen())return;
        ScrollView scroll=new ScrollView(this);
        LinearLayout form=new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(coverDp(18),0,coverDp(18),0);
        scroll.addView(form);
        EditText typed=new EditText(this);
        typed.setSingleLine(true);
        typed.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(160)});
        typed.setHint("Título o edición");
        String proposedTitle=stage.coverIdentity.suggestedQuery(title,stage.patch!=null);
        typed.setText(stage.lastCoverTitle==null?proposedTitle:stage.lastCoverTitle);
        form.addView(typed);
        galleryHeading(form,"Región de Libretro");
        android.widget.Spinner regions=new android.widget.Spinner(this);
        regions.setAdapter(new android.widget.ArrayAdapter<>(this,
            android.R.layout.simple_spinner_dropdown_item,RetailCoverCatalog.REGIONS));
        form.addView(regions);
        regions.setSelection(stage.lastCoverRegion);
        java.util.EnumMap<CoverProvider,android.widget.CheckBox> enabled=new java.util.EnumMap<>(CoverProvider.class);
        for(CoverProvider provider:CoverProvider.values()){
            android.widget.CheckBox option=new android.widget.CheckBox(this);
            option.setText(provider==CoverProvider.OPENVERSE?"Openverse · Fotos CC0":provider.label);
            option.setChecked(stage.lastCoverSources.contains(provider));
            form.addView(option);
            enabled.put(provider,option);
        }
        EditText motif=new EditText(this);
        motif.setSingleLine(true);
        motif.setHint("Motivo para Openverse");
        motif.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(100)});
        motif.setText(stage.lastCoverMotif);
        form.addView(motif);
        TextView preview=new TextView(this);
        form.addView(preview);
        AlertDialog consent=new AlertDialog.Builder(this).setTitle("Filtros y fuentes")
            .setView(scroll).setNegativeButton("Volver",null)
            .setPositiveButton("Buscar",null).create();
        consent.show();
        consent.getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
        Runnable refresh=()->{
            String current=typed.getText().toString().trim(), theme=motif.getText().toString().trim();
            List<String> outgoing=new java.util.ArrayList<>();
            boolean valid=(current.length()>=2&&current.indexOf('/')<0&&current.indexOf('\\')<0) ||
                !enabled.get(CoverProvider.LIBRETRO).isChecked();
            if(enabled.get(CoverProvider.WIKIMEDIA).isChecked()){
                try{outgoing.add("Wikimedia recibe: "+coverSearchPlan(stage,current).preview());}
                catch(IllegalArgumentException e){valid=false;}
            }
            boolean themed=enabled.get(CoverProvider.OPENVERSE).isChecked();
            motif.setVisibility(themed?View.VISIBLE:View.GONE);
            boolean validMotif=themed&&theme.equals(OpenversePolicy.query(theme));
            if(themed)outgoing.add(validMotif?"Openverse recibe: "+theme:"Openverse se omite sin motivo válido.");
            preview.setText(outgoing.isEmpty()?"Libretro coteja localmente. No se envía tu ROM.":String.join("\n",outgoing));
            boolean any=enabled.get(CoverProvider.LIBRETRO).isChecked()||
                enabled.get(CoverProvider.WIKIMEDIA).isChecked()||validMotif;
            consent.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(valid&&any);
        };
        android.text.TextWatcher watcher=new android.text.TextWatcher(){
            @Override public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            @Override public void onTextChanged(CharSequence s,int start,int before,int count){refresh.run();}
            @Override public void afterTextChanged(android.text.Editable s){}
        };
        typed.addTextChangedListener(watcher);motif.addTextChangedListener(watcher);
        for(android.widget.CheckBox option:enabled.values())option.setOnCheckedChangeListener((v,checked)->refresh.run());
        consent.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            String name=typed.getText().toString().trim(), theme=motif.getText().toString().trim();
            int region=regions.getSelectedItemPosition();
            java.util.EnumMap<CoverProvider,ProviderQuery> chosen=new java.util.EnumMap<>(CoverProvider.class);
            if(enabled.get(CoverProvider.LIBRETRO).isChecked()){
                chosen.put(CoverProvider.LIBRETRO,retailQuery(stage,name,proposedTitle,region));
            }
            if(enabled.get(CoverProvider.WIKIMEDIA).isChecked()){
                CoverSearchPlan plan=coverSearchPlan(stage,name);
                chosen.put(CoverProvider.WIKIMEDIA,new ProviderQuery(plan.comparisonKey(),()->{
                    List<CoverCatalog.Cover> cards=CoverCatalog.search(plan);
                    return new CoverSearchResponse(cards,cards.isEmpty()?"No devolvió imágenes que el Maker pueda incorporar.":null);
                }));
            }
            if(enabled.get(CoverProvider.OPENVERSE).isChecked()&&theme.equals(OpenversePolicy.query(theme))){
                chosen.put(CoverProvider.OPENVERSE,new ProviderQuery(theme,()->{
                    List<CoverCatalog.Cover> cards=new java.util.ArrayList<>();
                    for(OpenversePolicy.Artwork art:OpenverseSearch.search(theme,OpenverseSearch.Collection.WORDPRESS))
                        cards.add(new CoverCatalog.Cover(art));
                    return new CoverSearchResponse(cards,cards.isEmpty()?"No devolvió fotos admitidas para ese motivo.":null);
                }));
            }
            if(chosen.isEmpty())return;
            stage.lastCoverSources=java.util.EnumSet.copyOf(chosen.keySet());
            stage.lastCoverTitle=name;stage.lastCoverMotif=theme;stage.lastCoverRegion=region;
            consent.dismiss();
            gallery.load(chosen);
        });
        refresh.run();
    }

    private static final class CoverSearchResponse {
        final List<CoverCatalog.Cover> cards;
        final String note;
        CoverSearchResponse(List<CoverCatalog.Cover> cards,String note){this.cards=cards;this.note=note;}
    }
    @FunctionalInterface private interface ProviderSearch { CoverSearchResponse run() throws Exception; }
    private static final class ProviderQuery {
        final String comparisonKey;
        final ProviderSearch search;
        ProviderQuery(String comparisonKey,ProviderSearch search){this.comparisonKey=comparisonKey;this.search=search;}
    }
    private ProviderQuery retailQuery(Prepared stage,String name,String proposedTitle,int region){
        String alias=stage.coverIdentity.suggestedQuery(CoverSearchPlan.normalizeTitle(name),stage.patch!=null);
        return new ProviderQuery(name+" · "+RetailCoverCatalog.REGIONS[region],()->{
            RetailIndex.Snapshot index=RetailIndex.load(getCacheDir());
            String detected=null;
            if(stage.patch==null && name.equals(proposedTitle.trim())){
                try{detected=CatalogRomEdition.resolve(stage.game,getCacheDir());}
                catch(IOException ignored){/* Title lookup still works without the edition index. */}
            }
            String exact=detected==null?name:detected;
            String alternate=detected==null?alias:name;
            List<CoverCatalog.Cover> matches=CoverCatalog.retailCovers(index,exact,alternate,region,
                stage.patch==null?stage.coverIdentity.code:"");
            return new CoverSearchResponse(matches,index.cached?"Catálogo guardado":null);
        });
    }

    private static CoverSearchPlan coverSearchPlan(Prepared stage,String typed){
        String normalized=CoverSearchPlan.normalizeTitle(typed);
        return CoverSearchPlan.of(typed,stage.coverIdentity.suggestedQuery(normalized,stage.patch!=null));
    }

    private boolean coverDialogActive(Prepared stage,AlertDialog owner){
        return prepared==stage && owner.isShowing() && !isFinishing() && !isDestroyed();
    }

    private final class CoverGallery {
        final Prepared stage;
        final String title;
        final AlertDialog owner,gallery;
        final CoverChoice use;
        final boolean compare;
        final TextView status;
        final LinearLayout remote,feedback;
        final android.widget.ProgressBar spinner;
        final List<java.util.concurrent.Future<?>> tasks=new java.util.ArrayList<>();
        final java.util.Set<CoverComparison.Batch<CoverCatalog.Cover>> loadingBatches=new java.util.HashSet<>();
        final java.util.Map<CoverComparison.Batch<CoverCatalog.Cover>,CoverTile[]> boundTiles=new java.util.HashMap<>();
        final java.util.Map<CoverComparison.Batch<CoverCatalog.Cover>,boolean[]> unavailableTiles=new java.util.HashMap<>();
        int searchEpoch,pendingSources;
        CoverComparison.Search searchLease;
        boolean opened;
        CoverGallery(Prepared stage,String title,AlertDialog owner,Button search,CoverChoice result,
                     Runnable chooseOwnImage){
            this.stage=stage;this.title=title;this.owner=owner;
            compare=chooseOwnImage!=null;
            LinearLayout panel=new LinearLayout(MakerActivity.this);
            panel.setOrientation(LinearLayout.VERTICAL);
            panel.setPadding(coverDp(12),coverDp(6),coverDp(12),coverDp(8));
            ScrollView scroll=new ScrollView(MakerActivity.this);
            LinearLayout rows=new LinearLayout(MakerActivity.this);
            rows.setOrientation(LinearLayout.VERTICAL);
            scroll.addView(rows);
            status=new TextView(MakerActivity.this);
            status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            feedback=new LinearLayout(MakerActivity.this);
            feedback.setGravity(android.view.Gravity.CENTER_VERTICAL);
            feedback.setPadding(coverDp(4),coverDp(4),coverDp(4),coverDp(6));
            spinner=new android.widget.ProgressBar(MakerActivity.this,null,android.R.attr.progressBarStyleSmall);
            spinner.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            LinearLayout.LayoutParams loader=new LinearLayout.LayoutParams(coverDp(18),coverDp(18));
            loader.setMarginEnd(coverDp(8));
            feedback.addView(spinner,loader);
            feedback.addView(status);
            remote=new LinearLayout(MakerActivity.this);
            remote.setOrientation(LinearLayout.VERTICAL);
            final Button filters=compare?galleryAction("Filtros"):null;
            final Button ownImage=compare?galleryAction("Mi imagen"):null;
            final Button launchbox=compare?galleryAction("Explorar LaunchBox en Maker"):null;
            if(compare){
                filters.setContentDescription("Filtros de portada");
                LinearLayout header=new LinearLayout(MakerActivity.this);
                boolean stacked=getResources().getConfiguration().fontScale>1.2f;
                header.setOrientation(stacked?LinearLayout.VERTICAL:LinearLayout.HORIZONTAL);
                if(stacked){
                    header.addView(filters,new LinearLayout.LayoutParams(-1,-2));
                    header.addView(ownImage,new LinearLayout.LayoutParams(-1,-2));
                }else{
                    LinearLayout.LayoutParams first=new LinearLayout.LayoutParams(0,-2,1);
                    first.setMarginEnd(dp(6));
                    header.addView(filters,first);
                    header.addView(ownImage,new LinearLayout.LayoutParams(0,-2,1));
                }
                panel.addView(header,new LinearLayout.LayoutParams(-1,-2));
                panel.addView(feedback);
                rows.addView(remote);
            }
            panel.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
            if(compare)panel.addView(launchbox,new LinearLayout.LayoutParams(-1,-2));
            gallery=new AlertDialog.Builder(MakerActivity.this)
                .setTitle(compare?"Portadas":"Diseños sin internet").setView(panel).setNegativeButton("Volver",null)
                .create();
            use=(png,credit)->{result.accept(png,credit);gallery.dismiss();};
            if(compare){
                filters.setOnClickListener(v->chooseSuggestionSources(this));
                ownImage.setOnClickListener(v->{gallery.dismiss();chooseOwnImage.run();});
                launchbox.setOnClickListener(v->startLaunchBox(stage,owner,search,use,
                    stage.lastCoverTitle==null?stage.coverIdentity.suggestedQuery(title,stage.patch!=null):stage.lastCoverTitle));
            }

            galleryHeading(rows,compare?"Diseños sin internet":"Elige un diseño");
            CoverIdentity.Art art=stage.coverIdentity.art(title,stage.patch!=null);
            LinearLayout row=null;
            for(int i=0;i<CoverGalleryPlan.LOCAL_LABELS.length;i++){
                if(i%2==0)row=galleryRow(rows);
                String label=CoverGalleryPlan.LOCAL_LABELS[i];
                CoverTile tile=new CoverTile(row,label,"Original");
                try{
                    byte[] png=CoverCatalog.originalIcon(art,i);
                    tile.show(png,"Original",()->showCoverPreview(stage,owner,label+" · "+labelText(title),"Diseño original",
                        CoverCatalog.ORIGINAL_CREDIT,png,CoverCatalog.ORIGINAL_CREDIT,use));
                }catch(IOException ex){tile.label.setText(label+"\nNo disponible");}
            }
            if(CoverGalleryPlan.LOCAL_LABELS.length%2!=0)gallerySpacer(row);
            gallery.setOnDismissListener(d->{opened=false;cancelTasks();});
        }
        void open(){
            if(!coverDialogActive(stage,owner))return;
            opened=true;
            gallery.show();
            if(compare)render(0);
        }
        private Button galleryAction(String title){
            Button button=optionButton(title);
            button.setMinWidth(0);button.setMinimumWidth(0);
            button.setPaddingRelative(dp(8),dp(4),dp(8),dp(4));
            return button;
        }
        boolean isOpen(){return opened&&gallery.isShowing()&&coverDialogActive(stage,owner);}
        void cancelTasks(){
            searchEpoch++;
            stage.coverComparison.cancelSearch(searchLease);
            searchLease=null;
            for(java.util.concurrent.Future<?> task:tasks)task.cancel(true);
            tasks.clear();loadingBatches.clear();unavailableTiles.clear();
        }
        void load(java.util.EnumMap<CoverProvider,ProviderQuery> queries){
            if(queries.isEmpty()||!isOpen())return;
            cancelTasks();
            int epoch=searchEpoch;
            int[] remaining={queries.size()};
            java.util.EnumMap<CoverProvider,String> requested=new java.util.EnumMap<>(CoverProvider.class);
            for(java.util.Map.Entry<CoverProvider,ProviderQuery> item:queries.entrySet())
                requested.put(item.getKey(),item.getValue().comparisonKey);
            searchLease=stage.coverComparison.beginSearch(requested);
            render(remaining[0]);
            for(java.util.Map.Entry<CoverProvider,ProviderQuery> item:queries.entrySet()){
                CoverProvider provider=item.getKey();
                ProviderQuery query=item.getValue();
                tasks.add(coverWorkers.submit(()->{
                    CoverSearchResponse response=null;
                    CoverComparison.Failure reason=CoverComparison.Failure.UNAVAILABLE;
                    try{response=query.search.run();}
                    catch(Exception failure){reason=CoverComparison.Failure.from(failure);}
                    final CoverSearchResponse completed=response;
                    final CoverComparison.Failure sourceFailure=reason;
                    runOnUiThread(()->{
                        if(epoch!=searchEpoch||!isOpen())return;
                        if(completed==null)stage.coverComparison.failure(provider,query.comparisonKey,sourceFailure);
                        else stage.coverComparison.record(provider,query.comparisonKey,completed.cards,completed.note);
                        render(--remaining[0]);
                    });
                }));
            }
        }
        void setStatus(String message,boolean searching){
            status.setText(message);
            spinner.setVisibility(searching?View.VISIBLE:View.GONE);
            feedback.setVisibility(message.isEmpty()?View.GONE:View.VISIBLE);
        }
        void render(int pending){
            pendingSources=pending;
            remote.removeAllViews();boundTiles.clear();
            for(CoverComparison.Batch<CoverCatalog.Cover> batch:stage.coverComparison.groups())renderBatch(batch);
            refreshStatus();
        }
        void refreshStatus(){
            List<CoverComparison.Batch<CoverCatalog.Cover>> groups=stage.coverComparison.groups();
            int ready=0,waiting=0,unavailable=0;
            for(CoverComparison.Batch<CoverCatalog.Cover> batch:groups){
                boolean[] missing=unavailableTiles.get(batch);
                for(int i=0;i<batch.items.size();i++){
                    if(batch.previews[i]!=null)ready++;
                    else if(missing!=null&&missing[i])unavailable++;
                    else waiting++;
                }
            }
            boolean searching=pendingSources>0||waiting>0;
            setStatus(stage.coverComparison.status(ready,waiting,unavailable,pendingSources),searching);
        }
        private void renderBatch(CoverComparison.Batch<CoverCatalog.Cover> batch){
            galleryHeading(remote,batch.heading());
            LinearLayout row=null;
            CoverTile[] tiles=new CoverTile[batch.items.size()];
            boundTiles.put(batch,tiles);
            boolean[] missing=unavailableTiles.computeIfAbsent(batch,key->new boolean[tiles.length]);
            boolean permitDownload=batch.canFetchPreviews();
            for(int i=0;i<tiles.length;i++){
                if(!permitDownload&&batch.previews[i]==null)missing[i]=true;
                if(i%2==0)row=galleryRow(remote);
                CoverCatalog.Cover cover=batch.items.get(i);
                CoverTile tile=new CoverTile(row,cover.name(),missing[i]?"No disponible":"Cargando…");
                tiles[i]=tile;
                if(batch.previews[i]!=null)showComparedTile(this,batch,i,tile,cover,batch.previews[i]);
            }
            if(tiles.length%2!=0)gallerySpacer(row);
            if(tiles.length==0||!stage.coverComparison.canLoadPreviews(batch))return;
            int epoch=searchEpoch;
            // One batch load per generation. Bind to the current tiles even if another provider just finished.
            if(!loadingBatches.add(batch))return;
            // Snapshot the UI-owned previews, including images retained after a failed refresh.
            boolean[] needPreview=new boolean[tiles.length];
            boolean anyMissing=false;
            for(int i=0;i<tiles.length;i++){
                needPreview[i]=batch.previews[i]==null;
                anyMissing|=needPreview[i];
            }
            if(!anyMissing)return;
            tasks.add(coverWorkers.submit(()->CoverGalleryPlan.load(batch.items,i->needPreview[i],
                ()->!Thread.currentThread().isInterrupted(),
                cover->GameArtwork.fromImage(new ByteArrayInputStream(CoverCatalog.thumbnail(cover))),
                new CoverGalleryPlan.Events<CoverCatalog.Cover>(){
                    @Override public void ready(int i,CoverCatalog.Cover cover,byte[] png){
                        runOnUiThread(()->{
                            if(epoch!=searchEpoch||!isOpen()||!stage.coverComparison.isCurrent(batch))return;
                            batch.keepPreview(i,png);
                            CoverTile[] current=boundTiles.get(batch);
                            if(current!=null)showComparedTile(CoverGallery.this,batch,i,current[i],cover,png);
                            refreshStatus();
                        });
                    }
                    @Override public void throttled(){
                        runOnUiThread(()->{
                            if(epoch!=searchEpoch||!isOpen())return;
                            if(stage.coverComparison.thumbnailThrottled(batch))render(pendingSources);
                        });
                    }
                    @Override public void unavailable(int i,CoverCatalog.Cover cover){
                        runOnUiThread(()->{
                            if(epoch!=searchEpoch||!isOpen()||!stage.coverComparison.isCurrent(batch))return;
                            missing[i]=true;
                            CoverTile[] current=boundTiles.get(batch);
                            if(current!=null)current[i].label.setText(cover.name()+"\nNo disponible");
                            refreshStatus();
                        });
                    }
                })));
        }
    }

    private void startLaunchBox(Prepared stage,AlertDialog owner,Button search,CoverChoice result,String title){
        if(!coverDialogActive(stage,owner))return;
        LinearLayout queryBox=new LinearLayout(this);
        queryBox.setOrientation(LinearLayout.VERTICAL);
        queryBox.setPadding(coverDp(24),0,coverDp(24),0);
        EditText query=new EditText(this);
        query.setSingleLine(true);
        query.setHint("Título del juego");
        query.setContentDescription("Título para LaunchBox");
        query.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(120)});
        query.setText(title);
        queryBox.addView(query,new LinearLayout.LayoutParams(-1,-2));
        AlertDialog confirm=new AlertDialog.Builder(this).setTitle("LaunchBox dentro de Maker")
            .setMessage("Se enviará solo este título a LaunchBox para buscar en GBA.")
            .setView(queryBox).setNegativeButton("Volver",null).setPositiveButton("Abrir LaunchBox",null).create();
        if(confirm.getWindow()!=null)confirm.getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
        confirm.setOnShowListener(d->confirm.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            if(!coverDialogActive(stage,owner)){confirm.dismiss();return;}
            String chosen=query.getText().toString();
            if(LaunchBoxArtPolicy.searchUrl(chosen)==null){
                query.setError("Escribe un título, no un enlace ni una ruta.");
                return;
            }
            confirm.dismiss();
            LaunchBoxBrowser.show(this,chosen,(url,page,close)->previewLaunchBox(stage,owner,search,result,url,page,close));
        }));
        confirm.show();
    }

    private void previewLaunchBox(Prepared stage,AlertDialog owner,Button search,CoverChoice result,
                                  String url,String page,Runnable closeBrowser){
        if(!coverDialogActive(stage,owner)||!LaunchBoxArtPolicy.selectedImage(url,page,true))return;
        java.util.concurrent.atomic.AtomicBoolean waiting=new java.util.concurrent.atomic.AtomicBoolean(true);
        AlertDialog progress=new AlertDialog.Builder(this).setTitle("Cargando carátula…")
            .setMessage("Solo se carga la imagen que elegiste.")
            .setNegativeButton("Cancelar",null).create();
        java.util.concurrent.Future<?> task=coverWorkers.submit(()->{
            byte[] png=null;
            String error=null;
            try{png=LaunchBoxArtDownload.preview(url,page);}
            catch(IOException ex){error=message(ex);}
            final byte[] loaded=png;
            final String failed=error;
            runOnUiThread(()->{
                if(!waiting.getAndSet(false))return;
                progress.dismiss();
                if(!coverDialogActive(stage,owner))return;
                if(loaded==null){
                    coverError(stage,owner,search,"No pude abrir esa imagen directamente. "+failed);return;
                }
                String credit=LaunchBoxArtPolicy.credit(page,url);
                showCoverPreview(stage,owner,"¿Usar esta carátula?",null,credit,loaded,credit,(bytes,attribution)->{
                    result.accept(bytes,attribution);
                    closeBrowser.run();
                });
            });
        });
        progress.setOnDismissListener(d->{if(waiting.getAndSet(false))task.cancel(true);});
        progress.show();
    }

    private void showComparedTile(CoverGallery gallery,
                                  CoverComparison.Batch<CoverCatalog.Cover> batch,int index,CoverTile tile,
                                  CoverCatalog.Cover cover,byte[] png){
        String source=batch.source==CoverProvider.OPENVERSE?cover.sourceLabel():batch.source.label;
        String status=cover.editionLabel.isEmpty()?source+" · "+cover.shortLicense():cover.editionLabel+" · "+source;
        String preview=cover.editionLabel.isEmpty()?cover.name():cover.editionLabel+" · "+cover.name();
        tile.setRegion(cover.regionLabel);
        java.util.function.BooleanSupplier current=()->gallery.isOpen()
            &&gallery.stage.coverComparison.isCurrentPreview(batch,index,cover,png);
        tile.show(png,status,()->{
            if(!current.getAsBoolean())return;
            showCoverPreview(gallery.stage,gallery.owner,preview,cover.shortLicense(),
                batch.source.label+(cover.regionLabel.isEmpty()?"":" · "+cover.regionLabel)
                    +" · Confirma que sea la edición que buscabas.\n"+cover.attribution(),
                png,cover.attribution(),(bytes,credits)->{
                    if(current.getAsBoolean())gallery.use.accept(bytes,credits);
                });
        });
    }

    private int coverDp(int dp){return Math.round(dp*getResources().getDisplayMetrics().density);}
    private void galleryHeading(LinearLayout parent,String text){
        TextView heading=new TextView(this);
        heading.setText(text);
        heading.setTypeface(android.graphics.Typeface.DEFAULT,android.graphics.Typeface.BOLD);
        if(android.os.Build.VERSION.SDK_INT>=28)heading.setAccessibilityHeading(true);
        heading.setPadding(coverDp(6),coverDp(6),coverDp(6),coverDp(10));
        parent.addView(heading);
    }
    private LinearLayout galleryRow(LinearLayout parent){
        LinearLayout row=new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        parent.addView(row);
        return row;
    }
    private void gallerySpacer(LinearLayout row){row.addView(new View(this),new LinearLayout.LayoutParams(0,0,1));}

    private final class CoverTile {
        final LinearLayout item;
        final TextView label,meta,region;
        final android.widget.ImageView image;
        final String name;
        CoverTile(LinearLayout row,String name,String status){
            this.name=name;
            item=new LinearLayout(MakerActivity.this);
            item.setOrientation(LinearLayout.VERTICAL);
            item.setPadding(coverDp(6),coverDp(4),coverDp(6),coverDp(12));
            row.addView(item,new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1));
            image=new android.widget.ImageView(MakerActivity.this);
            image.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
            image.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            image.setBackgroundColor(0xff213039);
            item.addView(image,new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,coverDp(106)));
            label=new TextView(MakerActivity.this);
            label.setText(name);
            label.setMaxLines(2);
            label.setEllipsize(android.text.TextUtils.TruncateAt.END);
            label.setGravity(android.view.Gravity.CENTER);
            item.addView(label);
            meta=new TextView(MakerActivity.this);
            meta.setText(status);
            meta.setTextSize(12);
            meta.setGravity(android.view.Gravity.CENTER);
            item.addView(meta);
            region=new TextView(MakerActivity.this);
            region.setTextSize(12);
            region.setGravity(android.view.Gravity.CENTER);
            region.setVisibility(View.GONE);
            item.addView(region);
        }
        void setRegion(String label){
            region.setText(label);
            region.setVisibility(label.isEmpty()?View.GONE:View.VISIBLE);
        }
        void show(byte[] png,String status,Runnable onClick){
            image.setImageBitmap(android.graphics.BitmapFactory.decodeByteArray(png,0,png.length));
            meta.setText(status);
            item.setContentDescription(name+", "+status+(region.getText().length()==0?"":", "+region.getText())
                +", toca para ver y elegir");
            item.setFocusable(true);
            item.setOnClickListener(v->onClick.run());
            android.util.TypedValue value=new android.util.TypedValue();
            if(getTheme().resolveAttribute(android.R.attr.selectableItemBackground,value,true))
                item.setBackgroundResource(value.resourceId);
        }
    }

    private void coverError(Prepared stage,AlertDialog owner,Button search,String error){
        runOnUiThread(()->{
            if(!coverDialogActive(stage,owner))return;
            search.setEnabled(true);search.setText("Buscar portada");
            new AlertDialog.Builder(this).setMessage(error).setPositiveButton("Entendido",null).show();
        });
    }

    private void cancelPrepared(Prepared stage){
        if(prepared==stage){prepared=null;draft=null;delete(stage.game);}
        finishStatus("No se creó otra APK.");
    }

    private void confirmOptions(Prepared stage,Choice c)throws IOException{
        if(prepared!=stage)throw new IOException("Vuelve a elegir el juego.");
        PackageId.validateId(c.id);
        PackageId.validateLabel(c.label);
        if(!c.id.equals(stage.defaultId) && (!c.id.startsWith(CUSTOM_PREFIX)||c.id.length()==CUSTOM_PREFIX.length()))
            throw new IOException("Conserva el recomendado o usa "+CUSTOM_PREFIX+"un_nombre");
        String owner=getSharedPreferences("maker-package-owners",MODE_PRIVATE).getString(c.id,null);
        if(owner!=null&&!owner.equals(stage.sha))
            throw new IOException("Ese paquete ya pertenece a otro juego. Usa el recomendado u otro nombre.");
        prepared=null;draft=null;
        busy("Generando tu APK…");
        executor.execute(()->build(stage,c));
    }

    private void refreshHistory(){
        executor.execute(()->{
            final List<MakerHome.GameRow> rows=new ArrayList<>();
            String error=null;
            try{
                for(MakerHistory.Entry entry:history.list()){
                    Bitmap icon=null;
                    try{
                        HistoryCoverStore.Cover cover=savedCover(entry);
                        if(cover!=null)icon=BitmapFactory.decodeByteArray(cover.png,0,cover.png.length);
                    }catch(IOException | RuntimeException unavailable){/* Use a deterministic local fallback. */}
                    boolean customIcon=icon!=null;
                    if(icon==null)try{
                        byte[] fallback=GameArtwork.titleIcon(entry.displayName());
                        icon=BitmapFactory.decodeByteArray(fallback,0,fallback.length);
                    }catch(IOException | RuntimeException unavailable){/* MakerHome uses a system fallback. */}
                    rows.add(new MakerHome.GameRow(entry,icon,customIcon));
                }
            }catch(IOException | RuntimeException unreadable){error="No pude abrir el historial.";}
            final String warning=error;
            runOnUiThread(()->{
                if(!isFinishing()&&!isDestroyed())home.setGames(rows,warning,this::historyAction);
            });
        });
    }

    private void historyAction(MakerHistory.Entry entry,int action){
        if(controlsBusy)return;
        switch(action){
            case MakerHome.REBUILD: prepare(entry.romUri,entry.patchUri,entry,false); break;
            case MakerHome.EDIT: prepare(entry.romUri,entry.patchUri,entry,true); break;
            case MakerHome.PLAY: playHistory(entry); break;
            case MakerHome.FORGET:
                new AlertDialog.Builder(this).setTitle("¿Quitar del historial?")
                    .setMessage("La ROM, el parche y las partidas no se borrarán.")
                    .setNegativeButton("Cancelar",null).setPositiveButton("Quitar",(dialog,which)->{
                        busy("Quitando del historial…");
                        executor.execute(()->{
                            try{
                                history.forget(entry.id);
                                finishStatus("Juego quitado del historial.");
                                runOnUiThread(()->{if(!isFinishing()&&!isDestroyed())refreshHistory();});
                            }catch(IOException ex){finishStatus("No pude quitarlo del historial.");}
                        });
                    }).show();
                break;
            default: break;
        }
    }

    private void playHistory(MakerHistory.Entry entry){
        try{
            PackageId.validateId(entry.packageName);
            // Explicit, user-initiated launch does not require enumerating
            // installed apps or broad visibility permissions.
            Intent play=new Intent(Intent.ACTION_MAIN);
            play.addCategory(Intent.CATEGORY_LAUNCHER);
            play.setComponent(new ComponentName(entry.packageName,"com.gitsnup.mgbaandroid.DirectActivity"));
            play.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(play);
            home.playAttempt(entry.id,true);
        }catch(IOException | ActivityNotFoundException | SecurityException unavailable){
            home.playAttempt(entry.id,false);
            new AlertDialog.Builder(this).setTitle("No pude abrir el juego")
                .setMessage("Si aún no está instalado, regenera su APK e instálala desde Maker.")
                .setNegativeButton("Cancelar",null)
                .setPositiveButton("Regenerar APK",(d,w)->historyAction(entry,MakerHome.REBUILD))
                .show();
        }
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

    private void build(Prepared stage,Choice choice){
        File un=null,signed=null;
        try{
            un=File.createTempFile("unsigned-",".apk",getCacheDir());
            File folder=InstallArchiveProvider.directory(this);
            if(!folder.isDirectory() && !folder.mkdir())throw new IOException("No pude preparar la APK temporal");
            signed=File.createTempFile("signed-",".apk",folder);
            byte[] icon=choice.coverPng==null?GameArtwork.titleIcon(choice.label):choice.coverPng;
            try(InputStream tpl=getAssets().open("player.apk");
                    InputStream rom=new FileInputStream(stage.game);OutputStream out=new FileOutputStream(un)){
                TemplateApk.materialize(tpl,rom,out,manifest->PackageId.replace(manifest,choice.id,choice.label),
                    icon,HistoryCoverStore.apkCredits(choice.coverCredits),stage.coopRecord);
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
            if(choice.id.startsWith(CUSTOM_PREFIX)){
                android.content.SharedPreferences owners=getSharedPreferences("maker-package-owners",MODE_PRIVATE);
                String owner=owners.getString(choice.id,null);
                if((owner!=null&&!owner.equals(stage.sha)) ||
                        !owners.edit().putString(choice.id,stage.sha).commit())
                    throw new IOException("No pude reservar ese paquete sin riesgo de sobrescribir otro juego.");
            }
            boolean savedHistory=true;
            try{
                history.saveReplacing(stage.previous==null?null:stage.previous.id,
                    stage.rom,stage.romName,stage.patch,stage.patchName,null,
                    choice.label,choice.id,choice.coverPng,choice.coverCredits);
            }catch(IOException | RuntimeException e){savedHistory=false;}
            String safe=choice.label.replaceAll("[^\\p{L}\\p{N} _.-]","_").trim();
            final String displayName=(safe.isEmpty()?"Juego-GBA":safe)+"-GBA.apk";
            final String warning=savedHistory?"":choice.coverPng!=null
                ?" La APK tiene tu portada, pero no se pudo actualizar el historial."
                :" No se pudo actualizar el historial.";
            final File finished=signed;
            signed=null;
            runOnUiThread(()->{
                if(isFinishing()||isDestroyed()){delete(finished);return;}
                delete(pending);
                pending=finished;
                fileName=displayName;
                finishStatus("APK firmada. Puedes instalarla o guardar una copia."+warning);
                if(stage.previous!=null)home.noteGame(stage.previous.id,warning.isEmpty()?null:"No se pudo actualizar el historial.");
                refreshHistory();
                home.revealOutput();
            });
        }catch(Exception failure){finishStatus("No pude crear la APK: "+message(failure));}
        finally{delete(stage.game);delete(un);delete(signed);}
    }

    private void checkUpdates(boolean showResult){
        if(checkingUpdate || controlsBusy)return;
        checkingUpdate=true;
        update.setEnabled(false);
        if(showResult)status.setText("Buscando actualizaciones del Maker…");
        updates.execute(()->{
            MakerUpdates.Release found=null;String error=null;
            try{found=MakerUpdates.find(this);}
            catch(IOException | RuntimeException ex){error=message(ex);}
            final MakerUpdates.Release item=found;
            final String failure=error;
            runOnUiThread(()->{
                checkingUpdate=false;
                if(isFinishing()||isDestroyed())return;
                availableUpdate=item;
                refreshUpdate();
                if(showResult && !controlsBusy)status.setText(failure!=null
                        ?"No pude consultar las actualizaciones: "+failure:item==null
                        ?"Ya tienes la versión más reciente.":"Maker "+item.version+" está disponible.");
                offerUpdateWhenIdle();
            });
        });
    }

    private void offerUpdateWhenIdle(){
        MakerUpdates.Release release=availableUpdate;
        if(release==null || updatePromptShown || controlsBusy || !resumed ||
                prepared!=null || installing!=null || isFinishing() || isDestroyed())return;
        updatePromptShown=true;
        new AlertDialog.Builder(this).setTitle("Actualización disponible")
                .setMessage("Maker "+release.version+" está disponible. ¿Quieres descargarla? Android te pedirá confirmar la instalación.")
                .setNegativeButton("Ahora no",null)
                .setPositiveButton("Descargar",(dialog,which)->downloadUpdate(release)).show();
    }

    private void downloadUpdate(MakerUpdates.Release release){
        if(controlsBusy || installing!=null)return;
        busy("Descargando y verificando Maker "+release.version+"…");
        updates.execute(()->{
            try{
                final File verified=MakerUpdates.prepare(this,release);
                runOnUiThread(()->{
                    if(isFinishing()||isDestroyed()){delete(verified);return;}
                    updateArchive=verified;
                    if(resumed)requestInstall(verified);
                    else finishStatus("Actualización verificada. Toca Instalar actualización cuando vuelvas.");
                });
            }catch(IOException | RuntimeException ex){
                runOnUiThread(()->{
                    if(!isFinishing()&&!isDestroyed())finishStatus("No pude preparar la actualización: "+message(ex));
                });
            }
        });
    }

    private void refreshUpdate(){
        update.setEnabled(!controlsBusy&&!checkingUpdate);
        update.setText(updateArchive!=null?"Instalar actualización":availableUpdate==null
                ?"Buscar actualizaciones":"Descargar e instalar Maker "+availableUpdate.version);
    }

    @Override protected void onResume(){super.onResume();resumed=true;offerUpdateWhenIdle();}
    @Override protected void onPause(){resumed=false;super.onPause();}
    @Override protected void onDestroy(){
        if(installing==null)delete(updateArchive);
        if(prepared!=null){delete(prepared.game);prepared=null;draft=null;}
        updates.shutdown();
        executor.shutdown();
        coverWorkers.shutdownNow();
        super.onDestroy();
    }

    private void busy(String text){
        controlsBusy=true;
        pick.setEnabled(false);pickPatch.setEnabled(false);home.setGamesEnabled(false);save.setEnabled(false);install.setEnabled(false);refreshUpdate();status.setText(text);
    }
    private void ready(){
        controlsBusy=false;
        pick.setEnabled(true);pickPatch.setEnabled(true);home.setGamesEnabled(true);
        home.setOutputAvailable(pending!=null);save.setEnabled(pending!=null);install.setEnabled(pending!=null);
        refreshUpdate();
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
