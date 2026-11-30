package com.gba2apk.game;
public final class MenuTextProbe {
    public static void main(String[] args){
        int load=Integer.parseInt(args[0]),src=Integer.parseInt(args[1]),metrics=Integer.parseInt(args[2]);
        for(int j=8;j<args.length;j++){
            int expected=Integer.parseInt(args[j]),p=src+j-8;
            Game g=new Game(new byte[0]);g.R[4]=p;g.R[15]=load;g.CPSR|=32;
            if(Program.run(g,load|1)==0||g.R[0]!=expected||NativeMenuText.read(g,p)!=expected)
                throw new AssertionError("encoded token lost");
        }
        Game g=new Game(new byte[0]);
        for(int i=0;i<13;i++)if(NativeMenuText.icon(g,metrics+4*i,metrics,0)!=i*2||
           NativeMenuText.icon(g,metrics+4*i,metrics,2)!=8*(1+i%3)||
           NativeMenuText.icon(g,metrics+4*i,metrics,3)!=12)throw new AssertionError("button geometry");
        for(int p:new int[]{src-1,src+args.length-8}){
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
        System.out.println("PASS detached text, widths, attributes and occupied icon pixels");
    }
}
