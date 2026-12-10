package com.gitsnup.mgbaandroid;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.os.Process;
import android.util.Log;

import java.util.concurrent.locks.LockSupport;

/** Optional PCM sink. All AudioTrack operations run off the core owner. */
final class DirectAudio {
    static final int RATE=32768, CHANNELS=2, MAX_FRAMES=640;
    private static final int SLOTS=4;
    private static final int OUTPUT_FRAMES=MAX_FRAMES*2; // lower rate control can duplicate frames
    private final short[][] queue=new short[SLOTS][OUTPUT_FRAMES*CHANNELS];
    private final SpeedPcm converter=new SpeedPcm(); // core owner only
    private final short[] converted=new short[OUTPUT_FRAMES*CHANNELS];
    private int configuredSpeed=FramePacer.NORMAL;
    private final int[] length=new int[SLOTS];
    private final long[] stamps=new long[SLOTS];
    private volatile long write, read, generation;
    private volatile boolean closed;
    private final Thread playback;

    DirectAudio() {
        playback=new Thread(this::playbackLoop,"MakerPcmPlayback");
        playback.setDaemon(true);
        playback.start();
    }

    /** Core owner only. New rate/session invalidates all old packets and flushes AudioTrack. */
    void configure(boolean active,int speed) {
        if(closed || (((generation&1L)!=0)==active && configuredSpeed==speed))return;
        converter.reset(speed);
        configuredSpeed=speed;
        long epoch=generation;
        generation=(((epoch>>>1)+1)<<1)|(active?1L:0L);
        LockSupport.unpark(playback);
    }

    /** Core owner only. A full queue drops this packet; never wait or call AudioTrack. */
    boolean offer(short[] interleaved,int frames) {
        long epoch=generation;
        if(closed || (epoch & 1L)==0 || frames<=0 || frames>MAX_FRAMES ||
            interleaved==null || interleaved.length<frames*CHANNELS)return false;
        // Consume the resampler phase even if playback falls behind and this packet is dropped.
        int n=converter.convert(interleaved,frames,converted)*CHANNELS;
        if(n==0)return false;
        long pos=write;
        if(pos-read>=SLOTS)return false;
        int i=(int)pos&(SLOTS-1);
        System.arraycopy(converted,0,queue[i],0,n);
        length[i]=n;
        stamps[i]=epoch;
        write=pos+1;
        LockSupport.unpark(playback);
        return true;
    }

    /** Activity/UI thread only. Irreversible and non-joining. */
    void close() {
        closed=true;
        LockSupport.unpark(playback);
    }

    private void playbackLoop() {
        try { Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO); }
        catch(RuntimeException ignored) { /* priority is optional */ }
        AudioTrack track=null;
        long seen=-1;
        boolean failed=false, playing=false;
        try {
            while(!closed) {
                long epoch=generation;
                if(epoch!=seen) {
                    seen=epoch;
                    failed=false;
                    if(track!=null) {
                        if(playing)track.pause();
                        track.flush();
                    }
                    playing=false;
                }
                final long pos=read;
                if(pos==write) {
                    LockSupport.parkNanos(10_000_000L);
                    continue;
                }
                final int i=(int)pos&(SLOTS-1);
                try {
                    if((epoch&1L)==0 || stamps[i]!=epoch || failed ||
                        generation!=epoch || closed)continue;
                    if(track==null)track=openTrack();
                    if(track==null){failed=true;continue;}
                    if(generation!=epoch || closed)continue;
                    if(!playing){track.play();playing=true;}
                    if(generation!=epoch || closed)continue;
                    // Precisely one request. If Android cannot take all of the
                    // packet now, discard the remainder rather than retrying.
                    final int accepted=track.write(queue[i],0,length[i],AudioTrack.WRITE_NON_BLOCKING);
                    if(accepted<0 || accepted%CHANNELS!=0) {
                        Log.w("MakerDirectAudio","PCM output failed; video remains active");
                        release(track);
                        track=null;
                        playing=false;
                        failed=true; // retry only on a new foreground session
                    }
                } finally {
                    read=pos+1;
                }
            }
        } catch(RuntimeException e) {
            Log.w("MakerDirectAudio","Audio disabled; video remains active",e);
        } finally {
            closed=true;
            release(track);
        }
    }

    private static AudioTrack openTrack() {
        int min=AudioTrack.getMinBufferSize(RATE,AudioFormat.CHANNEL_OUT_STEREO,
            AudioFormat.ENCODING_PCM_16BIT);
        if(min<=0 || min>262144)return null;
        int size=(Math.max(min,4*MAX_FRAMES*CHANNELS*2)+3)&~3;
        AudioTrack t=new AudioTrack.Builder()
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_GAME)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setAudioFormat(new AudioFormat.Builder().setSampleRate(RATE)
                .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
            .setBufferSizeInBytes(size).setTransferMode(AudioTrack.MODE_STREAM).build();
        if(t.getState()==AudioTrack.STATE_INITIALIZED)return t;
        release(t);
        return null;
    }

    private static void release(AudioTrack t) {
        if(t!=null)try{t.release();}catch(RuntimeException ignored){}
    }
}
