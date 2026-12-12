package com.gitsnup.mgbaandroid;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Random;
import static com.gitsnup.mgbaandroid.LibretroCheatCatalogTest.*;

public final class CheatProvidersTest {
    private static byte[] binary(int flags,int addr,int reserved,int value){
        return ByteBuffer.allocate(16).order(ByteOrder.LITTLE_ENDIAN)
            .putInt(flags).putInt(addr).putInt(reserved).putInt(value).array();
    }
    public static void main(String[] args)throws Exception{
        check(CheatProviders.ALL.size()==2&&CheatProviders.LIBRETRO.enabled()&&!CheatProviders.MISTER.enabled());
        try{CheatProviders.MISTER.find(BPES);throw new AssertionError("Disabled provider ran");}
        catch(IOException expected){}
        String rev="493bd57d76085920649f3e2e07fb14c766fc638b";
        String title="Synthetic (USA) (Rev 1)";
        CheatProviders.Provider p=CheatProviders.libretro((address,limit)->{
            if(address.equals(LibretroCheatCatalog.REF))return raw("{\"object\":{\"sha\":\""+rev+"\"}}");
            if(address.equals(LibretroCheatCatalog.dat(rev)))return raw("clrmamepro (\n)\n"+game(title,"BPEE","1F1C08FB",EN));
            check(address.contains(rev+"/cht/")&&address.endsWith("%28Rev%201%29%20%28Code%20Breaker%29.cht"));
            return raw(CHT);
        });
        CheatProviders.Result r=p.find(BPEE);
        check(r.provider==p&&r.provider.owner.equals("Libretro Database")&&r.heading().equals("Libretro · "+title));
        check(rev.equals(r.revision)&&r.artifact.contains(rev+"/cht/")&&r.rows.size()==1);
        check(p.sourcePage(r.revision).equals(CheatCatalog.SOURCE+"/tree/"+rev));
        for(String untrusted:new String[]{null,"", "abcdef", "../main", "https://invalid.example/"})
            check(p.sourcePage(untrusted).equals(CheatCatalog.SOURCE));
        check(CheatProviders.MISTER.sourcePage(rev).equals(CheatProviders.MISTER.home));
        check(p.find(BPES).artifact==null);
        Random rng=new Random(20261210);
        int combinations=0;
        for(int flags:new int[]{0x10,0x20,0x40,0x80,0x30,0xc0,0xf0}){
            for(int i=0;i<512;i++){
                int address=i%2==0?0x02000000:0x0203fffc;
                int data=rng.nextInt(),previous=rng.nextInt(), mask=0;
                for(int lane=0;lane<4;lane++)if((flags&(16<<lane))!=0)mask|=255<<(lane*8);
                int v=data&mask;
                String code=MisterEwramSubset.toVba(binary(flags,address,0,v));
                check(code!=null);
                int a=(int)Long.parseLong(code.substring(0,8),16), n=code.substring(9).length()/2;
                int set=(int)Long.parseLong(code.substring(9),16), actual=previous;
                check(a>=address&&a+n<=address+4);
                for(int j=0;j<n;j++){
                    int shift=(a-address+j)*8;
                    actual=(actual&~(255<<shift))|(((set>>>(8*j))&255)<<shift);
                }
                check(actual==((previous&~mask)|v));
                combinations++;
            }
        }
        for(int flags:new int[]{0x11,0x31,0x51,0xf6,0xff,0x00,0x50,0x90,0x60,0x130})
            check(MisterEwramSubset.toVba(binary(flags,0x02000000,0,0))==null);
        for(int address:new int[]{0x01fffffc,0x02000001,0x02040000,0x03000000,0x04000000,0x08000000})
            check(MisterEwramSubset.toVba(binary(0xf0,address,0,0))==null);
        check(MisterEwramSubset.toVba(binary(0x10,0x02000000,0,0x100))==null);
        check(MisterEwramSubset.toVba(binary(0xf0,0x02000000,1,0))==null);
        check(MisterEwramSubset.toVba(new byte[15])==null&&MisterEwramSubset.toVba(new byte[1040])==null);
        System.out.println("Provider provenance and disabled gate; "+combinations+" exact masked EWRAM equivalences");
    }
}
