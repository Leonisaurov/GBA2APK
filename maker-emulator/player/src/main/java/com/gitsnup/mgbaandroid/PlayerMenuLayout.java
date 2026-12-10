package com.gitsnup.mgbaandroid;

final class PlayerMenuLayout {
    final int width, bodyHeight, columns;
    PlayerMenuLayout(int widthDp,int heightDp,float fontScale){
        width=Math.max(0,Math.min(620,widthDp-24));
        bodyHeight=Math.max(64,heightDp-108);
        float font=Math.max(1f,Float.isFinite(fontScale)?fontScale:1f);
        // Preserve at least two wrappers around glyph and text; high font
        // scales use fewer columns instead of truncating or shrinking labels.
        columns=Math.max(1,Math.min(3,(int)((width-22)/(138*font))));
    }
}
