package com.gba2apk.game;

public final class ActorStackTemplateProbe {
    private static void reject(Game g,int template,int oam){
        try{
            NativeSpriteLayout.actorOam(g,template,oam,true);
            throw new AssertionError("unproved image descriptor accepted");
        }catch(IllegalStateException e){
            if(!e.getMessage().contains("cartucho no traducida"))throw e;
        }
    }

    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);
        int template=v[0],oam=v[1],animation=v[2],image=v[3],affine=v[4],size=v[5];
        if(NativeSpriteLayout.actorOamField(g,oam,1,1)!=((v[6]>>>8)&255)||
            NativeSpriteLayout.actorOamField(g,oam,2,2)!=(v[6]>>>16)||
            NativeSpriteLayout.actorOamField(g,oam,4,4)!=v[7])throw new AssertionError("typed OAM fields");
        try{
            NativeSpriteLayout.actorOamField(g,oam,8,1);
            throw new AssertionError("OAM read escaped bounds");
        }catch(IllegalStateException e){
            if(!e.getMessage().contains("cartucho no traducida"))throw e;
        }
        g.R[13]=template-96;
        g.ww(template+4,oam);g.ww(template+8,animation);g.ww(template+12,image);g.ww(template+16,affine);
        if(NativeSpriteLayout.actorOam(g,template,oam,false)!=v[6])throw new AssertionError("ROM actor template");
        g.ww(template+12,template+28);g.ww(template+28,0x1234);g.ww(template+32,0xff230000|size);
        if(NativeSpriteLayout.actorOam(g,template,oam,false)!=v[6]||
            NativeSpriteLayout.actorOam(g,template,oam,true)!=v[7])throw new AssertionError("stack actor template");
        g.wh(template+32,size+32);reject(g,template,oam);
        g.wh(template+32,size);g.R[13]=template-516;reject(g,template,oam);
        g.R[13]=template-96;g.ww(template+12,template+24);
        g.ww(template+24,0x71ff);g.ww(template+28,0x99110000|size);
        if(NativeSpriteLayout.actorOam(g,template,oam,false)!=v[6]||
            NativeSpriteLayout.actorOam(g,template,oam,true)!=v[7])throw new AssertionError("adjacent actor template");
        g.wh(template+28,size+32);reject(g,template,oam);
        g.wh(template+28,size);g.ww(template+12,template+20);reject(g,template,oam);
        g.ww(template+32,0xff230000|size);
        g.ww(template+12,template+28);g.ww(template+8,animation+4);reject(g,template,oam);
        System.out.println("PASS exact actor OAM with stack image descriptor and lifetime guards");
    }
}
