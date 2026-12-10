package com.gba2apk.game;
public final class SpriteLayoutProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);g.ww(v[0]-4,0x78c);
        g.stepFrame(700000);
        if(g.R[7]!=0x76||g.R[0]!=v[9])throw new AssertionError("callback no ejecutado");
        int p=v[0];
        if(g.rw(p)!=v[2]||g.rw(p+4)!=v[3]||g.rw(p+8)!=v[4]||g.rw(p+16)!=v[5]||
            g.rw(p+20)!=v[1]||g.rw(p+28)!=v[6]||g.rh(p+64)!=v[7]||g.rh(p+66)!=v[8]||
            g.rw(p-4)!=0x78c)throw new AssertionError("plantilla alterada "+g.rw(p)+" "+g.rw(p+4)+" "+g.rw(p+8)+" "+g.rw(p+16)+" "+g.rw(p+20)+" "+g.rw(p+28)+" "+g.rh(p+64)+" "+g.rh(p+66));
        try{NativeSpriteLayout.oam0(g,v[1],v[4],false);throw new AssertionError("puntero OAM incorrecto");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        g.CPSR|=Game.CPSR_T;g.R[14]=0x08000241;g.R[15]=v[10]&~1;
        if(Program.run(g,v[10])==0||g.R[7]!=v[11])throw new AssertionError("asignación de callback perdida");
        if(NativeSpriteLayout.indexedField(g,v[12],0)!=v[13]||
            NativeSpriteLayout.indexedField(g,v[12]+16,4)!=v[15]||
            NativeSpriteLayout.indexedField(g,v[12]+16,8)!=128||
            NativeSpriteLayout.indexedField(g,v[12]+16,12)!=1||
            NativeSpriteLayout.indexedWidth(g,v[16],4,v[16])!=128)
            throw new AssertionError("descriptor de mapa indexado");
        g.R[0]=0x06001000;g.R[1]=v[13];g.R[2]=0;
        if(!NativeSpriteLayout.readIndexedChunk(g)||g.R[1]!=v[13]+32||
            g.R[3]!=(v[17]*19|((337+v[17]*19)<<16)))throw new AssertionError("copia de paleta");
        for(int off=0;off<128;off+=32){
            g.R[1]=v[15]+off;g.R[2]=96-off;
            if(!NativeSpriteLayout.readIndexedChunk(g)||g.R[1]!=v[15]+off+32)
                throw new AssertionError("copia de bloque indexado");
            for(int j=0;j<8;j++){
                int expected=0;
                for(int k=0;k<4;k++)expected|=(((off+4*j+k)*7+v[17]*53)&255)<<(8*k);
                if(g.R[3+j]!=expected)throw new AssertionError("orden de píxeles incorrecto");
            }
        }
        g.R[1]=v[14]+4;g.R[2]=0;
        if(NativeSpriteLayout.readIndexedChunk(g))throw new AssertionError("desplazamiento no probado");
        g.R[1]=v[14];g.R[0]=0x04000000;
        if(NativeSpriteLayout.readIndexedChunk(g))throw new AssertionError("destino no probado");
        if(NativeSpriteLayout.indexedNameField(g,v[18],0)!=v[19]||
            NativeSpriteLayout.indexedNameField(g,v[18],12)!=2||
            NativeSpriteLayout.indexedNameField(g,v[18]+20,8)!=v[12]+16||
            NativeSpriteLayout.indexedNameByte(g,v[19],2)!='s')throw new AssertionError("nombre indexado");
        int shadow=v[20],oam=v[21];
        g.wh(shadow,v[7]+1);g.wh(shadow+2,53);g.ww(shadow+4,oam);
        g.ww(shadow+8,0x02003200);g.ww(shadow+12,0x02003300);g.ww(shadow+16,v[5]);g.ww(shadow+20,v[6]);
        if(NativeSpriteLayout.oam0(g,shadow,oam,false)!=v[2]||NativeSpriteLayout.oam0(g,shadow,oam,true)!=v[3])
            throw new AssertionError("typed shadow did not retain OAM");
        g.ww(shadow+20,v[6]+2);
        try{NativeSpriteLayout.oam0(g,shadow,oam,true);throw new AssertionError("unmatched shadow callback accepted");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS sprite attributes, live tile/palette tags and registered callbacks");
    }
}
