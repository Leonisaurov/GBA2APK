package com.gitsnup.mgbaandroid;

public final class SecondaryMenuLayoutTest {
    private static void okay(boolean valid,String what){if(!valid)throw new AssertionError(what);}
    public static void main(String[] args){
        int cases=0;
        for(int w:new int[]{0,1,55,180,320,520,568,640,800,1200})
            for(int h:new int[]{0,1,36,80,110,136,160,192,240,320,600})
                for(float scale:new float[]{Float.NaN,Float.POSITIVE_INFINITY,-1f,1f,1.15f,1.2f,1.5f,2f,3f,Float.MAX_VALUE}){
                    SecondaryMenuLayout geometry=new SecondaryMenuLayout(w,h,scale);
                    okay(geometry.width>=0&&geometry.width<=w&&geometry.width<=620,"always fits available width");
                    okay(geometry.height>=0&&geometry.height<=h,"always fits available height");
                    okay(geometry.bodyHeight>=0&&geometry.bodyHeight<=geometry.height,"viewport bounds");
                    if(geometry.stickyHeader)okay(geometry.bodyHeight>=48,"sticky mode preserves usable action area");
                    else okay(geometry.bodyHeight==geometry.height,"scrolls full shell when screen is tiny");
                    if(geometry.slotColumns==2)okay(geometry.width>=560&&geometry.height>=152,"two slots only if fully readable");
                    else okay(geometry.slotColumns==1,"one column fallback");
                    cases++;
                }
        SecondaryMenuLayout landscape=new SecondaryMenuLayout(568,184,1.0f);
        okay(landscape.stickyHeader&&landscape.slotColumns==1,"small landscape retains header, slots stay single column");
        SecondaryMenuLayout narrow=new SecondaryMenuLayout(500,124,2f);
        okay(!narrow.stickyHeader&&narrow.slotColumns==1,"large accessibility font in tight window scrolls everything");
        SecondaryMenuLayout roomy=new SecondaryMenuLayout(900,310,1f);
        okay(roomy.slotColumns==2&&roomy.stickyHeader,"roomy landscape admits two columns");
        SecondaryMenuLayout letters=new SecondaryMenuLayout(900,310,1.4f);
        okay(letters.slotColumns==1,"use a single column for larger type");
        System.out.println("PASS "+cases+" secondary menu bounds, text scales, compact scrolling and slot columns");
    }
}
