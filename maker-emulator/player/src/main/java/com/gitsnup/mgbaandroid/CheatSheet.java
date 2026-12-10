package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.Dialog;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.*;
import android.widget.*;

/** A resizable, edge-to-edge-in-landscape catalogue shell; only the list scrolls. */
final class CheatSheet {
    static final int BG=0xff191e2a, TEXT=0xffedf4ff, SECONDARY=0xffaebdd1, ACCENT=0xffa7e2fd;
    final Activity host;
    final Dialog dialog;
    final LinearLayout root, header, options, footer;
    final ListView list;
    final TextView empty;
    private final TextView title;
    CheatSheet(Activity host,String label,Runnable back){
        this.host=host;
        dialog=new Dialog(host,android.R.style.Theme_Material_NoActionBar);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        if(back!=null)dialog.setOnCancelListener(d->back.run());
        root=new LinearLayout(host);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(BG);
        root.setPadding(dp(10),0,dp(10),0);root.setFocusableInTouchMode(true);root.setDescendantFocusability(ViewGroup.FOCUS_BEFORE_DESCENDANTS);
        header=new LinearLayout(host);header.setGravity(Gravity.CENTER_VERTICAL);
        Button exit=button("Atrás",()->{dialog.dismiss();if(back!=null)back.run();});
        header.addView(exit,new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT,ViewGroup.LayoutParams.WRAP_CONTENT));
        title=text(label,18,TEXT);title.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        title.setPadding(dp(10),dp(4),dp(4),dp(4));
        title.setMaxLines(2);title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        if(android.os.Build.VERSION.SDK_INT>=28)title.setAccessibilityHeading(true);
        header.addView(title,new LinearLayout.LayoutParams(0,-2,1));root.addView(header,new LinearLayout.LayoutParams(-1,-2));
        options=new LinearLayout(host);options.setOrientation(LinearLayout.VERTICAL);root.addView(options,new LinearLayout.LayoutParams(-1,-2));
        FrameLayout content=new FrameLayout(host);
        list=new ListView(host);
        list.setDivider(new ColorDrawable(0xff303d50));list.setDividerHeight(dp(1));
        content.addView(list,new FrameLayout.LayoutParams(-1,-1));
        empty=text("",14,SECONDARY);empty.setGravity(Gravity.CENTER);empty.setPadding(dp(12),0,dp(12),0);
        content.addView(empty,new FrameLayout.LayoutParams(-1,-1));list.setEmptyView(empty);
        root.addView(content,new LinearLayout.LayoutParams(-1,0,1));
        footer=new LinearLayout(host);footer.setGravity(Gravity.CENTER_VERTICAL);
        root.addView(footer,new LinearLayout.LayoutParams(-1,-2));
        dialog.setContentView(root);
        Window window=dialog.getWindow();
        if(window!=null){
            window.setBackgroundDrawable(new ColorDrawable(BG));
            window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE |
                    WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
        }
    }
    int dp(float val){return Math.round(val*host.getResources().getDisplayMetrics().density);}
    Button button(String label,Runnable click){
        Button b=new Button(host);
        b.setAllCaps(false);b.setSingleLine(false);b.setText(label);b.setTextColor(ACCENT);b.setTextSize(13);
        b.setMinimumHeight(dp(48));b.setMinHeight(dp(48));b.setMinWidth(dp(48));
        b.setPadding(dp(7),0,dp(7),0);
        GradientDrawable fill=new GradientDrawable();fill.setColor(0xff252f40);fill.setCornerRadius(dp(8));
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x4899d6ff),fill,null));
        b.setOnClickListener(v->click.run());
        return b;
    }
    TextView text(String contents,int size,int color){
        TextView t=new TextView(host);t.setText(contents);t.setTextSize(size);t.setTextColor(color);return t;
    }
    void appendAction(LinearLayout target,Button b){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-2,1);lp.setMargins(dp(2),dp(2),dp(2),dp(2));target.addView(b,lp);
    }
    void headerAction(Button button){header.addView(button,new LinearLayout.LayoutParams(-2,-2));}
    void trailingAction(Button button){footer.addView(button,new LinearLayout.LayoutParams(-2,-2));}
    void show(){
        if(host.isFinishing()||host.isDestroyed())return;
        root.requestFocus();
        dialog.show();
        Window window=dialog.getWindow();
        if(window!=null)window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);
    }
    void adjustForInput(LinearLayout filters,View toolbar,EditText query,Runnable finish,View... secondary){
        Button done=button("Listo",finish);
        done.setContentDescription("Cerrar teclado y volver a las acciones");
        done.setVisibility(View.GONE);
        filters.addView(done,new LinearLayout.LayoutParams(-2,-2));
        Runnable update=()->{
            int height=Math.round(root.getHeight()/host.getResources().getDisplayMetrics().density);
            boolean compact=CheatSheetLayout.compactWhileTyping(height,filters.getVisibility()==View.VISIBLE,query.hasFocus());
            int chrome=compact?View.GONE:View.VISIBLE;
            if(header.getVisibility()!=chrome){
                header.setVisibility(chrome);footer.setVisibility(chrome);toolbar.setVisibility(chrome);
                for(View view:secondary)view.setVisibility(chrome);
                done.setVisibility(compact?View.VISIBLE:View.GONE);
            }
        };
        root.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->update.run());
        query.setOnFocusChangeListener((v,focused)->update.run());
    }
    static final class Row {
        final String label, detail;
        Row(String label,String detail){this.label=label;this.detail=detail;}
    }
    static final class Rows extends BaseAdapter {
        final CheatSheet sheet;final boolean checkable;
        java.util.List<Row> rows=java.util.Collections.emptyList();
        java.util.function.IntPredicate checkedAt;
        Rows(CheatSheet sheet,boolean checkable){this.sheet=sheet;this.checkable=checkable;}
        void set(java.util.List<Row> rows){this.rows=rows;notifyDataSetChanged();}
        @Override public int getCount(){return rows.size();}
        @Override public Object getItem(int i){return rows.get(i);}
        @Override public long getItemId(int i){return i;}
        @Override public View getView(int i,View recycled,ViewGroup parent){
            RowView view=recycled instanceof RowView?(RowView)recycled:new RowView(sheet,checkable);
            Row row=rows.get(i);view.name.setText(row.label);view.details.setText(row.detail);
            view.details.setVisibility(row.detail.isEmpty()?View.GONE:View.VISIBLE);
            if(checkedAt!=null)view.setChecked(checkedAt.test(i));
            return view;
        }
    }
    static final class SavedRow {
        final long id;
        final String name,detail;
        final boolean checked;
        SavedRow(long id,String name,String detail,boolean checked){
            this.id=id;this.name=name;this.detail=detail;this.checked=checked;
        }
    }
    static final class SavedRows extends BaseAdapter {
        final CheatSheet sheet;
        java.util.List<SavedRow> rows=java.util.Collections.emptyList();
        java.util.function.BiConsumer<Long,Boolean> toggle;
        java.util.function.LongConsumer edit;
        SavedRows(CheatSheet sheet){this.sheet=sheet;}
        void set(java.util.List<SavedRow> rows){this.rows=rows;notifyDataSetChanged();}
        @Override public int getCount(){return rows.size();}
        @Override public Object getItem(int i){return rows.get(i);}
        @Override public long getItemId(int i){return rows.get(i).id;}
        @Override public boolean hasStableIds(){return true;}
        @Override public View getView(int i,View recycled,ViewGroup parent){
            SavedRowView view=recycled instanceof SavedRowView?(SavedRowView)recycled:new SavedRowView(sheet);
            SavedRow row=rows.get(i);
            view.name.setText(row.name);view.detail.setText(row.detail);
            view.check.setContentDescription(row.name);
            view.check.setChecked(row.checked);
            view.check.setOnClickListener(v->{
                // A tap requests the change, but only the owner thread can confirm it.
                if(toggle!=null)toggle.accept(row.id,!view.check.isChecked());
            });
            view.edit.setContentDescription("Editar "+row.name);
            view.edit.setOnClickListener(v->{if(edit!=null)edit.accept(row.id);});
            return view;
        }
    }
    private static final class SavedRowView extends LinearLayout {
        final CheckBox check;
        final TextView name,detail;
        final Button edit;
        SavedRowView(CheatSheet sheet){
            super(sheet.host);setGravity(Gravity.CENTER_VERTICAL);setMinimumHeight(sheet.dp(48));
            check=new CheckBox(sheet.host){
                @Override public void toggle(){/* No optimistic state or accessibility announcement. */}
                @Override public CharSequence getAccessibilityClassName(){return CheckBox.class.getName();}
            };
            check.setGravity(Gravity.CENTER);
            check.setButtonTintList(ColorStateList.valueOf(ACCENT));
            check.setMinWidth(sheet.dp(48));check.setMinHeight(sheet.dp(48));
            addView(check,new LayoutParams(sheet.dp(48),-2));
            LinearLayout words=new LinearLayout(sheet.host);words.setOrientation(VERTICAL);
            words.setPadding(0,sheet.dp(6),sheet.dp(8),sheet.dp(6));
            name=sheet.text("",15,TEXT);detail=sheet.text("",12,SECONDARY);
            words.addView(name);words.addView(detail);addView(words,new LayoutParams(0,-2,1));
            edit=sheet.button("Editar",()->{});
            addView(edit,new LayoutParams(-2,-2));
        }
    }
    private static final class RowView extends LinearLayout implements Checkable {
        final TextView name,details,check;
        private boolean checked;
        RowView(CheatSheet sheet,boolean checkable){
            super(sheet.host);setGravity(Gravity.CENTER_VERTICAL);setMinimumHeight(sheet.dp(48));
            setPadding(sheet.dp(8),sheet.dp(4),sheet.dp(4),sheet.dp(4));
            LinearLayout words=new LinearLayout(sheet.host);words.setOrientation(VERTICAL);
            name=sheet.text("",15,TEXT);details=sheet.text("",12,SECONDARY);
            words.addView(name);words.addView(details);addView(words,new LayoutParams(0,-2,1));
            check=sheet.text("",17,ACCENT);check.setGravity(Gravity.CENTER);
            check.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            if(checkable)addView(check,new LayoutParams(sheet.dp(36),-2));else check.setVisibility(GONE);
            setChecked(false);
        }
        @Override public void setChecked(boolean checked){this.checked=checked;check.setText(checked?"✓":"○");}
        @Override public boolean isChecked(){return checked;}
        @Override public void toggle(){setChecked(!checked);}
        @Override public void onInitializeAccessibilityNodeInfo(android.view.accessibility.AccessibilityNodeInfo info){
            super.onInitializeAccessibilityNodeInfo(info);if(check.getParent()!=null){info.setCheckable(true);info.setChecked(checked);}
        }
    }
}
