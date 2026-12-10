package com.gitsnup.mgbaandroid;

/** Fits Player submenus into the usable window, not the full device display. */
final class SecondaryMenuLayout {
    static final int MIN_TARGET=48, PADDING=10;
    final int width,height,bodyHeight,slotColumns;
    final boolean stickyHeader;

    SecondaryMenuLayout(int usableWidth,int usableHeight,float fontScale) {
        usableWidth=Math.max(0,usableWidth);
        usableHeight=Math.max(0,usableHeight);
        float font=Float.isFinite(fontScale)&&fontScale>=1f?fontScale:1f;
        int margin=Math.min(12,Math.min(usableWidth,usableHeight)/12);
        width=Math.min(620,usableWidth-2*margin);
        height=usableHeight-2*margin;
        int header=(int)Math.min(Integer.MAX_VALUE,Math.ceil(54.0*font));
        stickyHeader=height>=MIN_TARGET+2*PADDING && header<=height-MIN_TARGET-2*PADDING;
        bodyHeight=stickyHeader?height-header-2*PADDING:height;
        // A preview and readable label fit as a pair only at normal or lightly enlarged text.
        slotColumns=width-2*PADDING>=2*270 && height>=152 && font<=1.15f?2:1;
    }
}
