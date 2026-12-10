package app.gbamaker.maker;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Build;
import android.text.Editable;
import android.text.TextUtils;
import android.widget.ImageButton;
import android.widget.ImageView;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;
import java.util.List;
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

    final Button pick,pickPatch,install,save,update;
    final TextView status;
    private final LinearLayout gameRows;
    private final ScrollView gameList;
    private final View outputPanel,outputHeading,outputActions;
    private final ArrayList<ImageButton> gameButtons=new ArrayList<>();
    private boolean gamesEnabled=true;
    private final Map<String,View> gameTiles=new HashMap<>();
    private final Map<String,TextView> gameNotes=new HashMap<>();
    private final Map<String,String> notes=new HashMap<>();
    private String selectedGame;
    private int listRender;

    private static final String PLAY_FAILED="No se pudo abrir la APK. Instálala o regénérala.";

    void playAttempt(String id,boolean opened){
        if(!opened)noteGame(id,PLAY_FAILED);
        else if(PLAY_FAILED.equals(notes.get(id)))noteGame(id,null);
    }

    void revealOutput(){
        install.post(()->{
            if(install.isEnabled())install.requestRectangleOnScreen(
                new Rect(0,0,install.getWidth(),install.getHeight()),false);
        });
    }

    void noteGame(String id,String note){
        if(note==null)notes.remove(id);else notes.put(id,note);
        TextView text=gameNotes.get(id);
        if(text!=null){text.setText(note);text.setVisibility(note==null?GONE:VISIBLE);}
    }

    private void selectGame(String id){
        View old=gameTiles.get(selectedGame);
        if(old!=null)old.setBackground(rect(0xff1c3038,EDGE,12));
        selectedGame=id;
        View tile=gameTiles.get(id);
        if(tile!=null)tile.setBackground(rect(0xff1c3038,ACCENT,12));
    }

    static final class GameRow {
        final MakerHistory.Entry entry;
        final Bitmap icon;
        final boolean customIcon;
        GameRow(MakerHistory.Entry entry,Bitmap icon,boolean customIcon){
            this.entry=entry;this.icon=icon;this.customIcon=customIcon;
        }
    }
    interface GameAction { void run(MakerHistory.Entry entry,int action); }
    static final int REBUILD=0,EDIT=1,PLAY=2,FORGET=3;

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
        outputPanel=output;
        outputHeading=label("2. Tu APK",20,WHITE,true,true);
        add(output,outputHeading,0);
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
        outputActions=actions;
        add(output,actions,8);
        status=label("",14,ACCENT,false,false);
        status.setTextIsSelectable(false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        status.setVisibility(View.GONE);
        add(output,status,0);
        status.addTextChangedListener(new TextWatcher(){
            @Override public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            @Override public void onTextChanged(CharSequence s,int start,int before,int count){
                status.setVisibility(s.length()==0?View.GONE:View.VISIBLE);
                refreshOutput();
            }
            @Override public void afterTextChanged(Editable e){}
        });
        setOutputAvailable(false);

        LinearLayout previous=card(body,12);
        add(previous,label("Juegos anteriores",20,WHITE,true,true),0);
        add(previous,label("El historial no indica instalación. Jugar abre la APK si está instalada.",13,SOFT,false,false),4);
        gameList=new ScrollView(context){
            @Override protected void onMeasure(int widthSpec,int heightSpec){
                int limit=dp(400);
                int mode=MeasureSpec.getMode(heightSpec);
                if(mode!=MeasureSpec.UNSPECIFIED)limit=Math.min(limit,MeasureSpec.getSize(heightSpec));
                super.onMeasure(widthSpec,MeasureSpec.makeMeasureSpec(limit,MeasureSpec.AT_MOST));
            }
        };
        gameList.setNestedScrollingEnabled(true);
        setNestedScrollingEnabled(true);
        gameList.setFillViewport(false);
        gameList.setScrollBarStyle(View.SCROLLBARS_INSIDE_INSET);
        gameList.setScrollbarFadingEnabled(false);
        gameRows=column();
        gameList.addView(gameRows,new LayoutParams(MATCH,WRAP));
        add(previous,gameList,7);
        add(gameRows,label("Cargando juegos…",14,SOFT,false,false),0);

        update=button("Buscar actualizaciones",false);
        add(body,update,12);
        add(body,label("Maker no sube tu ROM. La APK la incluye: compártela solo si tienes permiso.",13,SOFT,false,false),13);
    }

    void setOutputAvailable(boolean available){
        outputHeading.setVisibility(available?VISIBLE:GONE);
        outputActions.setVisibility(available?VISIBLE:GONE);
        refreshOutput();
    }

    private void refreshOutput(){
        outputPanel.setVisibility(outputActions.getVisibility()==VISIBLE||status.length()>0?VISIBLE:GONE);
        LinearLayout.LayoutParams params=(LinearLayout.LayoutParams)status.getLayoutParams();
        int margin=outputActions.getVisibility()==VISIBLE?dp(8):0;
        if(params.topMargin!=margin){params.topMargin=margin;status.setLayoutParams(params);}
    }

    void setGames(List<GameRow> rows,String problem,GameAction listener){
        int viewport=gameList.getScrollY();
        String anchor=null,focusId=null;
        int offset=0,focusAction=-1;
        for(int i=0;i<gameRows.getChildCount();i++){
            View child=gameRows.getChildAt(i);
            if(anchor==null&&child.getTag() instanceof String&&child.getBottom()>viewport){
                anchor=(String)child.getTag();
                offset=viewport-child.getTop();
            }
        }
        View focused=gameRows.findFocus();
        if(focused!=null&&focused.getTag() instanceof ActionTarget){
            ActionTarget old=(ActionTarget)focused.getTag();
            focusId=old.id;
            focusAction=old.action;
        }
        final int render=++listRender;
        gameRows.removeAllViews();
        gameButtons.clear();
        gameTiles.clear();
        gameNotes.clear();
        if(problem!=null || rows.isEmpty()){
            add(gameRows,label(problem!=null?problem:"Todavía no hay juegos en el historial.",14,SOFT,false,false),0);
            if(problem==null){selectedGame=null;notes.clear();}
            return;
        }
        View restoreFocus=null;
        for(GameRow item:rows){
            MakerHistory.Entry entry=item.entry;
            String name=entry.displayName();
            boolean narrow=getResources().getConfiguration().screenWidthDp<465 ||
                getResources().getConfiguration().fontScale>1.2f;
            LinearLayout tile=new LinearLayout(getContext());
            tile.setOrientation(narrow?LinearLayout.VERTICAL:LinearLayout.HORIZONTAL);
            tile.setGravity(Gravity.CENTER_VERTICAL);
            tile.setPadding(dp(8),dp(7),dp(6),dp(7));
            tile.setTag(entry.id);
            gameTiles.put(entry.id,tile);
            tile.setBackground(rect(0xff1c3038,entry.id.equals(selectedGame)?ACCENT:EDGE,12));
            LinearLayout details=new LinearLayout(getContext());
            details.setGravity(Gravity.CENTER_VERTICAL);
            ImageView art=new ImageView(getContext());
            art.setImportantForAccessibility(item.customIcon?View.IMPORTANT_FOR_ACCESSIBILITY_YES:
                View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            if(item.customIcon)art.setContentDescription("Portada guardada: "+name);
            art.setBackground(rect(0xff182432,0,8));
            art.setClipToOutline(true);
            art.setScaleType(ImageView.ScaleType.FIT_CENTER);
            if(item.icon!=null)art.setImageBitmap(item.icon);
            else art.setImageResource(android.R.drawable.ic_menu_gallery);
            LinearLayout.LayoutParams artParams=new LinearLayout.LayoutParams(dp(42),dp(42));
            artParams.setMarginEnd(dp(9));
            details.addView(art,artParams);
            LinearLayout title=column();
            TextView gameName=label(name,16,WHITE,true,false);
            gameName.setMaxLines(2);gameName.setEllipsize(TextUtils.TruncateAt.END);
            add(title,gameName,0);
            TextView pack=label(entry.packageName.isEmpty()?"Identificador no registrado":entry.packageName,
                    12,SOFT,false,false);
            pack.setTextDirection(View.TEXT_DIRECTION_LTR);
            pack.setMaxLines(2);pack.setEllipsize(TextUtils.TruncateAt.END);
            add(title,pack,2);
            String note=notes.get(entry.id);
            TextView state=label(note==null?"":note,13,ACCENT,false,false);
            state.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            state.setVisibility(note==null?GONE:VISIBLE);
            gameNotes.put(entry.id,state);
            add(title,state,3);
            details.addView(title,new LinearLayout.LayoutParams(0,WRAP,1));
            tile.addView(details,new LinearLayout.LayoutParams(narrow?MATCH:0,WRAP,narrow?0:1));
            LinearLayout controls=new LinearLayout(getContext());
            controls.setGravity(Gravity.END);
            addGameAction(controls,entry,REBUILD,"Regenerar APK",listener);
            addGameAction(controls,entry,EDIT,"Editar",listener);
            addGameAction(controls,entry,PLAY,"Jugar",listener);
            addGameAction(controls,entry,FORGET,"Quitar del historial",listener);
            if(narrow)add(tile,controls,5);
            else tile.addView(controls,new LinearLayout.LayoutParams(WRAP,WRAP));
            for(int j=0;j<controls.getChildCount();j++){
                View button=controls.getChildAt(j);
                ActionTarget target=(ActionTarget)button.getTag();
                if(target.id.equals(focusId)&&target.action==focusAction)restoreFocus=button;
            }
            add(gameRows,tile,gameRows.getChildCount()==0?0:7);
        }
        notes.keySet().retainAll(gameTiles.keySet());
        if(!gameTiles.containsKey(selectedGame))selectedGame=null;
        final View anchorTile=gameTiles.get(anchor),focus=restoreFocus;
        final int anchorOffset=offset;
        // Wait for real row heights (font scale, mixed notes); never restore stale refreshes.
        gameList.getViewTreeObserver().addOnGlobalLayoutListener(new android.view.ViewTreeObserver.OnGlobalLayoutListener(){
            @Override public void onGlobalLayout(){
                gameList.getViewTreeObserver().removeOnGlobalLayoutListener(this);
                if(render!=listRender)return;
                if(focus!=null&&focus.isEnabled())focus.requestFocus();
                gameList.scrollTo(0,HistoryViewport.scrollY(viewport,
                    anchorTile==null?-1:anchorTile.getTop(),anchorOffset,
                    Math.max(0,gameRows.getHeight()-gameList.getHeight())));
            }
        });
    }

    private static final class ActionTarget {
        final String id;
        final int action;
        ActionTarget(String id,int action){this.id=id;this.action=action;}
    }

    void setGamesEnabled(boolean enabled){
        gamesEnabled=enabled;
        for(ImageButton button:gameButtons){button.setEnabled(enabled);button.setAlpha(enabled?1f:.65f);}
    }

    private void addGameAction(LinearLayout row,MakerHistory.Entry game,int action,String name,GameAction listener){
        ImageButton v=new ImageButton(getContext());
        v.setPadding(dp(10),dp(10),dp(10),dp(10));
        v.setScaleType(ImageView.ScaleType.FIT_CENTER);
        v.setTag(new ActionTarget(game.id,action));
        v.setContentDescription(name+": "+game.displayName());
        if(!game.packageName.isEmpty())
            v.setAccessibilityDelegate(new View.AccessibilityDelegate(){
                @Override public void onInitializeAccessibilityNodeInfo(View host,
                    android.view.accessibility.AccessibilityNodeInfo info){
                    super.onInitializeAccessibilityNodeInfo(host,info);
                    info.addAction(new android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction(
                        android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK,
                        name+" ("+game.packageName+")"));
                }
            });
        v.setTooltipText(name);
        v.setImageDrawable(new ActionIcon(action));
        v.setImageTintList(new ColorStateList(new int[][]{{-android.R.attr.state_enabled},{}},
                new int[]{0xff879da5,action==PLAY?ACCENT:WHITE}));
        v.setBackgroundTintList(null);
        StateListDrawable base=new StateListDrawable();
        base.addState(new int[]{android.R.attr.state_focused},rect(0xff233941,ACCENT,10));
        base.addState(new int[]{},rect(0x00000000,0,10));
        v.setBackground(new RippleDrawable(ColorStateList.valueOf(0x44ffffff),base,rect(WHITE,0,10)));
        v.setStateListAnimator(null);
        v.setEnabled(gamesEnabled);v.setAlpha(gamesEnabled?1f:.65f);
        v.setOnClickListener(pressed->{selectGame(game.id);listener.run(game,action);});
        gameButtons.add(v);
        row.addView(v,new LinearLayout.LayoutParams(dp(48),dp(48)));
    }

    /** Vector shapes rendered locally; no font or asset lookup for actions. */
    private static final class ActionIcon extends Drawable {
        final int action;
        final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        ActionIcon(int action){this.action=action;paint.setColor(WHITE);}
        @Override public void draw(Canvas canvas){
            Rect b=getBounds();
            canvas.save();canvas.translate(b.left,b.top);canvas.scale(b.width()/24f,b.height()/24f);
            paint.setStyle(Paint.Style.STROKE);paint.setStrokeWidth(1.8f);
            paint.setStrokeCap(Paint.Cap.ROUND);paint.setStrokeJoin(Paint.Join.ROUND);
            Path path=new Path();
            switch(action){
                case REBUILD:
                    canvas.drawArc(4,4,20,20,-92,298,false,paint);
                    path.moveTo(12,1);path.lineTo(12,7);path.lineTo(18,4);
                    break;
                case EDIT:
                    path.moveTo(4,20);path.lineTo(5,15);path.lineTo(16,4);
                    path.lineTo(20,8);path.lineTo(9,19);path.close();
                    canvas.drawLine(13,7,17,11,paint);
                    break;
                case PLAY:
                    paint.setStyle(Paint.Style.FILL);
                    path.moveTo(7,4);path.lineTo(20,12);path.lineTo(7,20);path.close();
                    break;
                default:
                    canvas.drawLine(4,6,20,6,paint);
                    canvas.drawLine(9,3,15,3,paint);
                    path.moveTo(6,6);path.lineTo(7,20);path.lineTo(17,20);path.lineTo(18,6);
                    canvas.drawLine(10,9,10,17,paint);canvas.drawLine(14,9,14,17,paint);
            }
            canvas.drawPath(path,paint);canvas.restore();
        }
        @Override public void setAlpha(int alpha){paint.setAlpha(alpha);invalidateSelf();}
        @Override public void setColorFilter(ColorFilter filter){paint.setColorFilter(filter);invalidateSelf();}
        @Override public int getOpacity(){return PixelFormat.TRANSLUCENT;}
        @Override public int getIntrinsicWidth(){return 24;}
        @Override public int getIntrinsicHeight(){return 24;}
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
