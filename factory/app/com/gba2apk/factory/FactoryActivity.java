package com.gba2apk.factory;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.view.View;
import android.widget.*;
import java.io.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.concurrent.*;

/** Pick a local cartridge, build locally, and export the signed artifact. */
public final class FactoryActivity extends Activity {
    private static final int PICK_ROM=1,PICK_PROFILE=2,EXPORT=3;
    private static final String ALIAS="gba2apk-game-signing-v1";
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private Uri input,profile;
    private volatile File pending;
    private volatile long generation;
    private TextView rom,config,status;
    private Button choose,profileButton,demoButton,build,save;
    private EditText limit;
    private CheckBox detachedMode;

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        LinearLayout page=new LinearLayout(this);page.setOrientation(LinearLayout.VERTICAL);
        int pad=(int)(24*getResources().getDisplayMetrics().density);page.setPadding(pad,pad,pad,pad);
        ScrollView scroll=new ScrollView(this);scroll.addView(page);setContentView(scroll);
        TextView title=new TextView(this);title.setText("GBA2APK · Fábrica");title.setTextSize(26);page.addView(title);
        TextView lead=new TextView(this);lead.setText("Elige una ROM local. Se genera un APK independiente firmado en este teléfono, sin conexión.");
        lead.setTextSize(16);page.addView(lead);
        rom=new TextView(this);rom.setText("No se ha elegido una ROM");page.addView(rom);
        choose=button(page,"Elegir .gba",new View.OnClickListener(){public void onClick(View v){pick(PICK_ROM);}});
        config=new TextView(this);config.setText("Perfil: automático (sin ayudas específicas del cartucho)");page.addView(config);
        profileButton=button(page,"Elegir perfil .json (opcional)",new View.OnClickListener(){public void onClick(View v){pick(PICK_PROFILE);}});
        button(page,"Quitar perfil",new View.OnClickListener(){public void onClick(View v){profile=null;config.setText("Perfil: automático");}});
        limit=new EditText(this);limit.setSingleLine(true);limit.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
        limit.setText("6000");limit.setHint("Límite de bloques (100 a 100000)");page.addView(limit);
        detachedMode=new CheckBox(this);
        detachedMode.setText("Generar sin incluir la ROM (experimental)");
        detachedMode.setChecked(true);
        page.addView(detachedMode);
        demoButton=button(page,"Usar ROM de demostración",new View.OnClickListener(){public void onClick(View v){
            input=Uri.parse("gba-demo:local");
            rom.setText("Demostración incluida (sin juego comercial)");build.setEnabled(true);
        }});
        build=button(page,"Generar APK",new View.OnClickListener(){public void onClick(View v){make();}});
        save=button(page,"Guardar APK",new View.OnClickListener(){public void onClick(View v){saveAs();}});
        status=new TextView(this);status.setTextIsSelectable(true);
        status.setText("La aplicación no instala ni ejecuta el APK al generarlo.");page.addView(status);
        build.setEnabled(false);save.setEnabled(false);
    }
    private Button button(LinearLayout p,String label,View.OnClickListener listener){
        Button b=new Button(this);b.setText(label);b.setOnClickListener(listener);p.addView(b);return b;
    }
    private void pick(int code){
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("*/*");
        startActivityForResult(i,code);
    }
    private void saveAs(){
        if(pending==null)return;
        Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("application/vnd.android.package-archive");i.putExtra(Intent.EXTRA_TITLE,"Juego-GBA.apk");
        startActivityForResult(i,EXPORT);
    }
    private String label(Uri uri){
        try(android.database.Cursor cursor=getContentResolver().query(uri,new String[]{android.provider.OpenableColumns.DISPLAY_NAME},null,null,null)){
            if(cursor!=null&&cursor.moveToFirst())return cursor.getString(0);
        }catch(RuntimeException ignored){}
        return "archivo elegido";
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(result!=RESULT_OK||data==null||data.getData()==null)return;
        final Uri uri=data.getData();
        if(code==PICK_ROM){input=uri;rom.setText(label(uri));build.setEnabled(true);}
        else if(code==PICK_PROFILE){profile=uri;config.setText("Perfil: "+label(uri));}
        else if(code==EXPORT&&pending!=null){
            final File from=pending;
            worker.submit(new Runnable(){public void run(){
                try(InputStream in=new FileInputStream(from);OutputStream out=getContentResolver().openOutputStream(uri,"w")){
                    if(out==null)throw new IOException("No se pudo abrir el destino");
                    byte[] b=new byte[16384];int n;while((n=in.read(b))!=-1)out.write(b,0,n);
                    message(generation,"APK exportado. Puedes abrirlo desde Archivos para instalarlo.",false);
                }catch(Exception e){message(generation,"Error al guardar: "+e.getMessage(),false);}
            }});
        }
    }
    private static KeyStore signing() throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
        if(!store.containsAlias(ALIAS)){
            KeyPairGenerator gen=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA,"AndroidKeyStore");
            gen.initialize(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_SIGN|KeyProperties.PURPOSE_VERIFY)
                .setKeySize(2048).setDigests(KeyProperties.DIGEST_SHA256,KeyProperties.DIGEST_SHA512)
                .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1,KeyProperties.SIGNATURE_PADDING_RSA_PSS)
                .setCertificateSubject(new javax.security.auth.x500.X500Principal("CN=GBA2APK Local Game"))
                .setCertificateNotAfter(new java.util.Date(System.currentTimeMillis()+3650L*86400000)).build());
            gen.generateKeyPair();store.load(null);
        }
        return store;
    }
    private void message(final long job,final String s,final boolean end){
        runOnUiThread(new Runnable(){public void run(){
            if(job!=generation||isDestroyed())return;
            status.setText(s);
            if(end){build.setEnabled(input!=null);choose.setEnabled(true);profileButton.setEnabled(true);demoButton.setEnabled(true);save.setEnabled(pending!=null);}
        }});
    }
    private void make(){
        if(input==null||!build.isEnabled())return;
        final Uri source=input,p=profile; final int budget;
        final boolean detached=detachedMode.isChecked();
        try{budget=Integer.parseInt(limit.getText().toString());if(budget<100||budget>100000)throw new NumberFormatException();}
        catch(NumberFormatException e){status.setText("Introduce un límite entre 100 y 100000.");return;}
        final long job=++generation;
        build.setEnabled(false);choose.setEnabled(false);profileButton.setEnabled(false);demoButton.setEnabled(false);save.setEnabled(false);
        status.setText("Preparando el compilador…");
        worker.submit(new Runnable(){public void run(){
            File output=null;
            try{
                output=File.createTempFile("game-",".apk",getCacheDir());
                final KeyStore keys=signing();
                byte[] profileBytes=p==null?null:Factory.bytes(getContentResolver().openInputStream(p),1024*1024);
                String pkg=Factory.convert("gba-demo".equals(source.getScheme())?getAssets().open("demo.gba"):
                    getContentResolver().openInputStream(source),getAssets().open("compiler.zip"),
                    profileBytes,getCacheDir(),output,(PrivateKey)keys.getKey(ALIAS,null),
                    (X509Certificate)keys.getCertificate(ALIAS),budget,detached,new Factory.Progress(){
                        @Override public void report(String s){message(job,s,false);}
                    },new Factory.Preflight(){
                        @Override public void verify(java.nio.file.Path classes,java.util.List<java.nio.file.Path> dex,
                                java.nio.file.Path resources,byte[] rom,Factory.Progress report)throws Exception{
                            java.nio.ByteBuffer[] buffers=new java.nio.ByteBuffer[dex.size()];
                            for(int i=0;i<buffers.length;i++)buffers[i]=java.nio.ByteBuffer.wrap(java.nio.file.Files.readAllBytes(dex.get(i)));
                            ClassLoader parent=FactoryActivity.class.getClassLoader();
                            ClassLoader loader;
                            if(buffers.length==1)loader=new dalvik.system.InMemoryDexClassLoader(buffers[0],parent);
                            else if(android.os.Build.VERSION.SDK_INT>=27)
                                loader=new dalvik.system.InMemoryDexClassLoader(buffers,parent);
                            else throw new IOException("Esta ROM necesita Android 8.1 o posterior para la prueba de arranque.");
                            Factory.testFrames(loader,rom,resources,report);
                        }
                    });
                if(pending!=null)pending.delete();
                pending=output;
                message(job,"APK firmado: "+pkg+"\nPulsa Guardar APK para exportarlo.",true);
            }catch(Exception|LinkageError e){
                if(output!=null)output.delete();
                message(job,"No se generó un APK: "+e.getMessage(),true);
            }
        }});
    }
    @Override public void onDestroy(){worker.shutdown();super.onDestroy();}
}
