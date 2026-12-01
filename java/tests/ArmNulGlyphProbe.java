package com.gba2apk.game;
import java.util.Arrays;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class ArmNulGlyphProbe {
    public static void main(String[] in)throws Exception{
        boolean ref=in[0].equals("--reference");
        byte[] data=ref?Files.readAllBytes(Paths.get(in[1])):new byte[0];
        String[] a=ref?Arrays.copyOfRange(in,2,in.length):in;
        int txt=Integer.parseInt(a[0]),font=Integer.parseInt(a[1]),x=Integer.parseInt(a[2]),y=Integer.parseInt(a[3]);
        int cx=Integer.parseInt(a[4]), first=Integer.parseInt(a[5]), table=Integer.parseInt(a[6]),
            rowReg=Integer.parseInt(a[7]),cursorReg=Integer.parseInt(a[8]);
        if(Program.NO_CARTRIDGE==ref)throw new AssertionError("Wrong cartridge mode");
        Game g=new Game(data);g.stepFrame(700000);
        if(g.R[0]!=txt+35||g.R[cursorReg]!=table+8||g.R[rowReg]!=first+16)throw new AssertionError("Wrong cursor after NUL");
        StringBuilder pixels=new StringBuilder();
        for(int row=0;row<8;row++)for(int n=0;n<4;n++)for(int col=0;col<8;col++){
            int glyph=new int[]{2,0,1,2}[n];
            int color=(glyph>0&&(row+(col+glyph)*glyph)%(glyph+2)==0)?31:0;
            int at=0x06000000+(y+row)*240+x+n*8+col,v=g.rb(at);
            if(v!=color)throw new AssertionError("Wrong rendered pixel "+Integer.toHexString(at)+" got "+v+" want "+color);
            pixels.append(v==0?'0':'1');
        }
        for(int line=0;line<2;line++)for(int row=0;row<8;row++)for(int n=0;n<2;n++)for(int col=0;col<8;col++){
            int glyph=1+((n+line+1)&1);
            int color=(row+(col+glyph)*glyph)%(glyph+2)==0?31:0;
            int at=0x06000000+(first+line*8+row)*240+cx+n*8+col,v=g.rb(at);
            if(v!=color)throw new AssertionError("Wrong catalog pixel "+Integer.toHexString(at)+" got "+v+" want "+color);
            pixels.append(v==0?'0':'1');
        }
        System.out.println(Integer.toHexString(g.CPSR)+" "+Arrays.toString(g.R)+" "+pixels);
        if(!ref){
            for(int ptr:new int[]{txt,font+64,table})try{g.rw(ptr);throw new AssertionError("Exposed ordinary cartridge read");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
            Class<?> c=Class.forName("com.gba2apk.game.NativeArmNulText");
            for(boolean row:new boolean[]{false,true}){
                java.lang.reflect.Method method=c.getDeclaredMethod(row?"row0":"char0",Game.class);
                Game bad=new Game(data);bad.R[0]=txt+5;bad.R[10]=font+65;bad.R[4]=1;bad.R[5]=8;bad.R[6]=4;
                try{method.invoke(null,bad);throw new AssertionError("accepted unknown cursor/source");}
                catch(java.lang.reflect.InvocationTargetException e){
                    if(!(e.getCause() instanceof IllegalStateException))throw e;
                    if(bad.R[0]!=txt+5||bad.R[10]!=font+65)throw new AssertionError("invalid read committed writeback");
                }
            }
            java.lang.reflect.Method label=c.getDeclaredMethod("label0",Game.class);
            for(int[] r:new int[][]{{first+1,table},{first+16,table+8},{first,table+4}}){
                Game bad=new Game(data);bad.R[rowReg]=r[0];bad.R[cursorReg]=r[1];
                try{label.invoke(null,bad);throw new AssertionError("accepted invalid catalogue index/cursor");}
                catch(java.lang.reflect.InvocationTargetException e){
                    if(!(e.getCause() instanceof IllegalStateException)||bad.R[cursorReg]!=r[1])throw e;
                }
            }
            java.lang.reflect.Method read=c.getDeclaredMethod("char0",Game.class);
            Game ram=new Game(data);ram.R[0]=0x02000020;ram.wb(ram.R[0],55);read.invoke(null,ram);
            if(ram.R[0]!=0x02000021||ram.R[4]!=55)throw new AssertionError("ordinary RAM fallback lost");
        }
    }
}
