package com.gitsnup.mgbaandroid;
import static com.gitsnup.mgbaandroid.InputState.*;

/** Shared geometry for Canvas display and touch hit tests, no Android dependency. */
public final class PadLayout {
    private static final int[] BUTTONS={A,B,L,R,START,SELECT};
    private static final String[] LABELS={"A","B","L","R","START","SELECT"};
    private static final float[] X={.83f,.70f,.15f,.85f,.56f,.42f};
    private static final float[] Y={.67f,.80f,.13f,.13f,.91f,.91f};
    private final float w,h,base;
    public PadLayout(float width,float height){w=width;h=height;base=Math.min(w,h);}
    public int count(){return BUTTONS.length;}
    public int button(int i){return BUTTONS[i];}
    public String label(int i){return LABELS[i];}
    public float x(int i){return w*X[i];}
    public float y(int i){return h*Y[i];}
    public boolean round(int i){return i<2;}
    public float rx(int i){return round(i)?base*.09f:w*(i<4?.10f:.063f);}
    public float ry(int i){return round(i)?base*.09f:h*(i<4?.055f:.046f);}
    public float padX(){return w*.17f;}
    public float padY(){return h*.71f;}
    public float padRadius(){return base*.154f;}
    public int buttonAt(float x,float y){
        if(!Float.isFinite(x)||!Float.isFinite(y)||base<=0)return 0;
        for(int i=0;i<count();i++){
            float dx=(x-x(i))/rx(i),dy=(y-y(i))/ry(i);
            if(round(i)?dx*dx+dy*dy<=1:Math.abs(dx)<=1&&Math.abs(dy)<=1)return button(i);
        }
        float dx=(x-padX())/padRadius(),dy=(y-padY())/padRadius();
        float ax=Math.abs(dx),ay=Math.abs(dy);
        float distance=ax*ax+ay*ay;
        if(distance>1 || distance<.045f)return 0;
        int result=0;
        if(ax>=.4142f*ay)result|=dx<0?LEFT:RIGHT;
        if(ay>=.4142f*ax)result|=dy<0?UP:DOWN;
        return result;
    }
}
