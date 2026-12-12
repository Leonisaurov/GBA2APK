package com.gitsnup.mgbaandroid;

import android.app.Instrumentation;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

/** Offline inputs and real Player views/handlers. Nothing writes a catalog to production. */
public final class CheatProvenanceProbe extends Instrumentation {
    private static final String PACKAGE="app.gbamaker.exactcheatprovenancelab";
    private static final String ALPHA="Synthetic Alpha",BETA="Synthetic Beta",RENAMED="Synthetic Beta redacted title";
    private static final String SOURCE_A="Catalog A (synthetic)",SOURCE_B="Catalog B (synthetic)";
    private static final String FOREIGN="Foreign edition must stay invisible";
    private static final String CODE="82000100 0007";
    private static final Class<?> ACTIVITY=DirectActivity.class;
    private static final String SAVED_KEY="saved-library-v1";
    private interface Checked {void run()throws Exception;}
    private static void need(boolean pass,String phase){
        if(!pass)throw new AssertionError(phase);
    }
    private void main(Checked c)throws Exception{
        AtomicReference<Throwable> error=new AtomicReference<>();
        runOnMainSync(()->{try{c.run();}catch(Throwable ex){error.set(ex);}});
        if(error.get()!=null)throw new AssertionError("Player main-thread test seam",error.get());
    }
    private static Field field(Class<?> c,String name)throws Exception{
        Field f=c.getDeclaredField(name);f.setAccessible(true);return f;
    }
    private static String digest(File f)throws Exception{
        byte[] hash=MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(f.toPath()));
        StringBuilder out=new StringBuilder(64);
        for(byte b:hash)out.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
        return out.toString();
    }
    private static String row(CheatIndex.Cart cart,String name,String source){
        return cart.code+"\t"+cart.rev+"\t"+cart.size+"\t"+cart.sha+"\t0\t"+name+"\t"+CODE+"\t"+source+"\n";
    }
    private static List<CheatCatalog.Entry> rows(CheatIndex.Cart cart,CheatIndex.Cart other,boolean refreshed)throws Exception{
        String payload=CheatIndex.MAGIC+"\n"+(refreshed
            ?row(cart,RENAMED,SOURCE_B)+row(cart,ALPHA,SOURCE_A)
            :row(cart,ALPHA,SOURCE_A)+row(cart,BETA,SOURCE_B))+row(other,FOREIGN,"Other revision");
        List<CheatCatalog.Entry> out=CheatIndex.contribution(new ByteArrayInputStream(payload.getBytes(StandardCharsets.UTF_8)),cart);
        need(out.size()==2&&out.get(0).codes.equals(out.get(1).codes),"multi-source fixture or exact edition filtering");
        return out;
    }
    private static String words(CharSequence s){return s==null?"":s.toString();}
    private static AccessibilityNodeInfo rectNode(AccessibilityNodeInfo root,String value,boolean checkbox){
        if(root==null||!PACKAGE.equals(words(root.getPackageName())))return null;
        for(AccessibilityNodeInfo node:root.findAccessibilityNodeInfosByText(value)){
            if(!node.isVisibleToUser()||(!value.equals(words(node.getText()))&&!value.equals(words(node.getContentDescription()))))continue;
            if(!checkbox)return node;
            for(AccessibilityNodeInfo p=node;p!=null&&PACKAGE.equals(words(p.getPackageName()));p=p.getParent()){
                if(p.isVisibleToUser()&&p.isCheckable())return p;
            }
        }
        return null;
    }
    private AccessibilityNodeInfo find(String text,boolean checkbox,Boolean checked)throws Exception{
        long stop=SystemClock.uptimeMillis()+12000;
        do{
            AccessibilityNodeInfo n=rectNode(getUiAutomation().getRootInActiveWindow(),text,checkbox);
            if(n!=null&&(checked==null||n.isChecked()==checked))return n;
            SystemClock.sleep(120);
        }while(SystemClock.uptimeMillis()<stop);
        throw new AssertionError("Expected visible owned text/state: "+text+" / "+checked);
    }
    private void tap(AccessibilityNodeInfo node){
        Rect bounds=new Rect();node.getBoundsInScreen(bounds);
        need(!bounds.isEmpty()&&bounds.left>=0&&bounds.top>=0,"invalid fixture touch bounds");
        long at=SystemClock.uptimeMillis();
        for(int action:new int[]{MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP}){
            MotionEvent e=MotionEvent.obtain(at,SystemClock.uptimeMillis(),action,bounds.centerX(),bounds.centerY(),0);
            e.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            try{sendPointerSync(e);}finally{e.recycle();}
        }
    }
    private void absent(String name){
        need(rectNode(getUiAutomation().getRootInActiveWindow(),name,false)==null,"unexpected visible "+name);
    }
    private void phase(String name){
        Bundle update=new Bundle();
        update.putString("maker_cheat_provenance_stage",name);
        android.util.Log.i("MakerCheatProbe",name);
        sendStatus(1,update);
    }
    private void verify(DirectActivity a)throws Exception{
        Field installed=field(ACTIVITY,"cheatCart"),library=field(ACTIVITY,"savedCheats"),prefs=field(ACTIVITY,"cheatPrefs");
        long deadline=SystemClock.uptimeMillis()+18000;
        CheatIndex.Cart[] cs=new CheatIndex.Cart[1];
        StoredCheats[] sb=new StoredCheats[1];
        do{
            main(()->{cs[0]=(CheatIndex.Cart)installed.get(a);sb[0]=(StoredCheats)library.get(a);});
            if(cs[0]!=null&&sb[0]!=null)break;
            SystemClock.sleep(100);
        }while(SystemClock.uptimeMillis()<deadline);
        CheatIndex.Cart cart=cs[0];
        File original=new File(a.getFilesDir(),"cartridge.gba");
        need(cart!=null&&sb[0]!=null&&sb[0].entries().isEmpty()&&cart.size==512&&cart.rev==1
             &&"QACA".equals(cart.code)&&digest(original).equals(cart.sha),"authored native Player startup");
        phase("authored native cart ready");
        CheatIndex.Cart other=new CheatIndex.Cart(cart.code,cart.rev+1,cart.size,
            "1111111111111111111111111111111111111111111111111111111111111111");
        String returnState="Exact synthetic catalog · "+cart.code+" · rev. "+cart.rev;
        Class<?> result=Class.forName(ACTIVITY.getName()+"$CheatResults");
        Constructor<?> ctor=result.getDeclaredConstructor(List.class,String.class,String.class,CheatProviders.Provider.class,CheatIndex.Cart.class);
        ctor.setAccessible(true);
        Method show=ACTIVITY.getDeclaredMethod("showCheatChoices",result);show.setAccessible(true);
        Object first=ctor.newInstance(rows(cart,other,false),returnState,null,CheatProviders.LIBRETRO,cart);
        Object refresh=ctor.newInstance(rows(cart,other,true),returnState,null,CheatProviders.LIBRETRO,cart);
        Object foreign=ctor.newInstance(rows(other,cart,false),"Outside selected edition",null,CheatProviders.LIBRETRO,other);
        Field last=field(ACTIVITY,"lastCheatResults");
        main(()->{show.invoke(a,first);});
        find(returnState,false,null);
        phase("chooser opened");
        find(ALPHA,true,false);
        tap(find(BETA,true,false));
        find(BETA,true,true);
        find(ALPHA,true,false);absent(FOREIGN);
        main(()->{
            // Same-code foreign edition result may not replace the actual view.
            show.invoke(a,foreign);
            need(last.get(a)==first,"foreign results replaced current cart dialog");
            // Delivery only: no network fetch/call. Production performs all adoption on tap.
            field(result,"pending").set(first,refresh);
            Method changed=result.getDeclaredMethod("changed");changed.setAccessible(true);changed.invoke(first);
        });
        absent("Outside selected edition");
        phase("first offer and foreign edition checked");
        tap(find("Ver nuevos",false,null));
        find(RENAMED,true,true);
        find(ALPHA,true,false);
        absent(BETA);
        phase("refresh retained provenance");
        tap(find("Seleccionar todos",false,null));
        find(ALPHA,true,true);find(RENAMED,true,true);
        tap(find("Guardar apagados",false,null));
        find("Trucos",false,null);
        phase("save invoked");
        find(RENAMED,false,null);
        absent(ALPHA);
        String provenance="Archivo local · "+SOURCE_B+" · QACA · rev. 1";
        find("Apagado · "+provenance,false,null);
        main(()->{
            SharedPreferences saved=(SharedPreferences)prefs.get(a);
            StoredCheats fromDisk=StoredCheats.decode(saved.getString(SAVED_KEY,""));
            List<StoredCheats.Entry> stored=fromDisk.entries();
            need(stored.size()==1&&stored.get(0).source.equals(provenance)&&stored.get(0).codes.equals(CODE)
                &&stored.get(0).name.equals(RENAMED)&&stored.get(0).format==0,"one exact source-preserving persisted code");
            for(long id:(long[])field(ACTIVITY,"activeCheats").get(a))need(id==0,"a stored code became live");
            SharedPreferences foreignPrefs=a.getSharedPreferences("cheats-"+other.sha,0);
            need(!foreignPrefs.contains(SAVED_KEY),"synthetic foreign-edition preference wrote data");
        });
        need(digest(original).equals(cart.sha),"changing cheats changed the fixture cartridge");
    }
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    @Override public void onStart(){
        Bundle done=new Bundle();int status=0;
        DirectActivity activity=null;
        try{
            Intent go=new Intent(getTargetContext(),DirectActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            phase("launching Player");
            activity=(DirectActivity)startActivitySync(go);
            verify(activity);
            phase("all assertions passed, finishing Player");
            done.putString("maker_cheat_provenance","MAKER_CHEAT_PROVENANCE_EXACT_AOSP_OK");
            status=-1;
        }catch(Throwable t){
            android.util.Log.e("MakerCheatProbe","Assertion or instrumentation failure",t);
            done.putString("maker_cheat_provenance_failure",android.util.Log.getStackTraceString(t));
        }
        finally{
            if(activity!=null){DirectActivity close=activity;runOnMainSync(close::finish);}
            finish(status,done);
        }
    }
}
