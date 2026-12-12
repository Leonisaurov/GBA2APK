package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.Dialog;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.WindowMetrics;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Reusable secondary Player dialog. Does not alter controls, gameplay, or save rules. */
final class CompactPlayerDialog {
    private static final int PANEL=0xff171b26, TILE=0xff252d3d, OUTLINE=0xff3c475d;
    private static final int TEXT=0xfff5f7ff, SUBTLE=0xffbbcadf, DISABLED=0xff94a3b5;
    static final class Action {
        final String title,detail;
        final boolean enabled;
        final Runnable go;
        Action(String title,String detail,boolean enabled,Runnable go){
            this.title=title;this.detail=detail;this.enabled=enabled;this.go=go;
        }
    }

    static final class Section {
        final String title;
        final Action[] actions;
        Section(String title,Action... actions){this.title=title;this.actions=actions;}
    }

    private final Activity activity;
    private final String title;
    private final SecondaryMenuLayout layout;
    CompactPlayerDialog(Activity activity,String title){
        this.activity=activity;this.title=title;
        this.layout=measure(activity);
    }
    int slotColumns(){return layout.slotColumns;}
    int dp(float value){return Math.round(value*activity.getResources().getDisplayMetrics().density);}
    static SecondaryMenuLayout measure(Activity activity){
        DisplayMetrics dm=activity.getResources().getDisplayMetrics();
        int width=dm.widthPixels,height=dm.heightPixels;
        if(Build.VERSION.SDK_INT>=30){
            WindowMetrics window=activity.getWindowManager().getCurrentWindowMetrics();
            android.graphics.Insets bars=window.getWindowInsets().getInsetsIgnoringVisibility(
                WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            width=window.getBounds().width()-bars.left-bars.right;
            height=window.getBounds().height()-bars.top-bars.bottom;
        }else{
            Rect visible=new Rect();
            activity.getWindow().getDecorView().getWindowVisibleDisplayFrame(visible);
            if(visible.width()>0&&visible.height()>0){width=visible.width();height=visible.height();}
        }
        float density=dm.density>0?dm.density:1f;
        return new SecondaryMenuLayout((int)(width/density),(int)(height/density),
            activity.getResources().getConfiguration().fontScale);
    }
    void show(Action... items){
        Dialog modal=dialog();
        if(modal==null)return;
        LinearLayout rows=column();
        for(Action item:items){
            Button row=new Button(activity);
            row.setText(item.detail==null||item.detail.isEmpty()?item.title:item.title+"\n"+item.detail);
            row.setAllCaps(false);
            row.setGravity(Gravity.CENTER_VERTICAL|Gravity.START);
            row.setSingleLine(false);
            row.setTextSize(15);
            row.setTextColor(item.enabled?TEXT:DISABLED);
            row.setMinimumHeight(dp(SecondaryMenuLayout.MIN_TARGET));
            row.setMinHeight(dp(SecondaryMenuLayout.MIN_TARGET));
            row.setPadding(dp(12),dp(7),dp(12),dp(7));
            row.setBackground(surface(TILE,11));
            row.setEnabled(item.enabled);
            row.setOnClickListener(v->{modal.dismiss();if(item.go!=null)item.go.run();});
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.setMargins(0,0,0,dp(5));rows.addView(row,lp);
        }
        display(modal,rows);
    }
    Dialog showSections(Section... sections){
        Dialog modal=dialog();
        if(modal==null)return null;
        LinearLayout body=column();
        for(int i=0;i<sections.length;i++){
            Section section=sections[i];
            if(i>0){
                View separator=new View(activity);
                separator.setBackgroundColor(OUTLINE);
                LinearLayout.LayoutParams rule=new LinearLayout.LayoutParams(-1,dp(1));
                rule.setMargins(dp(4),dp(7),dp(4),dp(2));
                body.addView(separator,rule);
            }
            TextView heading=new TextView(activity);
            heading.setText(section.title);heading.setTextSize(13);heading.setTextColor(SUBTLE);
            heading.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
            heading.setPadding(dp(5),dp(6),dp(4),dp(6));
            if(Build.VERSION.SDK_INT>=28)heading.setAccessibilityHeading(true);
            body.addView(heading,new LinearLayout.LayoutParams(-1,-2));
            for(Action item:section.actions){
                Button row=new Button(activity);
                android.text.SpannableStringBuilder label=new android.text.SpannableStringBuilder(item.title);
                if(item.detail!=null&&!item.detail.isEmpty()){
                    label.append("\n");int start=label.length();label.append(item.detail);
                    label.setSpan(new android.text.style.RelativeSizeSpan(.86f),start,label.length(),0);
                    label.setSpan(new android.text.style.ForegroundColorSpan(item.enabled?SUBTLE:DISABLED),
                        start,label.length(),0);
                }
                row.setAllCaps(false);row.setText(label);
                row.setGravity(Gravity.CENTER_VERTICAL|Gravity.START);
                row.setSingleLine(false);row.setTextSize(15);
                row.setTextColor(item.enabled?TEXT:DISABLED);
                row.setMinHeight(dp(SecondaryMenuLayout.MIN_TARGET));
                row.setMinimumHeight(dp(SecondaryMenuLayout.MIN_TARGET));
                row.setPadding(dp(13),dp(8),dp(13),dp(8));
                row.setBackground(surface(TILE,11));row.setEnabled(item.enabled);
                row.setOnClickListener(v->{modal.dismiss();if(item.go!=null)item.go.run();});
                LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);
                lp.bottomMargin=dp(5);body.addView(row,lp);
            }
        }
        display(modal,body);
        return modal;
    }
    /** Wraps an existing bounded submenu body. Caller owns its buttons/confirmations. */
    Dialog show(View body){
        Dialog modal=dialog();
        if(modal!=null)display(modal,body);
        return modal;
    }
    private Dialog dialog(){
        if(layout.width<=0||layout.height<=0||activity.isFinishing()||activity.isDestroyed())return null;
        Dialog modal=new Dialog(activity);
        modal.requestWindowFeature(Window.FEATURE_NO_TITLE);
        modal.setCanceledOnTouchOutside(true);
        return modal;
    }
    private void display(Dialog modal,View body){
        LinearLayout shell=column();
        shell.setBackground(panel(PANEL,18));
        if(Build.VERSION.SDK_INT>=28)shell.setAccessibilityPaneTitle(title);
        LinearLayout heading=new LinearLayout(activity);
        heading.setGravity(Gravity.CENTER_VERTICAL);
        TextView text=new TextView(activity);
        text.setText(title);text.setTextSize(17);text.setTextColor(TEXT);
        text.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        text.setPadding(dp(5),0,dp(4),0);
        if(Build.VERSION.SDK_INT>=28)text.setAccessibilityHeading(true);
        heading.addView(text,new LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1));
        Button close=new Button(activity);
        close.setAllCaps(false);close.setText("×");close.setTextSize(22);close.setTextColor(SUBTLE);
        close.setContentDescription("Cerrar "+title);
        close.setPadding(0,0,0,0);
        close.setBackground(surface(PANEL,12));
        close.setOnClickListener(v->modal.dismiss());
        int target=dp(SecondaryMenuLayout.MIN_TARGET);
        heading.addView(close,new LinearLayout.LayoutParams(target,target));
        if(layout.stickyHeader){
            shell.setPadding(dp(SecondaryMenuLayout.PADDING),dp(SecondaryMenuLayout.PADDING),
                dp(SecondaryMenuLayout.PADDING),dp(SecondaryMenuLayout.PADDING));
            text.setMaxLines(2);text.setEllipsize(android.text.TextUtils.TruncateAt.END);
            shell.addView(heading);
            shell.addView(scroll(body,layout.bodyHeight));
        }else{
            LinearLayout all=column();
            all.setPadding(dp(SecondaryMenuLayout.PADDING),dp(SecondaryMenuLayout.PADDING),
                dp(SecondaryMenuLayout.PADDING),dp(SecondaryMenuLayout.PADDING));
            all.addView(heading);all.addView(body);
            shell.addView(scroll(all,layout.height));
        }
        modal.setContentView(shell);
        Window window=modal.getWindow();
        if(window!=null){
            window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
            window.setDimAmount(.48f);
            window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }
        modal.show();
        if(window!=null)window.setLayout(dp(layout.width),ViewGroup.LayoutParams.WRAP_CONTENT);
    }
    private ScrollView scroll(View child,int viewport){
        ScrollView scroll=new ScrollView(activity){
            @Override protected void onMeasure(int w,int h){
                int cap=dp(viewport);
                if(View.MeasureSpec.getMode(h)!=View.MeasureSpec.UNSPECIFIED)cap=Math.min(cap,View.MeasureSpec.getSize(h));
                super.onMeasure(w,View.MeasureSpec.makeMeasureSpec(cap,View.MeasureSpec.AT_MOST));
            }
        };
        scroll.setFillViewport(false);
        scroll.addView(child,new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT));
        return scroll;
    }
    private LinearLayout column(){
        LinearLayout view=new LinearLayout(activity);view.setOrientation(LinearLayout.VERTICAL);return view;
    }
    private GradientDrawable panel(int color,int radius){
        GradientDrawable d=new GradientDrawable();
        d.setColor(color);d.setCornerRadius(dp(radius));d.setStroke(dp(1),OUTLINE);
        return d;
    }
    private RippleDrawable surface(int color,int radius){
        return new RippleDrawable(ColorStateList.valueOf(0x42b3dcff),panel(color,radius),null);
    }
}
