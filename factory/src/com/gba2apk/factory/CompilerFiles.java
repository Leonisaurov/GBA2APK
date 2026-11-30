package com.gba2apk.factory;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;

/** The host filesystem contract of the bundled compiler, separate from Rhino. */
final class CompilerFiles {
    private static final byte[] AUTOMATIC_PROFILE="{\"seeds\":[],\"relocations\":[]}\n".getBytes(StandardCharsets.UTF_8);
    private static final String[] INPUTS={
        "arm.js","recompiler.js","java_backend.js","profile.json","exec_seeds.json","iwram_relocs.json",
        "pcm-lowering.js","find-pcm-loaders.js","video-lowering.js","halfword-candidates.js",
        "irq-table-lowering.js","crt-resource-audit.js","copied-interworking-proof.js","record-cursor-lowering.js",
        "mono-glyph-lowering.js","local-arm-dispatch.js","local-thumb-dispatch.js","bios-visual-lowering.js",
        "irq-bootstrap-lowering.js","cpuset-bank-audit.js","thumb-callback-catalog.js","direct-sound-tables.js","audio-player-descriptors.js","audio-sequence-template.js","dma-arm-bank.js","thumb-copy-loop-bank.js","stack-flash-reader.js","flash-catalog.js","palette-buffer-copy.js","oam-template.js","sprite-reset-template.js","save-section-layout.js","stack-flash-loops.js","bg-layer-layout.js","heap-lz77-assets.js","window-layout.js","song-catalog.js","compressed-sprite-sheets.js","sprite-palette-catalog.js","sprite-layout.js","obj-pivot-layout.js","sprite-animations.js","q8-sine-lowering.js","mp2k-track.js","mp2k-driver-lowering.js","mp2k-voices.js","frame-skin-catalog.js","menu-text-lowering.js",
        "snek-pcm.txt","snek-video.txt"
    };
    private static final String NATIVE="Native(Pcm|Video|CrtData|RecordCursor|MonoGlyph|LocalArmDispatch|LocalThumbDispatch|BiosVisual|IrqBoot|CpuSetBank|ThumbCallbacks|DirectSoundTables|AudioPlayerDescriptors|AudioSequenceTemplate|DmaArmBank|ThumbCopyLoopBank|FlashCatalog|PaletteBufferCopy|OamTemplate|SpriteResetTemplate|SaveSectionLayout|StackFlashLoops|BgLayerLayout|HeapLz77Assets|WindowLayout|SongCatalog|CompressedSpriteSheets|SpritePaletteCatalog|SpriteLayout|SpriteAnimations|Mp2kTrack|FrameSkin|MenuText)\\.java";
    private CompilerFiles(){}
    // This is the actual Factory path. Never select data by game code,
    // cartridge checksum, bundled diagnostic file or filename.
    static void configureProfile(Path input,byte[] explicit)throws IOException{
        Files.write(input.resolve("profile.json"),explicit==null?AUTOMATIC_PROFILE:explicit);
    }
    static String read(Path input,String name)throws IOException{
        if(!Arrays.asList(INPUTS).contains(name))throw new FileNotFoundException(name);
        return new String(Files.readAllBytes(input.resolve(name)),StandardCharsets.UTF_8);
    }
    static void write(Path out,String name,String data,boolean detached)throws IOException{
        if(!name.equals("Program.java")&&!name.matches("JavaBlock[0-9]+\\.java")&&
            !(detached&&name.matches(NATIVE)))throw new IOException("Salida inválida del compilador");
        Files.write(out.resolve(name),data.getBytes(StandardCharsets.UTF_8),StandardOpenOption.CREATE_NEW);
    }
}
