package app.gbamaker.maker;

import android.app.Activity;
import android.app.Dialog;
import android.graphics.Color;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.ByteArrayInputStream;

/** User-directed public navigation only: no DOM reading, JavaScript, or Android bridge. */
final class LaunchBoxBrowser {

    @FunctionalInterface interface Selection { void choose(String image,String page,Runnable closeBrowser); }
    private LaunchBoxBrowser(){}

    static void show(Activity activity,String title,Selection action){
        final String startUrl=LaunchBoxArtPolicy.searchUrl(title);
        if(startUrl==null||activity.isFinishing()||activity.isDestroyed())return;
        final float density=activity.getResources().getDisplayMetrics().density;
        Dialog dialog=new Dialog(activity);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout root=new LinearLayout(activity);root.setOrientation(LinearLayout.VERTICAL);
        LinearLayout toolbar=new LinearLayout(activity);
        TextView hint=new TextView(activity);
        String instructions="Toca una portada";
        hint.setText(instructions);
        hint.setPadding((int)(12*density),0,(int)(12*density),(int)(4*density));
        Button back=new Button(activity);back.setText("Atrás");back.setAllCaps(false);toolbar.addView(back);
        Button home=new Button(activity);home.setText("Resultados");home.setAllCaps(false);toolbar.addView(home);
        Button close=new Button(activity);close.setText("Cerrar LaunchBox");close.setAllCaps(false);toolbar.addView(close);
        root.addView(toolbar);root.addView(hint);
        WebView web=new WebView(activity);
        web.setBackgroundColor(Color.WHITE);
        root.addView(web,new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,0,1));
        WebSettings options=web.getSettings();
        // Honor the site's width=device-width metadata; fit older, fixed-width pages on entry.
        options.setUseWideViewPort(true);
        options.setLoadWithOverviewMode(true);
        options.setSupportZoom(true);
        options.setBuiltInZoomControls(true);
        options.setDisplayZoomControls(false);
        options.setJavaScriptEnabled(false);
        options.setDomStorageEnabled(false);
        options.setAllowContentAccess(false);
        options.setAllowFileAccess(false);
        options.setAllowFileAccessFromFileURLs(false);
        options.setAllowUniversalAccessFromFileURLs(false);
        options.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        options.setSupportMultipleWindows(false);
        options.setJavaScriptCanOpenWindowsAutomatically(false);
        options.setMediaPlaybackRequiresUserGesture(true);
        options.setGeolocationEnabled(false);
        options.setSafeBrowsingEnabled(true);
        options.setSaveFormData(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setDownloadListener((url,ua,suggested,mime,len)->hint.setText("La descarga de archivos no está habilitada. Elige una imagen directa."));

        final String[] lastPage={startUrl}, selected={null};
        final long[] selectedAt={0L};
        java.util.function.BiPredicate<String,Boolean> choose=(url,gesture)->{
            if(!dialog.isShowing()||!LaunchBoxArtPolicy.selectedImage(url,lastPage[0],gesture))return false;
            long now=android.os.SystemClock.elapsedRealtime();
            if(url.equals(selected[0])&&now-selectedAt[0]<650)return true;
            selected[0]=url;selectedAt[0]=now;
            action.choose(url,lastPage[0],dialog::dismiss);
            return true;
        };
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
                String url=request.getUrl().toString();
                if(!request.isForMainFrame())return !LaunchBoxArtPolicy.resource(url);
                if(LaunchBoxArtPolicy.directImage(url)){
                    if(!choose.test(url,request.hasGesture()&&!request.isRedirect()))
                        hint.setText("Selecciona tú una carátula para ver la vista previa.");
                    return true;
                }
                if(!LaunchBoxArtPolicy.page(url)){
                    hint.setText("Solo se abren páginas públicas de LaunchBox en esta vista.");
                    return true;
                }
                return false;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView ignored,WebResourceRequest request){
                String url=request.getUrl().toString();
                if(LaunchBoxArtPolicy.responsiveCss(url,request.isForMainFrame(),request.getMethod())){
                    try{
                        // Match the site's SRI bytes without contacting the CDN. Keep CORS scoped to LaunchBox.
                        return new WebResourceResponse("text/css","utf-8",200,"OK",
                            java.util.Collections.singletonMap("Access-Control-Allow-Origin",
                                "https://gamesdb.launchbox-app.com"),
                            activity.getAssets().open(LaunchBoxArtPolicy.CSS_ASSET));
                    }catch(java.io.IOException missing){/* Continue to the same deny response as all third-party URLs. */}
                }
                return LaunchBoxArtPolicy.resource(url)?null:
                    new WebResourceResponse("text/plain","utf-8",new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap favicon){
                if(!LaunchBoxArtPolicy.page(url)){
                    view.stopLoading();
                    hint.setText("No se abrió un destino ajeno a LaunchBox.");
                    return;
                }
                lastPage[0]=url;
                hint.setText(instructions);
            }
        });

        web.setOnLongClickListener(v->{
            WebView.HitTestResult hit=web.getHitTestResult();
            if(hit!=null&&(hit.getType()==WebView.HitTestResult.IMAGE_TYPE||hit.getType()==WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE)){
                if(!choose.test(hit.getExtra(),true))
                    hint.setText("Abre esa imagen a tamaño completo para elegir el enlace directo.");
                return true;
            }
            return false;
        });

        // A static, unlinked IMG needs no JavaScript and has no navigation callback.
        // Only a stationary single-pointer tap on it can request a preview; scroll, hold and redirects cannot.
        int slop=ViewConfiguration.get(activity).getScaledTouchSlop();
        final float[] start={0,0};
        final boolean[] tap={false};
        web.setOnTouchListener((v,event)->{
            switch(event.getActionMasked()){
                case MotionEvent.ACTION_DOWN:
                    start[0]=event.getX();start[1]=event.getY();tap[0]=true;break;
                case MotionEvent.ACTION_MOVE:
                    if(Math.abs(event.getX()-start[0])>slop||Math.abs(event.getY()-start[1])>slop)tap[0]=false;
                    break;
                case MotionEvent.ACTION_CANCEL:
                case MotionEvent.ACTION_POINTER_DOWN:tap[0]=false;break;
                case MotionEvent.ACTION_UP:
                    boolean intended=tap[0]&&event.getEventTime()-event.getDownTime()<ViewConfiguration.getLongPressTimeout();
                    tap[0]=false;
                    if(intended){
                        final String origin=lastPage[0];
                        web.post(()->{
                            if(!dialog.isShowing()||!origin.equals(lastPage[0]))return;
                            WebView.HitTestResult hit=web.getHitTestResult();
                            if(hit!=null&&hit.getType()==WebView.HitTestResult.IMAGE_TYPE)choose.test(hit.getExtra(),true);
                        });
                    }
                    break;
                default:break;
            }
            return false;
        });
        back.setOnClickListener(v->{if(web.canGoBack())web.goBack();else dialog.dismiss();});
        home.setOnClickListener(v->web.loadUrl(startUrl));
        close.setOnClickListener(v->dialog.dismiss());
        dialog.setContentView(root);
        dialog.setOnDismissListener(d->{
            web.stopLoading();
            root.removeView(web);
            web.setOnTouchListener(null);
            web.setOnLongClickListener(null);
            web.removeAllViews();
            web.destroy();
        });
        dialog.show();
        if(dialog.getWindow()!=null)dialog.getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);
        web.loadUrl(startUrl);
    }
}
