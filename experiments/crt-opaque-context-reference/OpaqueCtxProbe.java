package com.gba2apk.game;
final class OpaqueCtxProbe {
    private static final int SLOT=0x03000ce0, TARGET=0x03001540, NEIGHBOR=SLOT+4;
    private static void refuse(Runnable f,String error){
        try{f.run();}
        catch(IllegalStateException e){if(e.getMessage().contains(error))return;throw e;}
        throw new AssertionError("opaque context leaked: "+error);
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("strict detached fixture only");
        Game g=new Game(new byte[0]);
        g.ww(TARGET+4,0xabd31d45);g.ww(NEIGHBOR,0x9c21e7fd);
        // Fixture-only setup of independently proved opaque data state,
        // then materialize the pointer word as a separate ordinary write.
        g.R[0]=0x08000900;g.R[1]=TARGET;g.R[2]=0x84000008;
        g.beginPartialTypedCrtCopy(g.R[0],g.R[1],g.R[2],32);
        g.R[0]=0x08000a00;g.R[1]=NEIGHBOR;g.R[2]=0x84000001;
        g.beginPartialTypedCrtCopy(g.R[0],g.R[1],g.R[2],4);
        g.ww(SLOT,TARGET);
        if(g.rw(SLOT)!=TARGET)throw new AssertionError("pointer not materialized");
        refuse(()->g.requireStartupCode(TARGET,2),"todavía no preparada");
        refuse(()->g.rb(TARGET+0x8004),"dato IWRAM no convertido");
        refuse(()->g.rw(NEIGHBOR),"dato IWRAM no convertido");
        refuse(()->g.stepLogicFrame(200),"dato IWRAM no convertido: 0x3001544");
        if(g.R[0]!=TARGET||(g.iwram[0x1544]&255)!=0x45||(g.iwram[0x0ce4]&255)!=0xfd)
            throw new AssertionError("getter did not return pointer or opaque backing was overwritten");
        System.out.println("PASS detached getter returns the reference, indexed read refuses, target/neighbor retain unavailable bytes and no executable permission");
    }
}
