package com.gitsnup.mgbaandroid;
import static com.gitsnup.mgbaandroid.InputState.*;

/** Shared geometry for Canvas display and touch hit tests, no Android dependency. */
public final class PadLayout {
    private static final int[] BUTTONS={A,B,L,R,START,SELECT};
    private static final String[] LABELS={"A","B","L","R","START","SELECT"};
    private final float w,h,base;
    private final PadSettings settings;
    public PadLayout(float width,float height){this(width,height,new PadSettings());}
    PadLayout(float width,float height,PadSettings settings){
        w=Math.max(0,width);h=Math.max(0,height);base=Math.min(w,h);this.settings=settings;
    }
    private static float fit(float v,float edge,float max){return Math.min(max-edge,Math.max(edge,v));}
    private float centerX(int i){return fit(w*settings.x[i],i==PadSettings.PAD?padRadius():rx(i),w);}
    private float centerY(int i){return fit(h*settings.y[i],i==PadSettings.PAD?padRadius():ry(i),h);}
    void move(int i,float x,float y){
        if(i<0||i>=PadSettings.COUNT||w<=0||h<=0)return;
        settings.move(i,fit(x,i==PadSettings.PAD?padRadius():rx(i),w)/w,
                        fit(y,i==PadSettings.PAD?padRadius():ry(i),h)/h);
    }
    public int count(){return BUTTONS.length;}
    public int button(int i){return BUTTONS[i];}
    public String label(int i){return LABELS[i];}
    public float x(int i){return centerX(i);}
    public float y(int i){return centerY(i);}
    public boolean round(int i){return i<2;}
    public float rx(int i){return round(i)?base*.09f:w*(i<4?.10f:.063f);}
    public float ry(int i){return round(i)?base*.09f:h*(i<4?.055f:.046f);}
    public float padX(){return centerX(PadSettings.PAD);}
    public float padY(){return centerY(PadSettings.PAD);}
    public float padRadius(){return base*.154f;}
    boolean clashes(int i){
        float xi=centerX(i),yi=centerY(i);
        for(int j=0;j<PadSettings.COUNT;j++){
            if(j==i)continue;
            // Keep every control's center independently hittable.
            if(contains(j,xi,yi)||contains(i,centerX(j),centerY(j)))return true;
        }
        return false;
    }
    private boolean contains(int i,float x,float y){
        if(i==PadSettings.PAD){
            float dx=(x-padX())/padRadius(),dy=(y-padY())/padRadius();
            return dx*dx+dy*dy<=1;
        }
        float dx=(x-x(i))/rx(i),dy=(y-y(i))/ry(i);
        return round(i)?dx*dx+dy*dy<=1:Math.abs(dx)<=1&&Math.abs(dy)<=1;
    }
    int targetAt(float x,float y){
        if(!Float.isFinite(x)||!Float.isFinite(y)||base<=0)return -1;
        for(int i=0;i<count();i++)if(contains(i,x,y))return i;
        return contains(PadSettings.PAD,x,y)?PadSettings.PAD:-1;
    }
    int padDirections(float x,float y,boolean captured){
        if(!Float.isFinite(x)||!Float.isFinite(y)||base<=0)return 0;
        float dx=(x-padX())/padRadius(),dy=(y-padY())/padRadius();
        float ax=Math.abs(dx),ay=Math.abs(dy),distance=ax*ax+dy*dy;
        if((distance>1&&!captured)||distance<.045f)return 0;
        int result=0;
        if(ax>=.4142f*ay)result|=dx<0?LEFT:RIGHT;
        if(ay>=.4142f*ax)result|=dy<0?UP:DOWN;
        return result;
    }
    public int buttonAt(float x,float y){
        int target=targetAt(x,y);
        return target<0?0:target==PadSettings.PAD?padDirections(x,y,false):button(target);
    }
}
