package app.gbamaker.maker;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;

final class RomPresentation {
    private RomPresentation(){}
    static String title(File rom,String fallback) throws IOException {
        byte[] header=new byte[0xc0];
        try(FileInputStream in=new FileInputStream(rom)){
            int n=0;
            while(n<header.length){
                int count=in.read(header,n,header.length-n);
                if(count<=0)return fallback;
                n+=count;
            }
        }
        if((header[0xb2]&255)!=0x96)return fallback;
        StringBuilder name=new StringBuilder(12);
        for(int i=0xa0;i<0xac;i++){
            int c=header[i]&255;
            if(c==0)break;
            if(c<32||c>126)return fallback;
            name.append((char)c);
        }
        String value=name.toString().trim();
        return value.isEmpty()?fallback:value;
    }
}
