package com.gitsnup.mgbaandroid;
import java.io.IOException;

public final class StoredCheatsTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args)throws Exception{
        StoredCheats c=new StoredCheats();
        for(int i=0;i<512;i++)c.add(0,"Truco "+i,String.format(java.util.Locale.ROOT,"82000000 %04X",i),"Fuente · España");
        check(c.entries().size()==512);
        long original=c.entries().get(1).id;
        check(c.add(0,"Otro nombre","82000000 0001","Otra fuente").id==original);
        check(c.entries().size()==512);
        c=StoredCheats.decode(c.encode());
        check(c.get(original).source.equals("Fuente · España"));
        try{c.edit(original,0,"Duplicado","82000000 0002","");throw new AssertionError();}
        catch(IOException expected){}
        c.edit(original,0,"Editado","82000000 FFFF","");
        check(c.find(0,"82000000 0001")==null&&c.find(0,"82000000 FFFF").id==original);
        c.remove(original);
        c=StoredCheats.decode(c.encode());
        check(c.entries().size()==511&&c.get(original)==null);
        check(c.add(0,"Otro","82000000 0001","").id>512);
        try{StoredCheats.decode("!");throw new AssertionError();}catch(IOException expected){}
        try{StoredCheats.decode("R0JDMQ==");throw new AssertionError();}catch(IOException expected){}
        System.out.println("PASS 512 saved-off cheats, migration format, provenance, editing, dedup and malformed storage");
    }
}
