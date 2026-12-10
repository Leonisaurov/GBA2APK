package com.gitsnup.mgbaandroid;

public final class ToolbarGeometryTest {
    private static void ok(boolean check){if(!check)throw new AssertionError();}
    public static void main(String[] args){
        int tested=0;
        for(float density:new float[]{.75f,1,2,3,4})for(int width:new int[]{1,120,192,320,360,720,1280})
            for(int height:new int[]{1,160,360,720})for(boolean cheats:new boolean[]{false,true}){
                ToolbarGeometry g=new ToolbarGeometry(width,height,density,cheats);
                float r=g.hit/2;
                int last=cheats?2:1;
                ok(g.x(-1)-r>=-.0001f&&g.x(last)+r<=width+.0001f);
                ok(Math.abs(g.x(-1)+g.x(last)-width)<.0005f);
                ok(g.centerY-r>=0&&g.centerY+r<=height+.0001f);
                for(int i=-1;i<last;i++)ok(g.x(i)+r<=g.x(i+1)-r+.0001f);
                ok(g.radius<=15*density&&g.radius<r);
                if(width>=(cheats?192:144)*density&&height>=52*density)ok(g.hit==48*density);
                if(!cheats)ok(g.x(0)==width/2f);
                tested++;
            }
        System.out.println("PASS "+tested+" toolbar size, containment, spacing, touch and glyph bounds");
    }
}
