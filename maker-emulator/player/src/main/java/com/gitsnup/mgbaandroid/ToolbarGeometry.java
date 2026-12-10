package com.gitsnup.mgbaandroid;

/** Keep painted controls small independently of the area that accepts a touch. */
final class ToolbarGeometry {
    final float hit, radius, gap, centerY;
    private final float center;
    ToolbarGeometry(int w,int h,float density){
        float d=density>0&&Float.isFinite(density)?density:1f;
        float top=Math.min(4*d,Math.max(0,h)*.08f);
        hit=Math.max(0,Math.min(48*d,Math.min(w/3f,h-top)));
        radius=Math.min(15*d,hit*.39f);
        gap=Math.min(6*d,Math.max(0,(w-3*hit)/2f));
        center=w/2f;centerY=top+hit/2;
    }
    float x(int item){return center+item*(hit+gap);}
}
