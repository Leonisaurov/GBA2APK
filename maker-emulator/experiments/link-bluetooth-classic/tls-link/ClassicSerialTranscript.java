package com.gitsnup.mgbaandroid;

import java.io.*;

/** Lab-only serial boundary after explicit StreamTlsLab authorization. */
final class ClassicSerialTranscript {
    static void write(StreamTlsLab channel,DirectLanWire.Event event) throws IOException {
        ByteArrayOutputStream bytes=new ByteArrayOutputStream(16);
        DirectLanWire.writeEvent(new DataOutputStream(bytes),event);
        channel.payload(bytes.toByteArray());
    }
    static DirectLanWire.Event read(StreamTlsLab channel) throws IOException {
        try {
            return DirectLanWire.readEvent(new DataInputStream(new ByteArrayInputStream(channel.payload(16))));
        } catch(IllegalArgumentException invalid){throw new IOException("Bad serial frame",invalid);}
    }
    static void host(StreamTlsLab channel, long epoch, long round) throws IOException {
        write(channel,new DirectLanWire.Event(1,epoch,round,0x1234,2));
        require(read(channel),2,epoch,round,0xabcd,2);
    }
    static void guest(StreamTlsLab channel, long epoch, long round) throws IOException {
        require(read(channel),1,epoch,round,0x1234,2);
        write(channel,new DirectLanWire.Event(2,epoch,round,0xabcd,2));
    }
    static void require(DirectLanWire.Event event,int kind,long epoch,long round,int word,int baud)
            throws IOException {
        if(event.kind!=kind || event.epoch!=epoch || event.round!=round || event.word!=word ||
           event.baud!=baud)throw new IOException("Unexpected lab serial event");
    }
}
