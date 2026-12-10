package com.gba2apk.factory;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.BufferedInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** The host filesystem contract of the bundled compiler, separate from Rhino. */
final class CompilerFiles {
    private static final byte[] AUTOMATIC_PROFILE="{\"seeds\":[],\"relocations\":[]}\n".getBytes(StandardCharsets.UTF_8);
    private static final String[] INPUTS={
        "arm.js","recompiler.js","java_backend.js","profile.json","exec_seeds.json","iwram_relocs.json",
        "pcm-lowering.js","find-pcm-loaders.js","video-lowering.js","halfword-candidates.js",
        "irq-table-lowering.js","crt-resource-audit.js","gbfs-archive-lookup.js","gbfs-member-lookup.js","gbfs-effect-catalog.js","maxmod-mas-pattern.js","maxmod-mas-rows.js","maxmod-mas-directory.js","maxmod-mas-instrument.js","maxmod-mas-sample.js","maxmod-pitch.js","maxmod-effect-memory.js","maxmod-msl-pcm.js","maxmod-event-lowering.js","decimal-pair-copy.js","packed-tile-pair-copy.js","bgr555-partial-palette.js","vram-tile-uploads.js","thumb-crt-callbacks.js","mode3-bitmap-copies.js","thumb-gnu-startup-copy.js","copied-interworking-proof.js","record-cursor-lowering.js",
        "mono-glyph-lowering.js","local-arm-dispatch.js","local-thumb-dispatch.js","bios-visual-lowering.js",
        "irq-bootstrap-lowering.js","thumb-rom-arm-irq-vector.js","cpuset-bank-audit.js","thumb-callback-catalog.js","thumb-phase-chain.js","thumb-phase-delay-table.js","actor-wait-countdown.js","thumb-task-flow.js","thumb-provenance.js","thumb-enum-tables.js","thumb-scene-methods.js","bounded-scalar-fields.js","compact-action-lists.js","guarded-memory.js","ram-mixer-tables.js","ram-mixer-pcm.js","world-layout.js","cart-interval-fence.js","counted-pair-template.js","script-records.js","script-special-vars.js","script-special-call.js","script-lookahead.js","script-staged-effects.js","script-message-tail.js","script-object-movement-proof.js","script-movement-read.js","script-movement-mask.js","script-movement-next.js","script-movement-effect.js","script-movement-spawn.js","script-spawn-fork.js","script-post-fork-wait.js","script-compact-message.js","script-compact-close.js","script-post-close-fork.js","script-animated-door.js","script-post-door-state.js","script-map-transition.js","script-transition-tail.js","script-map-entry-orientation.js","script-lifecycle-state.js","script-lifecycle-walk.js","script-lifecycle-placement.js","script-lifecycle-clear.js","script-lifecycle-music.js","script-dialogue-rival-walk.js","script-dialogue-release.js","script-object-choice-proof.js","script-starter-confirm-walk.js","script-choice-yesno.js","script-choice-results.js","script-starter-hide-portrait.js","script-starter-remove.js","script-starter-post-owner.js","script-starter-acquisition.js","script-starter-give.js","quest-log-scratch-name.js","quest-log-scene-table.js","quest-log-event-width.js","quest-log-action-callback.js","quest-log-windows.js","quest-log-text-style.js","continue-object-script-lanes.js","quest-log-object-callback.js","quest-log-scratch-metadata.js","quest-log-scratch-level-moves.js","quest-log-scratch-stats.js","script-starter-reward.js","script-starter-rival-approach.js","script-starter-rival-dialogue.js","script-rival-removal-proof.js","script-starter-rival-release.js","script-rival-field-trigger.js","script-rival-battle-initial-motion.js","script-rival-battle-compact-owner.js","script-rival-battle-oak-face.js","script-rival-battle-dispatch.js","script-rival-battle-final-approach.js","script-trainer-parser.js","script-trainer-child-motion.js","script-trainer-child-music.js","script-trainer-child-quest-state.js","script-trainer-encounter.js","trainer-transition-row.js","trainer-transition-lut.js","trainer-transition-phases.js","trainer-transition-effect.js","trainer-window-effect.js","battle-sprite-template-copy.js","battle-scanline-descriptor.js","battle-window-layout.js","battle-bg-textbox-proof.js","trainer-transition-primary-type.js","trainer-transition-primary-ramp.js","trainer-transition-strength.js","trainer-battle-music.js","script-starter-buffer-copy.js","starter-fanfare-table.js","starter-species-growth.js","starter-experience-proof.js","starter-origin-version.js","starter-level-read-proof.js","starter-species-tail.js","starter-national-dex.js","script-starter-stats.js","script-starter-moves.js","script-starter-choice-branch.js","portrait-assets.js","portrait-oam.js","portrait-weather-copy.js","portrait-cleanup.js","script-paired-walk-proof.js","script-map-movement-proof.js","direct-sound-tables.js","audio-player-descriptors.js","audio-sequence-template.js","dma-arm-bank.js","thumb-copy-loop-bank.js","stack-flash-reader.js","flash-catalog.js","palette-buffer-copy.js","oam-template.js","sprite-reset-template.js","save-section-layout.js","stack-flash-loops.js","bg-layer-layout.js","heap-lz77-assets.js","window-layout.js","window-border-tiles.js","song-catalog.js","compressed-sprite-sheets.js","sprite-palette-catalog.js","sprite-layout.js","obj-pivot-layout.js","sprite-animations.js","q8-sine-lowering.js","mp2k-track.js","mp2k-driver-lowering.js","mp2k-voices.js","frame-skin-catalog.js","queued-tile-animation.js","menu-option-rows.js","menu-text-lowering.js","native-placeholder-budget.js","native-placeholder-transport.js",
        "snek-pcm.txt","snek-video.txt"
    };
    private static final String NATIVE="Native(CompactActionLists|Mode3Bitmaps|MaxmodEvents|MaxmodDirectory|MaxmodInstrument|MaxmodSample|MaxmodPitch|MaxmodPcm|ArmNulText|Pcm|Video|CrtData|GnuCrtWords|RecordCursor|MonoGlyph|LocalArmDispatch|LocalThumbDispatch|BiosVisual|IrqBoot|CpuSetBank|ThumbCallbacks|DirectSoundTables|AudioPlayerDescriptors|AudioSequenceTemplate|DmaArmBank|ThumbCopyLoopBank|FlashCatalog|PaletteBufferCopy|OamTemplate|SpriteResetTemplate|SaveSectionLayout|StackFlashLoops|BgLayerLayout|HeapLz77Assets|PortraitAssets|PortraitOam|PortraitWeatherCopy|PortraitCleanup|WindowLayout|SongCatalog|CompressedSpriteSheets|SpritePaletteCatalog|SpriteLayout|SpriteAnimations|Mp2kTrack|FrameSkin|MenuText|SliceTiles|RamMixerPcm|ScriptRecords|ScriptSpecialVars|ScriptChoiceResults|ScriptChoiceRemove|ScriptStarterAcquisition|StarterSpeciesGrowth|StarterInitialMoves|QuestLogScratchName|QuestLogSceneTable|QuestLogWindows|QuestLogTextStyle|QuestLogActionCallback|ContinueObjectScriptLanes|QuestLogEventWidth|TrainerParser|TrainerChildMotion|TrainerChildMusic|TrainerChildQuest|TrainerTransitionRow|BattleTextbox|QuestLogScratchMetadata|QuestLogScratchLevelMoves|QuestLogScratchStats|StarterBufferCopy|StarterFanfareTable|StarterExperience|StarterOriginVersion|StarterLevelReader|StarterSpeciesTail|StarterNationalDex|StarterStats|ScriptSpecialCall|ScriptMovementRead|ScriptMovementEffect|ThumbEnumTables|VramTiles|WindowBorderTiles|WorldLayout)\\.java";
    private static final String[] BUNDLE_RUNTIME={
        "node-shim.js","android.jar","ChildManifest.xml","Game.java","FragmentedThumbCode.java","GamePlayback.java","CheckpointDmaGate.java","TouchKeys.java","MainActivity.java","TimedDma.java","CpuCheckpoint.java","AffineLineLatch.java",
        "LinkConnection.java","TcpLink.java","BluetoothLink.java","MultiplayerSerial.java","WiredLinkSockets.java","UsbIpLink.java","UsbIpDiagnostic.java","UsbLinkMenu.java","LinkMailbox.java","MultiplayerSession.java","LinkAttempt.java","LanDiscovery.java","LanDiscoveryPolicy.java"
    };
    private CompilerFiles(){}
    // This is the actual Factory path. Never select data by game code,
    // cartridge checksum, bundled diagnostic file or filename.
    static void configureProfile(Path input,byte[] explicit)throws IOException{
        Files.write(input.resolve("profile.json"),explicit==null?AUTOMATIC_PROFILE:explicit);
    }
    static void extract(InputStream assets,Path folder)throws IOException{
        try(ZipInputStream in=new ZipInputStream(new BufferedInputStream(assets))){
            ZipEntry e;int files=0;long total=0;
            while((e=in.getNextEntry())!=null){
                String name=e.getName();
                if(e.isDirectory()||(!Arrays.asList(INPUTS).contains(name)&&!Arrays.asList(BUNDLE_RUNTIME).contains(name))||
                    ++files>INPUTS.length+BUNDLE_RUNTIME.length)
                    throw new IOException("Archivo no permitido en los recursos del compilador");
                try(OutputStream out=Files.newOutputStream(folder.resolve(name),StandardOpenOption.CREATE_NEW)){
                    byte[] buf=new byte[16384];int n;
                    while((n=in.read(buf))!=-1){
                        total+=n;
                        if(total>80L*1024*1024)throw new IOException("Recursos demasiado grandes");
                        out.write(buf,0,n);
                    }
                }
            }
        }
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
