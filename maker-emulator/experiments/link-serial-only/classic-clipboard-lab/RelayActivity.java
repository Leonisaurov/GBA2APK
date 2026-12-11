package app.gbamaker.classicclipboardlab;

import android.app.Activity;
import android.content.*;
import android.os.Bundle;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Test-only stand-in for out-of-band messaging. The generated Player is not instrumented. */
public final class RelayActivity extends Activity {
    final String PREFIX="CB1\\.[A-Za-z0-9_-]{43}\\.[A-Za-z0-9_-]{32}";
    TextView state;
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        if(!"true".equals(getIntent().getStringExtra("disposable"))) {finish();return;}
        LinearLayout root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        setContentView(root);
        state=new TextView(this);
        state.setText("CLIPBOARD_RELAY_READY");
        root.addView(state);
        button(root,"Leer copia del Player",()->read(true));
        button(root,"Preparar copia para invitado",this::write);
        button(root,"Verificar copia retirada",()->read(false));
        button(root,"Poner copia ajena",this::setForeign);
        button(root,"Verificar copia ajena",this::verifyForeign);
        button(root,"Volver al Player",this::finish);
    }
    private void button(LinearLayout root,String text,Runnable action){
        Button b=new Button(this);b.setAllCaps(false);b.setText(text);b.setOnClickListener(v->action.run());
        root.addView(b);
    }
    private void read(boolean transfer){
        ClipboardManager c=getSystemService(ClipboardManager.class);
        if(!hasWindowFocus()||c==null){state.setText("CLIPBOARD_NOT_FOREGROUND");return;}
        ClipDescription d=c.getPrimaryClipDescription();
        if(!transfer){
            state.setText(d==null||d.getLabel()==null||!d.getLabel().toString().startsWith("Link Bluetooth ")?
                "CLIPBOARD_OWNED_INVITE_REMOVED":"CLIPBOARD_OWNED_INVITE_RETAINED");
            return;
        }
        if(d==null||d.getLabel()==null||!d.getLabel().toString().startsWith("Link Bluetooth ")||
            d.getExtras()==null||!d.getExtras().getBoolean("android.content.extra.IS_SENSITIVE",false)){
            state.setText("CLIPBOARD_COPY_NOT_SENSITIVE");return;
        }
        ClipData data=c.getPrimaryClip();
        if(data==null||data.getItemCount()!=1){state.setText("CLIPBOARD_ITEM_MISSING");return;}
        CharSequence v=data.getItemAt(0).getText();
        if(v==null||v.length()!=80||!v.toString().matches(PREFIX)){state.setText("CLIPBOARD_ITEM_MISMATCH");return;}
        try(OutputStream out=openFileOutput("copy-out",MODE_PRIVATE)){
            out.write(v.toString().getBytes(StandardCharsets.US_ASCII));
            state.setText("CLIPBOARD_OUT_READY");
        }catch(IOException ignored){state.setText("CLIPBOARD_OUT_FAILED");}
    }
    private void setForeign(){
        ClipboardManager c=getSystemService(ClipboardManager.class);
        if(c==null||!hasWindowFocus()){state.setText("CLIPBOARD_NOT_FOREGROUND");return;}
        c.setPrimaryClip(ClipData.newPlainText("Texto ajeno del arnés","texto ajeno sin invitación"));
        state.setText("CLIPBOARD_FOREIGN_READY");
    }
    private void verifyForeign(){
        ClipboardManager c=getSystemService(ClipboardManager.class);
        if(c==null||!hasWindowFocus()){state.setText("CLIPBOARD_NOT_FOREGROUND");return;}
        ClipData clip=c.getPrimaryClip();
        state.setText(clip!=null&&clip.getItemCount()==1&&"texto ajeno sin invitación".contentEquals(
            clip.getItemAt(0).getText()==null?"":clip.getItemAt(0).getText())?
            "CLIPBOARD_FOREIGN_PRESERVED":"CLIPBOARD_FOREIGN_LOST");
    }
    private void write(){
        ClipboardManager c=getSystemService(ClipboardManager.class);
        if(!hasWindowFocus()||c==null){state.setText("CLIPBOARD_NOT_FOREGROUND");return;}
        File f=new File(getFilesDir(),"copy-in");
        byte[] value=new byte[80];
        try(DataInputStream in=new DataInputStream(new FileInputStream(f))){
            if(!f.delete())throw new IOException();
            in.readFully(value);
            String code=new String(value,StandardCharsets.US_ASCII);
            if(in.read()!=-1||!code.matches(PREFIX))throw new IOException();
            ClipData clip=ClipData.newPlainText("Mensaje de invitación de prueba",code);
            android.os.PersistableBundle flags=new android.os.PersistableBundle();
            flags.putBoolean("android.content.extra.IS_SENSITIVE",true);clip.getDescription().setExtras(flags);
            c.setPrimaryClip(clip);
            state.setText("CLIPBOARD_IN_READY");
        }catch(IOException ignored){state.setText("CLIPBOARD_IN_FAILED");}
        finally{Arrays.fill(value,(byte)0);}
    }
}
