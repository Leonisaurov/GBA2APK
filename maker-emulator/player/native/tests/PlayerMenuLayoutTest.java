package com.gitsnup.mgbaandroid;

public final class PlayerMenuLayoutTest {
    private static void ok(boolean condition){if(!condition)throw new AssertionError();}
    public static void main(String[] args){
        int cases=0;
        for(int w:new int[]{240,320,360,480,568,640,960,1280})for(int h:new int[]{180,240,320,400,800}){
            int prior=4;
            for(float text:new float[]{1,1.2f,1.5f,2,2.5f,3}){
                PlayerMenuLayout l=new PlayerMenuLayout(w,h,text);
                ok(l.width<=620&&l.width<=w-24&&l.width>0);
                ok(l.bodyHeight>=64&&l.bodyHeight<=h-90);
                ok(l.columns>=1&&l.columns<=3&&l.columns<=prior);
                ok((l.width-22)/l.columns-8>=48);
                prior=l.columns;cases++;
            }
        }
        ok(new PlayerMenuLayout(640,360,1).columns==3);
        ok(new PlayerMenuLayout(640,360,2).columns==2);
        ok(new PlayerMenuLayout(360,320,2).columns==1);
        System.out.println("PASS "+cases+" compact menu width, columns, target sizes, font growth and bounded scrolling");
    }
}
