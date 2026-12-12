package com.gitsnup.mgbaandroid;

import java.io.IOException;
import java.io.File;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** Transport-neutral source registration. Only enabled providers can fetch. */
final class CheatProviders {
    interface Lookup { Result find(Provider provider,CheatIndex.Cart cart)throws IOException; }
    static final class Provider {
        final String id,label,owner,home,disabledReason,consent;
        private final Lookup lookup;
        Provider(String id,String label,String owner,String home,String disabledReason,String consent,Lookup lookup){
            this.id=id;this.label=label;this.owner=owner;this.home=home;this.disabledReason=disabledReason;
            this.consent=consent;this.lookup=lookup;
        }
        boolean enabled(){return lookup!=null;}
        // Use the registered source, never a link from a downloaded catalog.
        String sourcePage(String revision){
            return "libretro".equals(id)&&revision!=null&&revision.matches("[a-f0-9]{40}")
                ?home+"/tree/"+revision:home;
        }
        Result find(CheatIndex.Cart cart)throws IOException{
            if(!enabled())throw new IOException(disabledReason);
            return lookup.find(this,cart);
        }
    }
    static final class Result {
        final Provider provider;
        final String edition,revision,artifact;
        final List<CheatCatalog.Entry> rows;
        final CheatCatalog.ParseReport report;
        final long checkedAtMillis;
        Result(Provider provider,String edition,String revision,String artifact,List<CheatCatalog.Entry> rows,CheatCatalog.ParseReport report){
            this(provider,edition,revision,artifact,rows,report,0);
        }
        Result(Provider provider,String edition,String revision,String artifact,List<CheatCatalog.Entry> rows,CheatCatalog.ParseReport report,long checkedAtMillis){
            this.checkedAtMillis=checkedAtMillis;
            this.provider=provider;this.edition=edition;this.revision=revision;this.artifact=artifact;
            this.rows=Collections.unmodifiableList(new java.util.ArrayList<>(rows));this.report=report;
        }
        String heading(){return edition==null?provider.label:provider.label+" · "+edition;}
    }
    static Provider libretro(LibretroCheatCatalog.Source source){
        return new Provider("libretro","Libretro","Libretro Database",CheatCatalog.SOURCE,null,
            "Se compara la ROM aquí con el índice No-Intro. Si coincide, GitHub recibe el título de la colección solicitada, tu IP y datos de conexión, no tu ROM ni sus huellas. Los códigos externos pueden fallar o afectar tu partida. Nada se activa al descargar.",
            (provider,cart)->{
                LibretroCheatCatalog.Match found=LibretroCheatCatalog.lookup(cart,source);
                return new Result(provider,found.edition,found.revision,found.artifact,found.rows,found.report);
            });
    }
    static final Provider LIBRETRO=libretro(LibretroCheatCatalog::get);
    enum CacheAccess { OFFLINE, CONSENTED_REFRESH }
    static Result libretroCatalog(File directory,CheatIndex.Cart cart,CacheAccess access)throws IOException{
        return libretroCatalog(new LibretroCatalogCache(directory,LibretroCheatCatalog::getConditional),cart,access);
    }
    static Result libretroCatalog(LibretroCatalogCache cache,CheatIndex.Cart cart,CacheAccess access)throws IOException{
        switch(access){
            case OFFLINE:return cachedResult(cache.read(cart));
            case CONSENTED_REFRESH:return cachedResult(cache.refresh(cart));
            default:throw new AssertionError(access);
        }
    }
    static Result cachedResult(LibretroCatalogCache.Snapshot snapshot){
        if(snapshot==null)return null;
        LibretroCheatCatalog.Match match=snapshot.match;
        return new Result(LIBRETRO,match.edition,match.revision,match.artifact,match.rows,match.report,snapshot.checkedAtMillis);
    }
    static final Provider MISTER=new Provider("mister","MiSTer / GameHacking.org","GameHacking.org y sus colaboradores; distribución MiSTer",
        "https://github.com/MiSTer-devel/Cheats_MiSTer",
        "No disponible: pendiente de confirmar el permiso de uso y validar los códigos binarios de GBA.",null,null);
    static final List<Provider> ALL=Collections.unmodifiableList(Arrays.asList(LIBRETRO,MISTER));
    private CheatProviders(){}
}
