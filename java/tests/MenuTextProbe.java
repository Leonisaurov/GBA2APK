package com.gba2apk.game;
public final class MenuTextProbe {
    public static void main(String[] args){
        int load=Integer.parseInt(args[0]),src=Integer.parseInt(args[1]),metrics=Integer.parseInt(args[2]);
        for(int j=14;j<args.length-3;j++){
            int expected=Integer.parseInt(args[j]),p=src+j-14;
            Game g=new Game(new byte[0]);g.R[4]=p;g.R[15]=load;g.CPSR|=32;
            if(Program.run(g,load|1)==0||g.R[0]!=expected||NativeMenuText.read(g,p)!=expected)
                throw new AssertionError("encoded token lost");
        }
        Game g=new Game(new byte[0]);
        for(int i=0;i<13;i++)if(NativeMenuText.icon(g,metrics+4*i,metrics,0)!=i*2||
           NativeMenuText.icon(g,metrics+4*i,metrics,2)!=8*(1+i%3)||
           NativeMenuText.icon(g,metrics+4*i,metrics,3)!=12)throw new AssertionError("button geometry");
        for(int p:new int[]{src-1,src+args.length-17}){
            try{NativeMenuText.read(g,p);throw new AssertionError("unproven text");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        int font=Integer.parseInt(args[3]),variant=Integer.parseInt(args[4]);
        for(int i=0;i<512;i++)if(NativeMenuText.width(g,font+i)!=1+(i+variant)%15)
            throw new AssertionError("glyph width");
        int rows=Integer.parseInt(args[5]),callback=Integer.parseInt(args[6]);
        for(int i=0;i<8;i++){
            int row=rows+12*i;
            if(NativeMenuText.attribute(g,row,rows,4)!=8+i||
               NativeMenuText.attribute(g,row,rows,5)!=8+variant||
               NativeMenuText.renderer(g,row,rows)!=(i<7?callback:0))
                throw new AssertionError("font configuration");
        }
        try{NativeMenuText.renderer(g,rows+1,rows);throw new AssertionError("misaligned renderer");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        int atlas=Integer.parseInt(args[7]);
        for(int k:new int[]{0,4,28,512,515,524,527})
            if(NativeMenuText.tilePair(g,atlas+k)!=((k*5^(k>>>4)^0x5a^variant*17)&255))
                throw new AssertionError("incorrect 4bpp pair");
        for(int k:new int[]{32,36,atlas-1}){
            int address=k>512?k:atlas+k;
            try{NativeMenuText.tilePair(g,address);throw new AssertionError("unoccupied pixels");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        int glyphs=Integer.parseInt(args[8]),colors=Integer.parseInt(args[9]),stride=variant==0?32:64;
        int pos=glyphs+(0xbc+variant)*stride;
        for(int i=0;i<stride;i++)
            if(NativeMenuText.glyphByte(g,pos+i)!=((i*11^0x39^variant*13)&255))
                throw new AssertionError("incorrect 2bpp pixels");
        if(NativeMenuText.glyphHalf(g,pos)!=((0x39^variant*13)|((11^0x39^variant*13)<<8))||
           NativeMenuText.paletteIndex(g,colors+0x9e,colors)!=2*27+1*9+0*3+2)
            throw new AssertionError("incorrect glyph pair or palette enumeration");
        try{NativeMenuText.glyphByte(g,glyphs+0xe7*stride);throw new AssertionError("unproven glyph");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        int style=Integer.parseInt(args[10]),phrase=Integer.parseInt(args[11]);
        for(int i=0;i<3;i++)
            if(NativeMenuText.color(g,style,i)!=new int[]{variant,9+variant,14-variant}[i])
                throw new AssertionError("incorrect text color");
        if(NativeMenuText.read(g,phrase)!=0xd1||NativeMenuText.read(g,phrase+5)!=255)
            throw new AssertionError("incorrect styled text stream");
        int matrix=Integer.parseInt(args[12]),first=Integer.parseInt(args[13]);
        for(int i=0;i<6;i++){
            int entry=NativeMenuText.page(g,matrix+4*i);
            if(entry!=first+8*i||NativeMenuText.read(g,entry)!=0x40+i||NativeMenuText.read(g,entry+7)!=255)
                throw new AssertionError("incorrect page introduction");
        }
        try{NativeMenuText.page(g,matrix+24);throw new AssertionError("out-of-range page");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        int dialog=Integer.parseInt(args[args.length-3]),arrow=Integer.parseInt(args[args.length-2]);
        for(int i=0;i<6;i++)
            if(NativeMenuText.read(g,dialog+i)!=new int[]{0xb4+variant,0xfd,1,0xfe,0xca,0xff}[i])
                throw new AssertionError("placeholder text reader contract");
        for(int i=0;i<4;i++)if(NativeMenuText.read(g,arrow+i)!=new int[]{variant*8,16,32,16}[i])
            throw new AssertionError("cursor offset contract");
        int cursor=Integer.parseInt(args[args.length-1]);
        if(NativeMenuText.tilePair(g,cursor)!=((64*7+43+variant)&255))
            throw new AssertionError("cursor tile pair");
        try{NativeMenuText.tilePair(g,cursor+49);throw new AssertionError("unused cursor tiles");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS detached pages and text, colors, widths, typed icon/font pixels");
    }
}
