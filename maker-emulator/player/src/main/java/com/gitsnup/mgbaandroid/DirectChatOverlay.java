package com.gitsnup.mgbaandroid;

import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;

/** Local Android presentation only, receiving an already verified/canonical Owner event. */
final class DirectChatOverlay extends FrameLayout {
    private final TextView text;
    private final DirectChatPolicy captions=new DirectChatPolicy();
    private final Runnable expire=this::refresh;
    DirectChatOverlay(Context context){
        super(context);
        setSaveEnabled(false);setSaveFromParentEnabled(false);
        setClickable(false);setFocusable(false);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        text=new TextView(context);
        text.setSaveEnabled(false);text.setSaveFromParentEnabled(false);
        text.setTextIsSelectable(false);text.setClickable(false);text.setFocusable(false);
        text.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        text.setTextColor(Color.WHITE);text.setTextSize(16);
        text.setMaxLines(2);text.setEllipsize(TextUtils.TruncateAt.END);
        text.setGravity(Gravity.CENTER);
        text.setPadding(dp(12),dp(7),dp(12),dp(7));
        GradientDrawable pill=new GradientDrawable();
        pill.setColor(0xe6181b22);pill.setCornerRadius(dp(10));text.setBackground(pill);
        LayoutParams pin=new LayoutParams(LayoutParams.WRAP_CONTENT,LayoutParams.WRAP_CONTENT,Gravity.CENTER_HORIZONTAL|Gravity.BOTTOM);
        pin.bottomMargin=dp(12);
        addView(text,pin);text.setVisibility(View.GONE);
    }
    private int dp(int x){return Math.round(getResources().getDisplayMetrics().density*x);}
    private static void requireUi(){
        if(Looper.myLooper()!=Looper.getMainLooper())throw new IllegalStateException("UI thread");
    }
    boolean startScope(long generation){
        requireUi();if(!isAttachedToWindow()||!captions.open(generation))return false;
        refresh();return true;
    }
    void endScope(){
        requireUi();captions.close();refresh();
    }
    boolean onVerifiedText(long generation,long deliveryId,String plain,long dequeuedAt){
        requireUi();
        long now=SystemClock.elapsedRealtime();
        if(!isAttachedToWindow()||!captions.put(generation,deliveryId,plain,dequeuedAt,now))return false;
        removeCallbacks(expire);
        refresh();
        if(text.getVisibility()==View.VISIBLE)
            postDelayed(expire,Math.max(0,DirectChatPolicy.TTL-(SystemClock.elapsedRealtime()-dequeuedAt)));
        return true;
    }
    private void refresh(){
        String line=captions.read(SystemClock.elapsedRealtime());
        if(!TextUtils.equals(text.getText(),line))text.setText(line);
        text.setVisibility(line==null?View.GONE:View.VISIBLE);
        if(line==null)removeCallbacks(expire);
    }
    @Override protected void onDetachedFromWindow(){endScope();super.onDetachedFromWindow();}
    @Override protected void onSizeChanged(int w,int h,int oldW,int oldH){
        super.onSizeChanged(w,h,oldW,oldH);
        text.setMaxWidth(DirectChatPolicy.maxWidth(w-getPaddingLeft()-getPaddingRight(),getResources().getDisplayMetrics().density));
    }
}
