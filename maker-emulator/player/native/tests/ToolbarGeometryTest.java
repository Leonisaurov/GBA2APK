package com.gitsnup.mgbaandroid;

public final class ToolbarGeometryTest {
    private static void ok(boolean check){if(!check)throw new AssertionError();}
    public static void main(String[] args){
        int tested=0;
        for(float density:new float[]{.75f,1,2,3,4})for(int width:new int[]{1,120,360,720,1280})
            for(int height:new int[]{1,160,360,720}){
                ToolbarGeometry g=new ToolbarGeometry(width,height,density);
                float r=g.hit/2;
                ok(g.x(-1)-r>=-.0001f&&g.x(1)+r<=width+.0001f);
                ok(g.centerY-r>=0&&g.centerY+r<=height+.0001f);
                ok(g.x(-1)+r<=g.x(0)-r+.0001f&&g.x(0)+r<=g.x(1)-r+.0001f);
                ok(g.radius<=15*density&&g.radius<r);
                if(width>=144*density&&height>=52*density)ok(g.hit==48*density);
                tested++;
            }
        System.out.println("PASS "+tested+" toolbar size, containment, spacing, touch and glyph bounds");
    }
}
