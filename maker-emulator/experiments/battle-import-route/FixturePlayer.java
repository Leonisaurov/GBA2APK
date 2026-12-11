package app.gbamaker.maker;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.widget.TextView;
import java.io.*;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;

/** Android capability verifier only: no emulator, execution, JNI or Link. */
public final class FixturePlayer extends Activity {
    private byte[] exact(String asset,int limit)throws IOException {
        try(InputStream stream=getAssets().open(asset);ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[256];
            for(int n;(n=stream.read(buf))!=-1;){
                if(n+out.size()>limit)throw new IOException("oversized fixture");
                out.write(buf,0,n);
            }
            return out.toByteArray();
        }
    }
    private boolean admit(){
        try {
            MessageDigest sha=MessageDigest.getInstance("SHA-256");
            long size=0;
            try(InputStream in=getAssets().open("game.gba")){
                byte[] tmp=new byte[65536];
                for(int n;(n=in.read(tmp))!=-1;){
                    if((size+=n)>16L*1024*1024)return false;
                    sha.update(tmp,0,n);
                }
            }
            PublicKey pinned=KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(exact("lab-runtime.spki",91)));
            return PrivateBattleImport.verify(exact("private-battle.cap",136),pinned,sha.digest(),size)!=null;
        }catch(IOException|GeneralSecurityException e){return false;}
    }
    private String runId;
    private boolean focusReported;
    private void stage(String value){
        if(runId!=null)Log.i("MakerBattleFixture","LAB "+runId+" "+value);
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        String raw=getIntent().getStringExtra("fixture_run_id");
        if(raw!=null&&raw.matches("[0-9a-f]{24}"))runId=raw;
        stage("CREATE");
        TextView status=new TextView(this);
        status.setTextColor(Color.BLACK);status.setBackgroundColor(Color.WHITE);
        status.setTextSize(22);status.setGravity(Gravity.CENTER);
        status.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        status.setText("Verificando perfil sintético");
        setContentView(status);
        // Preserve the launcher's first draw even if synthetic asset I/O is slow.
        new Thread(()->{
            boolean accepted=admit();
            runOnUiThread(()->{
                if(isDestroyed()||isFinishing())return;
                status.setText(accepted?"Perfil sintético admitido":"Perfil sintético rechazado");
                stage(accepted?"VERIFY_ACCEPT":"VERIFY_REJECT");
            });
        },"fixture-capability").start();
    }
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if(focused&&!focusReported){focusReported=true;stage("FOCUS");}
    }
}
