package com.gitsnup.mgbaandroid;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Locale;

/** Offline research only. No catalog resolver or runtime wiring. */
final class MisterEwramSubset {
    /** Equivalent VBA lines for unconditional, contiguous writes to canonical EWRAM only. */
    static String toVba(byte[] group){
        if(group==null||group.length==0||group.length>64*16||group.length%16!=0)return null;
        ByteBuffer words=ByteBuffer.wrap(group).order(ByteOrder.LITTLE_ENDIAN);
        StringBuilder out=new StringBuilder();
        while(words.hasRemaining()){
            int flags=words.getInt(), address=words.getInt(), reserved=words.getInt(), value=words.getInt();
            // Leave conditional control flow, IWRAM/code, ROM, I/O, mirrors and reserved metadata unsupported.
            if((flags&~0xf0)!=0||reserved!=0||(address&3)!=0||address<0x02000000||address>0x0203fffc)return null;
            int lanes=flags>>4,offset,width;
            switch(lanes){
                case 1:case 2:case 4:case 8:offset=Integer.numberOfTrailingZeros(lanes);width=1;break;
                case 3:case 12:offset=lanes==3?0:2;width=2;break;
                case 15:offset=0;width=4;break;
                default:return null;
            }
            int lowMask=width==4?-1:(1<<(width*8))-1;
            if((value&~(lowMask<<(offset*8)))!=0)return null;
            if(out.length()>0)out.append('\n');
            out.append(String.format(Locale.ROOT,"%08X:%0"+(width*2)+"X",address+offset,value>>>(offset*8)));
        }
        return CheatInput.normalize(5,out.toString());
    }
    private MisterEwramSubset(){}
}
