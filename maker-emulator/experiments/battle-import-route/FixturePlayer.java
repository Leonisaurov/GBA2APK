package app.gbamaker.maker;

import android.app.Activity;
import android.os.Bundle;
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
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        TextView status=new TextView(this);
        status.setText(admit()?"Perfil sintético admitido":"Perfil sintético rechazado");
        setContentView(status);
    }
}
