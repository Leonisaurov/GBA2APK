package android.app;
import android.content.DialogInterface;
public final class AlertDialog implements DialogInterface {
    private final Activity activity;
    public final String title, message, yes, no;
    public final OnClickListener positive, negative;
    public final OnCancelListener cancelled;
    protected final boolean cancelable;
    public boolean outside=true,visible;
    private AlertDialog(Builder b) {
        activity=b.activity;title=b.title;message=b.message;yes=b.yes;no=b.no;
        positive=b.positive;negative=b.negative;cancelled=b.cancelled;cancelable=b.cancelable;
    }
    public void show(){activity.shown=this;visible=true;}
    public void dismiss(){visible=false;if(activity.shown==this)activity.shown=null;}
    public void setCanceledOnTouchOutside(boolean value){outside=value;}
    public void press(boolean accept){
        if(!visible)throw new AssertionError("button is not visible");
        try{
            OnClickListener listener=accept?positive:negative;
            if(listener!=null)listener.onClick(this,accept?-1:-2);
        }finally{dismiss();}
    }
    public void cancelByUser() {
        if(!visible||!cancelable)return;
        try{if(cancelled!=null)cancelled.onCancel(this);}finally{dismiss();}
    }
    public static final class Builder {
        final Activity activity;
        String title,message,yes,no;
        OnClickListener positive,negative;
        OnCancelListener cancelled;
        boolean cancelable=true;
        public Builder(Activity a){activity=a;}
        public Builder setTitle(CharSequence v){title=v.toString();return this;}
        public Builder setMessage(CharSequence v){message=v.toString();return this;}
        public Builder setPositiveButton(CharSequence v,OnClickListener l){yes=v.toString();positive=l;return this;}
        public Builder setNegativeButton(CharSequence v,OnClickListener l){no=v.toString();negative=l;return this;}
        public Builder setOnCancelListener(OnCancelListener l){cancelled=l;return this;}
        public Builder setCancelable(boolean v){cancelable=v;return this;}
        public AlertDialog create(){return new AlertDialog(this);}
    }
}
