package com.gitsnup.mgbaandroid;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.cert.Certificate;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;

public final class OnlineCheatCatalogTest {
    private static final CheatIndex.Cart EN=new CheatIndex.Cart("BPEE",0,16777216,CheatCatalog.US);
    private static final CheatIndex.Cart ES=new CheatIndex.Cart("BPES",0,16777216,CheatCatalog.ES);
    private static final class Fixture extends HttpsURLConnection {
        final byte[] payload;
        final int status;
        long length=-1;
        String encoding;
        boolean read,disconnected;
        Fixture(URL url,byte[] payload,int status){super(url);this.payload=payload;this.status=status;}
        @Override public int getResponseCode(){return status;}
        @Override public long getContentLengthLong(){return length;}
        @Override public String getContentEncoding(){return encoding;}
        @Override public InputStream getInputStream(){read=true;return new ByteArrayInputStream(payload);}
        @Override public void disconnect(){disconnected=true;}
        @Override public void connect(){}
        @Override public boolean usingProxy(){return false;}
        @Override public String getCipherSuite(){return "";}
        @Override public Certificate[] getLocalCertificates(){return null;}
        @Override public Certificate[] getServerCertificates(){return null;}
    }
    private static void check(boolean x){if(!x)throw new AssertionError();}
    private static List<CheatCatalog.Entry> accepted(CheatIndex.Cart c,Fixture connection)throws Exception{
        List<CheatCatalog.Entry> rows=OnlineCheatCatalog.fetch(c,url->{
            check(OnlineCheatCatalog.ENDPOINT.equals(url.toString())&&url.getQuery()==null&&url.getUserInfo()==null);
            return connection;
        });
        check(connection.disconnected&&connection.read&&!connection.getInstanceFollowRedirects()
            &&!connection.getDoOutput()&&!connection.getUseCaches()&&"GET".equals(connection.getRequestMethod()));
        check(connection.getRequestProperties().size()==2);
        return rows;
    }
    private static void rejects(Fixture connection,boolean read)throws Exception{
        try{OnlineCheatCatalog.fetch(EN,url->connection);throw new AssertionError("Did not reject");}
        catch(IOException expected){check(connection.disconnected&&connection.read==read);}
    }
    public static void main(String[] args)throws Exception{
        URL endpoint=new URL(OnlineCheatCatalog.ENDPOINT);
        byte[] payload=Files.readAllBytes(Paths.get("catalog/cheats-v1.tsv"));
        List<CheatCatalog.Entry> en=accepted(EN,new Fixture(endpoint,payload,200));
        List<CheatCatalog.Entry> bundled=CheatCatalog.suggested(EN);
        check(en.size()==2&&en.size()==bundled.size());
        for(int i=0;i<en.size();i++)check(CheatBatch.key(en.get(i).format,en.get(i).codes)
            .equals(CheatBatch.key(bundled.get(i).format,bundled.get(i).codes)));
        check(accepted(ES,new Fixture(endpoint,payload,200)).isEmpty());
        check(accepted(new CheatIndex.Cart("BPEE",1,16777216,CheatCatalog.US),new Fixture(endpoint,payload,200)).isEmpty());
        check(accepted(new CheatIndex.Cart("BPEE",0,16777215,CheatCatalog.US),new Fixture(endpoint,payload,200)).isEmpty());
        check(accepted(new CheatIndex.Cart("BPEE",0,16777216,CheatCatalog.ES),new Fixture(endpoint,payload,200)).isEmpty());
        for(int status:new int[]{206,301,302,304,403,404,500})rejects(new Fixture(endpoint,payload,status),false);
        Fixture big=new Fixture(endpoint,payload,200);big.length=CheatCatalog.MAX_BYTES+1;
        rejects(big,false);
        Fixture encode=new Fixture(endpoint,payload,200);encode.encoding="gzip";
        rejects(encode,false);
        rejects(new Fixture(endpoint,new byte[CheatCatalog.MAX_BYTES+1],200),true);
        rejects(new Fixture(endpoint,"<html>".getBytes(StandardCharsets.UTF_8),200),true);
        rejects(new Fixture(endpoint,new byte[]{(byte)0xff},200),true);
        try{OnlineCheatCatalog.fetch(null,url->{throw new AssertionError("Opened without identity");});throw new AssertionError();}
        catch(IOException expected){}
        System.out.println("Online cheat catalog: GET privacy, exact edition, published fixture and rejection gates passed");
    }
}
