package app.gbamaker.maker;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Build;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Scrollable, one-screen presentation. MakerActivity keeps all action and lifecycle state. */
final class MakerHome extends ScrollView {
    private static final int BG=0xff10181d, PANEL=0xff18252c, EDGE=0xff344a54,
        WHITE=0xfff2f7f8, SOFT=0xffb7c9cf, ACCENT=0xff9de9cf, INK=0xff102922;
    private static final int MATCH=LayoutParams.MATCH_PARENT,WRAP=LayoutParams.WRAP_CONTENT;

    final Button pick,pickPatch,history,install,save,update;
    final TextView status;

    MakerHome(Context context){
        super(context);
        setFillViewport(true);
        setBackgroundColor(BG);
        final LinearLayout frame=column();
        frame.setGravity(Gravity.TOP|Gravity.CENTER_HORIZONTAL);
        setPaddingForInsets(frame,0,0,0,0);
        setOnApplyWindowInsetsListener((v,insets)->{
            if(Build.VERSION.SDK_INT>=30){
                android.graphics.Insets e=insets.getInsets(WindowInsets.Type.systemBars()|
                        WindowInsets.Type.displayCutout());
                setPaddingForInsets(frame,e.left,e.top,e.right,e.bottom);
            }else{
                setPaddingForInsets(frame,insets.getSystemWindowInsetLeft(),
                        insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),
                        insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        addView(frame,new LayoutParams(MATCH,WRAP));
        LinearLayout body=column();
        frame.addView(body,new LinearLayout.LayoutParams(MATCH,WRAP));

        add(body,label("GBA2APK Maker",30,WHITE,true,true),0);
        add(body,label("Convierte tu ROM de Game Boy Advance en una app Android.",16,SOFT,false,false),5);

        LinearLayout source=card(body,18);
        add(source,label("1. Elige un juego",20,WHITE,true,true),0);
        add(source,label("Usa tu propia ROM, con o sin parche.",14,SOFT,false,false),4);
        pick=button("Elegir ROM .gba",true);
        add(source,pick,12);
        pickPatch=button("Elegir ROM + parche BPS/UPS",false);
        add(source,pickPatch,7);

        LinearLayout output=card(body,12);
        add(output,label("2. Tu APK",20,WHITE,true,true),0);
        TextView outputHelp=label("Cuando esté lista, instálala o guarda una copia.",14,SOFT,false,false);
        add(output,outputHelp,4);
        install=button("Instalar",true);
        save=button("Guardar APK firmada",false);
        install.setEnabled(false);save.setEnabled(false);
        final LinearLayout actions=new LinearLayout(context);
        // Wider destinations and large system text use two full-width targets rather than truncating.
        if(getResources().getConfiguration().screenWidthDp>=370
                && getResources().getConfiguration().fontScale<=1.15f){
            actions.setOrientation(LinearLayout.HORIZONTAL);
            LinearLayout.LayoutParams left=new LinearLayout.LayoutParams(0,MATCH,1);
            left.setMarginEnd(dp(8));
            actions.addView(install,left);
            actions.addView(save,new LinearLayout.LayoutParams(0,WRAP,1.5f));
        }else{
            actions.setOrientation(LinearLayout.VERTICAL);
            add(actions,install,0);
            add(actions,save,7);
        }
        add(output,actions,11);
        status=label("",14,ACCENT,false,false);
        status.setTextIsSelectable(false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        status.setVisibility(View.GONE);
        add(output,status,10);
        status.addTextChangedListener(new TextWatcher(){
            @Override public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            @Override public void onTextChanged(CharSequence s,int start,int before,int count){
                status.setVisibility(s.length()==0?View.GONE:View.VISIBLE);
            }
            @Override public void afterTextChanged(Editable e){}
        });

        LinearLayout previous=card(body,12);
        add(previous,label("Juegos anteriores",20,WHITE,true,true),0);
        add(previous,label("Vuelve a crear una APK sin buscar los archivos otra vez.",14,SOFT,false,false),4);
        history=button("Historial",false);
        add(previous,history,10);

        add(body,label("Mantenimiento",16,SOFT,true,true),18);
        update=button("Buscar actualizaciones de Maker",false);
        add(body,update,7);
        add(body,label("Maker no sube tu ROM. La APK la incluye: compártela solo si tienes permiso.",13,SOFT,false,false),13);
    }

    private void setPaddingForInsets(LinearLayout frame,int left,int top,int right,int bottom){
        final int margin=dp(18);
        frame.setPadding(margin+left,margin+top,margin+right,margin+bottom);
    }
    private int dp(int v){return Math.round(v*getResources().getDisplayMetrics().density);}
    private LinearLayout column(){
        LinearLayout layout=new LinearLayout(getContext());
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }
    private void add(LinearLayout into,View child,int space){
        LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(MATCH,WRAP);
        params.topMargin=dp(space);
        into.addView(child,params);
    }
    private LinearLayout card(LinearLayout into,int space){
        LinearLayout layout=column();
        layout.setBackground(rect(PANEL,EDGE,18));
        layout.setPadding(dp(15),dp(13),dp(15),dp(14));
        add(into,layout,space);
        return layout;
    }
    private TextView label(String text,int size,int color,boolean strong,boolean heading){
        TextView result=new TextView(getContext());
        result.setText(text);
        result.setTextColor(color);
        result.setTextSize(size);
        if(strong)result.setTypeface(Typeface.DEFAULT,Typeface.BOLD);
        if(heading&&Build.VERSION.SDK_INT>=28)result.setAccessibilityHeading(true);
        return result;
    }
    private Button button(String text,boolean primary){
        Button view=new Button(getContext());
        view.setText(text);
        view.setAllCaps(false);
        view.setTextSize(15);
        view.setMinHeight(dp(48));
        view.setMinimumHeight(dp(48));
        view.setMinWidth(0);
        view.setMinimumWidth(0);
        view.setPadding(dp(12),dp(8),dp(12),dp(8));
        view.setGravity(Gravity.CENTER);
        int[][] states={{-android.R.attr.state_enabled},{}};
        view.setTextColor(new ColorStateList(states,new int[]{0xff879da5,primary?INK:WHITE}));
        StateListDrawable bg=new StateListDrawable();
        bg.addState(states[0],rect(0xff1f3038,EDGE,12));
        bg.addState(new int[]{android.R.attr.state_focused},
                rect(primary?ACCENT:0xff233941,primary?INK:ACCENT,12));
        bg.addState(states[1],rect(primary?ACCENT:0xff233941,primary?0:EDGE,12));
        view.setBackgroundTintList(null);
        view.setBackground(new RippleDrawable(ColorStateList.valueOf(primary?0x33102922:0x33ffffff),
                bg,rect(0xffffffff,0,12)));
        view.setStateListAnimator(null);
        return view;
    }
    private GradientDrawable rect(int fill,int stroke,int radius){
        GradientDrawable d=new GradientDrawable();
        d.setColor(fill);d.setCornerRadius(dp(radius));
        if(stroke!=0)d.setStroke(dp(1),stroke);
        return d;
    }
}
