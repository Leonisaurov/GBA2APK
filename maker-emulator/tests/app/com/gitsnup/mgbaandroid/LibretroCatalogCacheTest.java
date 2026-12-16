package com.gitsnup.mgbaandroid;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import static com.gitsnup.mgbaandroid.LibretroCheatCatalogTest.*;

public final class LibretroCatalogCacheTest {
    private static final String OLD="493bd57d76085920649f3e2e07fb14c766fc638b",NEW="b123ba27b01f02bfd58f3224f7fe84c6df7a48be",THIRD="af6794285893c14969cf502bcda17dfa64765aa2";
    private static final String EN_TITLE="Synthetic (USA) (Rev 1)", ES_TITLE="Synthetic (Spain)";
    private static final String DAT="clrmamepro (\n)\n"+game(EN_TITLE,"BPEE","1F1C08FB",EN)+game(ES_TITLE,"BPES","8C4D3108",ES);
    private static final class Network implements LibretroCheatCatalog.Transport {
        String revision=OLD,etag="\"first\"";
        boolean offline, truncatedIndex, missingCollections;
        String brokenCollection;
        final List<String> refTags=new ArrayList<>();
        int indexes,collections;
        @Override public LibretroCheatCatalog.HttpResult get(String address,int bound,String tag)throws IOException{
            if(offline)throw new IOException("offline");
            if(address.equals(LibretroCheatCatalog.REF)){
                refTags.add(tag);
                if(etag.equals(tag))return new LibretroCheatCatalog.HttpResult(304,etag,null);
                return new LibretroCheatCatalog.HttpResult(200,etag,raw("{\"object\":{\"sha\":\""+revision+"\"}}"));
            }
            check(tag==null&&!address.contains(EN)&&!address.contains(ES));
            if(address.equals(LibretroCheatCatalog.dat(revision))){
                indexes++;
                String index=truncatedIndex?"clrmamepro (\n)\n"+game(ES_TITLE,"BPES","8C4D3108",ES)+"game (\n name \"Truncated\"\n":DAT;
                return new LibretroCheatCatalog.HttpResult(200,null,raw(index));
            }
            collections++;
            check(address.contains("/"+revision+"/cht/"));
            if(missingCollections||address.contains("Spain"))return new LibretroCheatCatalog.HttpResult(404,null,null);
            check(address.endsWith("Synthetic%20%28USA%29%20%28Rev%201%29%20%28Code%20Breaker%29.cht"));
            String content=brokenCollection!=null?brokenCollection:OLD.equals(revision)?CHT:CHT.replace("82000000","82000010");
            return new LibretroCheatCatalog.HttpResult(200,null,raw(content));
        }
    }
    public static void main(String[] args)throws Exception{
        File dir=Files.createTempDirectory("libretro-cache-test-").toFile();
        try{
            Network net=new Network();
            LibretroCatalogCache cache=new LibretroCatalogCache(dir,net);
            check(CheatProviders.libretroCatalog(cache,BPEE,CheatProviders.CacheAccess.OFFLINE)==null&&net.refTags.isEmpty());
            LibretroCatalogCache.Snapshot first=cache.refresh(BPEE);
            check(first.match.rows.size()==1&&first.match.edition.equals(EN_TITLE)&&first.match.revision.equals(OLD)&&first.checkedAtMillis>0);
            check(net.refTags.equals(Collections.singletonList(null))&&net.indexes==1&&net.collections==1);
            LibretroCatalogCache after=new LibretroCatalogCache(dir,(address,bound,tag)->{
                throw new AssertionError("Opening a saved catalog must not ask the network for "+address);
            });
            check(CheatProviders.libretroCatalog(after,BPEE,CheatProviders.CacheAccess.OFFLINE).rows.get(0).codes.startsWith("82000000"));
            check(CheatProviders.libretroCatalog(after,BPES,CheatProviders.CacheAccess.OFFLINE)==null);
            CheatIndex.Cart forged=new CheatIndex.Cart("BPEE",1,16777216,CheatCatalog.US,EN,0x1f1c08fbL);
            check(cache.read(forged)==null&&cache.read(BPES)==null);

            // A process restart still performs only the conditional reference request.
            after=new LibretroCatalogCache(dir,net);
            check(CheatProviders.libretroCatalog(after,BPEE,CheatProviders.CacheAccess.CONSENTED_REFRESH).rows.size()==1);
            check(net.indexes==1&&net.collections==1&&net.refTags.get(1).equals("\"first\""));
            check(after.refresh(BPES).match.rows.isEmpty());
            check(after.read(BPES).match.edition.equals(ES_TITLE)&&net.indexes==1&&net.collections==4);
            check(after.refresh(BPES).match.rows.isEmpty()&&net.indexes==1&&net.collections==7);

            net.offline=true;
            try{after.refresh(BPEE);throw new AssertionError();}catch(IOException expected){}
            check(after.read(BPEE).match.revision.equals(OLD));net.offline=false;

            net.revision=NEW;net.etag="W/\"second\"";
            net.truncatedIndex=true;
            boolean refused=false;
            try{after.refresh(BPEE);}catch(IOException expected){refused=true;}
            if(!refused)throw new AssertionError("A truncated pinned index must not replace the exact-edition cache");
            check(after.read(BPEE).match.revision.equals(OLD)&&after.read(BPEE).match.rows.size()==1);
            net.truncatedIndex=false;
            check(after.refresh(BPEE).match.rows.get(0).codes.startsWith("82000010"));
            check(after.read(BPEE).match.revision.equals(NEW)&&net.indexes==3);
            net.revision=THIRD;net.etag="\"third\"";
            for(String bad:Arrays.asList("bad",CHT.replace("cheats = 2","cheats = broken"),
                    CHT+"cheats = 3\n",CHT+"cheats = invalid duplicate\n",
                    "cheats = 2\n", CHT.substring(0,CHT.indexOf("cheat1_desc")))){
                net.brokenCollection=bad;
                try{after.refresh(BPEE);throw new AssertionError("Malformed or incomplete provider collection replaced the snapshot");}
                catch(IOException expected){}
                LibretroCatalogCache.Snapshot preserved=after.read(BPEE);
                check(preserved.match.revision.equals(NEW)&&preserved.match.rows.size()==1
                    &&preserved.match.rows.get(0).codes.startsWith("82000010"));
            }
            net.brokenCollection=null;
            check(after.refresh(BPEE).match.revision.equals(THIRD)&&net.indexes==4);

            File snapshot=new File(dir,"catalog-"+CheatCatalog.US);
            try(RandomAccessFile file=new RandomAccessFile(snapshot,"rw")){
                file.seek(file.length()-1);file.write(1);
            }
            check(after.read(BPEE)==null&&after.read(BPES)!=null);
            // Repairs from the shared immutable index; no other cartridge cache changes.
            check(after.refresh(BPEE).match.rows.size()==1&&net.indexes==4);
            // An empty lookup is visible offline, but must not make a transient
            // collection miss permanent until the provider's commit changes.
            Files.delete(snapshot.toPath());
            net.missingCollections=true;
            check(after.refresh(BPEE).match.rows.isEmpty());
            int attempts=net.collections;
            check(after.read(BPEE).match.rows.isEmpty()&&net.collections==attempts);
            net.missingCollections=false;
            check(after.refresh(BPEE).match.rows.size()==1);
            check(after.read(BPEE).match.revision.equals(THIRD)&&net.collections==attempts+1&&net.indexes==4);
            check(Arrays.stream(dir.list()).noneMatch(n->n.endsWith(".tmp")));
        }finally{
            for(File f:Objects.requireNonNull(dir.listFiles()))Files.delete(f.toPath());
            Files.delete(dir.toPath());
        }
        System.out.println("Libretro raw snapshot, exact identity, atomic repair, restart, offline and ETag/304 passed");
    }
}
