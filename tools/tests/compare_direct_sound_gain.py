#!/usr/bin/env python3
"""Measure Direct Sound semantically; do not compare PCM bytes between engines."""
import argparse
import json
from pathlib import Path
import numpy as np
from compare_psg_mgba import native

def metric(samples, rate):
    x=np.asarray(samples,dtype=float)[round(.045*rate):round(.25*rate)]
    assert len(x)==round(.25*rate)-round(.045*rate)
    y=x-x.mean()
    window=np.hanning(len(y)); bins=np.fft.rfftfreq(65536,1/rate)
    spec=np.abs(np.fft.rfft(y*window,n=65536))*2/window.sum()
    def peak(target):
        k=np.flatnonzero(abs(bins-target)<8); j=k[np.argmax(spec[k])]
        return [round(float(bins[j]),3),round(float(spec[j]),4)]
    rms=[float(block.std()) for block in np.array_split(y,5)]
    return dict(rate=rate,n=len(x),rmsMin=round(min(rms),3),rmsMax=round(max(rms),3),
                pp=round(float(np.ptp(x)),2), f512=peak(512),f440=peak(440))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--strict', action='store_true', help='fail on known gain or stereo gaps')
    parser.add_argument('--strict-gain', action='store_true', help='fail on gain alone, not stereo')
    parser.add_argument('folder', type=Path)
    parser.add_argument('core', type=Path, nargs='?')
    args = parser.parse_args()
    cases = json.loads((args.folder / 'cases.json').read_text())
    tones = {}
    for name, case in cases.items():
        rate = case[3]
        pcm = np.fromfile(args.folder / f'{name}.pcm', dtype='<i2')
        tones[name] = {'jvmMono': metric(pcm, rate)}
        if args.core:
            audio, ref_rate = native(args.core, args.folder / f'{name}.gba', stereo=True)
            reference = np.asarray(audio)
            tones[name].update(mgbaL=metric(reference[:, 0], ref_rate),
                               mgbaR=metric(reference[:, 1], ref_rate))

    def assess(channel, observed_route):
        def ratio(a, b='fullSide2', tone='f512'):
            return tones[a][channel][tone][1] / tones[b][channel][tone][1]
        # Check mono against *itself at the same route*, not against external normalization.
        # A reference channel does not test a route on which it is intentionally silent.
        matching = [('halfLeft', 'fullLeft'), ('halfRight', 'fullRight')]
        if observed_route:
            matching = [matching[0 if observed_route == 'leftOnly' else 1]]
        branch = {a: ratio(a, b) for a, b in matching}
        levels = {**branch,
            'halfGain': ratio('halfSide2'),
            'halfGainMixed': ratio('mixedHalf', 'mixedFull'),
            'bHalfGain': ratio('bHalf', 'bFull'),
            'bHalfGainMixed': ratio('bMixedHalf', 'bMixedFull'),
            'bPsgWithDifferentGain': ratio('bMixedHalf', 'bMixedFull', 'f440'),
            'psgWithDifferentGain': ratio('mixedHalf', 'mixedFull', 'f440'),
            'halfInput': ratio('lowSample'),
            'halfDmaRate': ratio('slowDma'),
            'mutedAWithPsg': ratio('mutedAWithPsg', 'mixedFull'),
            'psgWithMutedA': ratio('mutedAWithPsg', 'mixedFull', 'f440'),
            'leftOnly': ratio('fullLeft'),
            'rightOnly': ratio('fullRight'),
        }
        def near(key, expected, tolerance):
            return abs(levels[key] - expected) <= tolerance
        controls = (near('halfInput', .5, .03) and near('halfDmaRate', 1, .04)
                    and near('mutedAWithPsg', 0, .01) and near('psgWithMutedA', 1, .04)
                    and near('psgWithDifferentGain', 1, .04) and near('bPsgWithDifferentGain', 1, .04)
                    and all(abs(tones[c][channel]['f512'][0] - 512) <= 2
                            for c in ('fullSide2', 'lowSample', 'slowDma', 'bFull', 'bHalf')))
        gain = all(near(key, .5, .03) for key in
                   ('halfGain', 'halfGainMixed', 'bHalfGain', 'bHalfGainMixed', *branch))
        routing = observed_route is not None and all(
            near(side, float(side == observed_route), .03) for side in ('leftOnly', 'rightOnly'))
        return dict(ratios=levels, controlsPass=controls, halfGainPass=gain,
                    stereoRoutingPass=routing if observed_route else None)

    jvm = assess('jvmMono', None)
    reference = ({ch: assess(ch, side) for ch, side in
                 [('mgbaL', 'leftOnly'), ('mgbaR', 'rightOnly')]} if args.core else None)
    engine_scale = (tones['fullSide2']['mgbaL']['f512'][1] /
                    tones['fullSide2']['jvmMono']['f512'][1] if reference else None)
    print(json.dumps(dict(jvm=jvm, reference=reference, referenceOverJvmFullGain=engine_scale,
                          tones=tones), indent=2))
    if not jvm['controlsPass'] or (reference and not all(
            x['controlsPass'] and x['halfGainPass'] and x['stereoRoutingPass']
            for x in reference.values())):
        return 1
    if (args.strict_gain or args.strict) and not jvm['halfGainPass']:
        return 1
    if args.strict and jvm['stereoRoutingPass'] is not True:
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
