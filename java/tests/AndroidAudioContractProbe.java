import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Template: the shell runner inserts MainActivity's actual audio methods. */
public final class AndroidAudioContractProbe {
    private final FakeGame game = new FakeGame();
    private final short[] pcm = new short[16];
    private AudioTrack sound;
    private int activeRate, pcmOffset, pcmLimit, pcmRate;

    // ACTIVITY_AUDIO_METHODS

    private static final class FakeGame {
        int rate = 32768;
        short[] next;
        int drainAudio(short[] out) {
            if (next == null) return 0;
            short[] data = next; next = null;
            System.arraycopy(data, 0, out, 0, data.length);
            return data.length;
        }
        int audioRate() { return rate; }
    }

    static final class AudioAttributes {
        static final int USAGE_GAME = 14, CONTENT_TYPE_MUSIC = 2;
        static final class Builder {
            Builder setUsage(int value) { return this; }
            Builder setContentType(int value) { return this; }
            AudioAttributes build() { return new AudioAttributes(); }
        }
    }

    static final class AudioFormat {
        static final int CHANNEL_OUT_MONO = 4, ENCODING_PCM_16BIT = 2;
        static final class Builder {
            Builder setSampleRate(int value) { return this; }
            Builder setEncoding(int value) { return this; }
            Builder setChannelMask(int value) { return this; }
            AudioFormat build() { return new AudioFormat(); }
        }
    }

    static final class AudioTrack {
        static final int WRITE_NON_BLOCKING = 1, ERROR_BAD_VALUE = -2, ERROR_DEAD_OBJECT = -6;
        static final ArrayDeque<Integer> scriptedWrites = new ArrayDeque<>();
        static final List<Integer> played = new ArrayList<>(), buffers = new ArrayList<>();
        static final List<Short> accepted = new ArrayList<>();
        static int created, releases, rateOfNextTrack, minSize = 2048;
        static boolean failBuild;
        final int rate = rateOfNextTrack;
        boolean released, dead;
        static int getMinBufferSize(int rate,int channels,int encoding) {
            rateOfNextTrack = rate;
            return minSize;
        }
        static final class Builder {
            Builder setAudioAttributes(AudioAttributes value) { return this; }
            Builder setAudioFormat(AudioFormat value) { return this; }
            Builder setBufferSizeInBytes(int value) { buffers.add(value); return this; }
            AudioTrack build() {
                if (failBuild) throw new IllegalArgumentException("scripted failed build");
                created++;
                return new AudioTrack();
            }
        }
        void play() { played.add(rate); }
        void release() {
            if (released) throw new AssertionError("double release");
            released = true; releases++;
        }
        int write(short[] samples,int offset,int count,int mode) {
            eq(WRITE_NON_BLOCKING, mode);
            if (released) throw new AssertionError("write on released track");
            int result = dead ? ERROR_DEAD_OBJECT : scriptedWrites.isEmpty() ? count : scriptedWrites.remove();
            if (result == ERROR_DEAD_OBJECT) dead = true;
            if (result > count) throw new AssertionError("fixture returned too many shorts");
            for (int i = 0; i < result; i++) accepted.add(samples[offset+i]);
            return result;
        }
    }

    private static void eq(Object expected,Object actual) {
        if (!expected.equals(actual)) throw new AssertionError(expected + " != " + actual);
    }
    private void tick(int rate,int... data) {
        game.rate = rate; game.next = new short[data.length];
        for (int i = 0; i < data.length; i++) game.next[i] = (short) data[i];
        playAudio();
    }
    private static List<Short> shorts(int... data) {
        List<Short> out = new ArrayList<>();
        for (int n : data) out.add((short)n);
        return out;
    }

    public static void main(String[] args) {
        AndroidAudioContractProbe test = new AndroidAudioContractProbe();
        test.tick(32768);
        test.tick(3999,1); test.tick(48001,2);
        eq(0,AudioTrack.created); eq(shorts(),AudioTrack.accepted);
        test.tick(32768,10); test.tick(32768,11);
        eq(1,AudioTrack.created); eq(0,AudioTrack.releases);
        test.tick(16384,12);
        eq(Arrays.asList(32768,16384),AudioTrack.played);
        eq(1,AudioTrack.releases);
        test.releaseSound(); test.releaseSound();
        eq(2,AudioTrack.releases);
        AudioTrack.minSize = AudioTrack.ERROR_BAD_VALUE;
        AudioTrack.failBuild = true;
        test.tick(16384,13);
        eq(4096,AudioTrack.buffers.get(2));
        eq(0,test.activeRate);
        AudioTrack.failBuild = false; AudioTrack.minSize = 2048;
        test.tick(16384,14);
        eq(shorts(10,11,12,14),AudioTrack.accepted);
        System.out.println("PASS empty/invalid rate, reuse, rate-change release/recreate, failed setup and later recovery");

        AudioTrack.accepted.clear();
        AudioTrack.scriptedWrites.add(2);
        test.tick(16384,20,21,22,23);
        test.tick(16384,24,25);
        eq(shorts(20,21,22,23,24,25),AudioTrack.accepted);
        AudioTrack.accepted.clear();
        AudioTrack.scriptedWrites.add(0);
        AudioTrack.scriptedWrites.add(0);
        test.tick(16384,26,27); test.tick(16384,28);
        eq(shorts(),AudioTrack.accepted);
        eq(1,test.game.next.length); // repeated backpressure didn't consume new samples
        test.playAudio();
        eq(shorts(26,27,28),AudioTrack.accepted);

        AudioTrack.accepted.clear();
        int count = AudioTrack.created;
        AudioTrack.scriptedWrites.add(1);
        AudioTrack.scriptedWrites.add(AudioTrack.ERROR_DEAD_OBJECT);
        test.tick(16384,29,30);
        test.tick(16384,31);
        eq(shorts(29),AudioTrack.accepted);
        eq(count,AudioTrack.created);
        test.playAudio(); // same rate, resume from the accepted offset
        eq(count+1,AudioTrack.created);
        eq(shorts(29,30,31),AudioTrack.accepted);

        AudioTrack.accepted.clear();
        AudioTrack.scriptedWrites.add(0);
        test.tick(16384,40,41);
        test.tick(32768,42); // old suffix is not played at the new rate
        eq(shorts(42),AudioTrack.accepted);
        AudioTrack.scriptedWrites.add(0);
        test.tick(32768,43,44);
        test.releaseSound(); // lifecycle boundary discards pre-pause PCM
        test.tick(32768,45);
        eq(shorts(42,45),AudioTrack.accepted);
        AudioTrack.scriptedWrites.add(AudioTrack.ERROR_BAD_VALUE);
        test.tick(32768,46);
        test.tick(32768,47);
        eq(shorts(42,45,47),AudioTrack.accepted);
        test.releaseSound();
        System.out.println("PASS non-blocking short/zero writes, dead-track retry, rate and lifecycle boundaries");
    }
}
