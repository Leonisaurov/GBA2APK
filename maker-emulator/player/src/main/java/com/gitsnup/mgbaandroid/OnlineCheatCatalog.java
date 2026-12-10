package com.gitsnup.mgbaandroid;

import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.util.List;
import javax.net.ssl.HttpsURLConnection;

/** Reads a shared, reviewed data file; cartridge identification never leaves the player. */
final class OnlineCheatCatalog {
    static final String ENDPOINT="https://raw.githubusercontent.com/Leonisaurov/GBA2APK/main/maker-emulator/catalog/cheats-v1.tsv";
    interface Connection { HttpsURLConnection open(URL url)throws IOException; }

    static List<CheatCatalog.Entry> fetch(CheatIndex.Cart cart)throws IOException{
        return fetch(cart,url->(HttpsURLConnection)url.openConnection());
    }

    static List<CheatCatalog.Entry> fetch(CheatIndex.Cart cart,Connection factory)throws IOException{
        if(cart==null||cart.sha==null||!cart.sha.matches("[a-f0-9]{64}"))
            throw new IOException("No se pudo identificar la ROM");
        HttpsURLConnection connection=factory.open(new URL(ENDPOINT));
        long start=System.nanoTime();
        try{
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(5000);
            connection.setRequestMethod("GET");
            connection.setRequestProperty("Accept","text/tab-separated-values, text/plain");
            connection.setRequestProperty("Accept-Encoding","identity");
            if(connection.getResponseCode()!=200)throw new IOException("Catálogo no disponible");
            long size=connection.getContentLengthLong();
            if(size>CheatCatalog.MAX_BYTES)throw new IOException("Catálogo demasiado grande");
            String encoding=connection.getContentEncoding();
            if(encoding!=null&&!"identity".equalsIgnoreCase(encoding))throw new IOException("Codificación no admitida");
            try(InputStream stream=new FilterInputStream(connection.getInputStream()){
                private void check()throws IOException{
                    if(System.nanoTime()-start>15_000_000_000L)throw new IOException("La descarga tardó demasiado");
                }
                @Override public int read()throws IOException{check();int v=super.read();check();return v;}
                @Override public int read(byte[] b,int off,int len)throws IOException{
                    check();int n=in.read(b,off,len);check();return n;
                }
            }){
                return CheatIndex.contribution(stream,cart);
            }
        }finally{
            connection.disconnect();
        }
    }
    private OnlineCheatCatalog(){}
}
