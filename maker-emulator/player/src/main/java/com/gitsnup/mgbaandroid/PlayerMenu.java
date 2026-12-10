package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.Dialog;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.util.DisplayMetrics;
import android.view.*;
import android.widget.*;

/** Compact modal above the canvas; no item uses the device's list-item style. */
final class PlayerMenu {
    private static final int PANEL=0xff171b26, TILE=0xff252d3d, BORDER=0xff3c475d,
        TEXT=0xfff5f7ff, ACCENT=0xff9fdfff;
    enum Icon { SAVE, LINK, PAD, SOUND, CHEAT, INFO, CLOSE }
    static final class Item {
        final String label, accessible;
        final Icon icon;
        final Runnable action;
        Item(String label,String accessible,Icon icon,Runnable action){
            this.label=label;this.accessible=accessible;this.icon=icon;this.action=action;
        }
    }
    private final Activity activity;
    PlayerMenu(Activity activity){this.activity=activity;}
    private int dp(float v){return Math.round(v*activity.getResources().getDisplayMetrics().density);}
    private GradientDrawable panel(int color,int radius,int border){
        GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));
        if(border!=0)d.setStroke(dp(1),border);
        return d;
    }
    private RippleDrawable surface(int color,int radius,int border){
        return new RippleDrawable(ColorStateList.valueOf(0x59a5dcff),panel(color,radius,border),null);
    }
    private Glyph glyph(Icon kind,int color,int size){return new Glyph(kind,color,dp(size));}
    void show(Item... items){
        if(activity.isFinishing()||activity.isDestroyed())return;
        DisplayMetrics dm=activity.getResources().getDisplayMetrics();
        PlayerMenuLayout spec=new PlayerMenuLayout(Math.round(dm.widthPixels/dm.density),
            Math.round(dm.heightPixels/dm.density),activity.getResources().getConfiguration().fontScale);
        final Dialog dialog=new Dialog(activity);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setCanceledOnTouchOutside(true);
        LinearLayout shell=new LinearLayout(activity);
        shell.setOrientation(LinearLayout.VERTICAL);shell.setPadding(dp(11),dp(7),dp(11),dp(11));
        shell.setBackground(panel(PANEL,18,BORDER));
        if(android.os.Build.VERSION.SDK_INT>=28)shell.setAccessibilityPaneTitle("Menú del juego");
        LinearLayout header=new LinearLayout(activity);header.setGravity(Gravity.CENTER_VERTICAL);
        TextView title=new TextView(activity);
        title.setText("Menú del juego");title.setTextColor(TEXT);title.setTextSize(18);
        title.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));title.setPadding(dp(9),0,dp(3),0);
        if(android.os.Build.VERSION.SDK_INT>=28)title.setAccessibilityHeading(true);
        header.addView(title,new LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1));
        ImageButton close=new ImageButton(activity);
        close.setImageDrawable(glyph(Icon.CLOSE,TEXT,22));close.setBackground(surface(PANEL,12,0));
        close.setContentDescription("Cerrar menú del juego");close.setOnClickListener(v->dialog.dismiss());
        header.addView(close,new LinearLayout.LayoutParams(dp(48),dp(48)));shell.addView(header);
        ScrollView scroll=new ScrollView(activity){
            @Override protected void onMeasure(int w,int h){
                int limit=dp(spec.bodyHeight);
                int cap=MeasureSpec.getMode(h)==MeasureSpec.UNSPECIFIED?limit:Math.min(limit,MeasureSpec.getSize(h));
                super.onMeasure(w,MeasureSpec.makeMeasureSpec(cap,MeasureSpec.AT_MOST));
            }
        };
        scroll.setFillViewport(false);
        LinearLayout grid=new LinearLayout(activity);grid.setOrientation(LinearLayout.VERTICAL);
        for(int i=0;i<items.length;){
            LinearLayout row=new LinearLayout(activity);row.setBaselineAligned(false);
            for(int c=0;c<spec.columns;c++){
                LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1);
                lp.setMargins(dp(4),dp(4),dp(4),dp(4));
                if(i>=items.length){row.addView(new View(activity),lp);continue;}
                Item item=items[i++];
                Button button=new Button(activity);
                button.setText(item.label);button.setContentDescription(item.accessible);
                button.setAllCaps(false);button.setSingleLine(false);button.setTextColor(TEXT);button.setTextSize(14);
                button.setGravity(Gravity.CENTER);
                button.setMinHeight(dp(68));button.setMinimumHeight(dp(68));button.setMinimumWidth(0);button.setMinWidth(0);
                button.setPadding(dp(5),dp(8),dp(5),dp(8));
                button.setBackground(surface(TILE,11,BORDER));
                button.setCompoundDrawablesWithIntrinsicBounds(null,glyph(item.icon,ACCENT,22),null,null);
                button.setCompoundDrawablePadding(dp(5));
                button.setOnClickListener(v->{dialog.dismiss();item.action.run();});
                row.addView(button,lp);
            }
            grid.addView(row,new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT));
        }
        scroll.addView(grid);shell.addView(scroll,new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT));
        dialog.setContentView(shell);
        Window window=dialog.getWindow();
        if(window!=null){
            window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
            window.setDimAmount(.48f);
        }
        dialog.show();if(window!=null)window.setLayout(dp(spec.width),ViewGroup.LayoutParams.WRAP_CONTENT);
    }
    private static final class Glyph extends Drawable {
        final Icon icon;final int size;final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        Glyph(Icon icon,int color,int size){
            this.icon=icon;this.size=size;p.setColor(color);p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(1.75f);p.setStrokeCap(Paint.Cap.ROUND);p.setStrokeJoin(Paint.Join.ROUND);
        }
        @Override public int getIntrinsicWidth(){return size;}
        @Override public int getIntrinsicHeight(){return size;}
        @Override public void draw(Canvas c){
            Rect b=getBounds();c.save();c.translate(b.left,b.top);c.scale(b.width()/24f,b.height()/24f);
            switch(icon){
            case SAVE:
                lines(c,4,3,17,3,21,7,21,21,3,21,3,3,4,3);
                lines(c,7,3,7,9,16,9,16,3);lines(c,7,21,7,14,17,14,17,21);break;
            case LINK:
                c.drawRoundRect(2,8,11,16,3,3,p);c.drawRoundRect(13,8,22,16,3,3,p);
                c.drawLine(8,12,16,12,p);break;
            case PAD:
                c.drawRoundRect(2,6,22,18,5,5,p);c.drawLine(7,9,7,15,p);
                c.drawLine(4,12,10,12,p);c.drawCircle(16,13,1,p);c.drawCircle(19,10,1,p);break;
            case SOUND:
                lines(c,3,9,7,9,12,5,12,19,7,15,3,15,3,9);
                c.drawArc(11,7,18,17,-62,124,false,p);c.drawArc(9,4,22,20,-63,126,false,p);break;
            case CHEAT:
                lines(c,10,2,4,13,10,13,9,22,20,10,14,10,16,2,10,2);break;
            case INFO:
                c.drawCircle(12,12,9,p);c.drawLine(12,11,12,16,p);c.drawCircle(12,8,.65f,p);break;
            case CLOSE:
                c.drawLine(6,6,18,18,p);c.drawLine(18,6,6,18,p);break;
            }
            c.restore();
        }
        private void lines(Canvas c,float... pairs){
            Path path=new Path();path.moveTo(pairs[0],pairs[1]);
            for(int i=2;i<pairs.length;i+=2)path.lineTo(pairs[i],pairs[i+1]);
            c.drawPath(path,p);
        }
        @Override public void setAlpha(int alpha){p.setAlpha(alpha);invalidateSelf();}
        @Override public void setColorFilter(ColorFilter filter){p.setColorFilter(filter);invalidateSelf();}
        @Override public int getOpacity(){return PixelFormat.TRANSLUCENT;}
    }
}
