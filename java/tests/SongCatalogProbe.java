package com.gba2apk.game;
public final class SongCatalogProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        for(int at=2,id=0;at<v.length;id++){
            int player=v[at++],tracks=v[at++],priority=v[at++],voice=v[at++],count=v[at++];
            Game g=new Game(new byte[0]);g.ww(player+52,v[0]);g.ww(player+44,tracks);g.R[0]=id;
            g.stepFrame(700000);
            if(g.R[7]!=0x75||g.rb(player+9)!=priority||g.rw(player+48)!=voice)
                throw new AssertionError("metadatos de canción incorrectos "+id);
            for(int i=0;i<count;i++){
                int stream=v[at++];
                if(g.rw(tracks+80*i+64)!=stream)throw new AssertionError("pista distinta "+i);
                try{g.rb(stream);throw new AssertionError("payload musical no probado");}
                catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
            }
            try{NativeSongCatalog.playerIndex0(g,v[1]+4);throw new AssertionError("índice desalineado");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS selected players, song header and typed track pointer delivery");
    }
}
