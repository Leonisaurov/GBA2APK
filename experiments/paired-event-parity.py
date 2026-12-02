"""Check explicit input events against independent active/control replays.

Each event owns its pair of runs. Frames can be full renderings or a documented
projection into an independently specified region. One offset is fixed by a
pre-input anchor; this comparator never searches for a passing offset.
For a multi-event claim, the caller binds each replay key to the actual reset
and input schedule. Labels and capture bytes cannot prove independent runs.
"""
from dataclasses import dataclass, replace
from typing import Mapping


@dataclass(frozen=True)
class Event:
    name: str
    before: range
    after: range
    guest_active: Mapping[int, bytes]
    guest_control: Mapping[int, bytes]
    reference_active: Mapping[int, bytes]
    reference_control: Mapping[int, bytes]
    replay_key: str | None = None


def require_parity(events, reference_offset):
    events = tuple(events)
    names, keys = set(), set()
    results = {}
    for event in events:
        if (not event.name or event.name in names or event.before.step != 1
                or event.after.step != 1 or not event.before or not event.after
                or event.before.stop != event.after.start):
            raise ValueError("events need unique names and contiguous pre/post windows")
        names.add(event.name)
        if len(events) > 1:
            if not event.replay_key or event.replay_key in keys:
                raise ValueError("multiple events need distinct replay keys")
            keys.add(event.replay_key)
        width = None
        changed = []
        for frame in range(event.before.start, event.after.stop):
            oracle = frame + reference_offset
            try:
                guest_a, guest_c = event.guest_active[frame], event.guest_control[frame]
                ref_a, ref_c = event.reference_active[oracle], event.reference_control[oracle]
            except KeyError as missing:
                raise ValueError(f"{event.name}: missing frame {missing.args[0]}") from missing
            projections = (guest_a, guest_c, ref_a, ref_c)
            if width is None and isinstance(guest_a, bytes):
                width = len(guest_a)
            if not width or any(not isinstance(value, bytes) or len(value) != width
                                for value in projections):
                raise ValueError(f"{event.name}: empty or inconsistent projection at frame {frame}")
            if frame in event.before and (guest_a != guest_c or ref_a != ref_c):
                raise ValueError(f"{event.name}: lanes already differ at frame {frame}")
            if guest_a != ref_a or guest_c != ref_c:
                raise ValueError(f"{event.name}: mismatch at frame {frame}")
            if frame in event.after and ref_a != ref_c:
                changed.append(frame)
        if not changed:
            raise ValueError(f"{event.name}: no reference input response")
        results[event.name] = tuple(changed)
    if not names:
        raise ValueError("no event supplied")
    return results


def self_test():
    control = {n: b"A" for n in range(1, 5)}
    first = dict(control)
    first.update({2: b"B", 3: b"B"})
    second = dict(control)
    second[4] = b"C"
    reference = lambda frames: {n + 8: v for n, v in frames.items()}

    def event(name, expected, actual, before, after, key=None):
        return Event(name, before, after, actual, control,
                     reference(expected), reference(control), key or name)

    a, b = range(1, 2), range(2, 5)
    move = event("move", first, first, a, b)
    turn = event("turn", second, second, a, b)
    assert require_parity([move, turn], 8) == {"move": (2, 3), "turn": (4,)}
    early = dict(first)
    early[1] = b"C"
    missing = dict(first)
    del missing[4]
    empty = replace(move, guest_active=dict(first) | {1: b""})
    wider = replace(move, guest_active=dict(first) | {2: b"BB"})
    tests = [
        ([event("early", first, early, a, b)], 8),
        ([move, move], 8),
        ([move, replace(move, name="renamed")], 8),
        ([move, replace(turn, replay_key=None)], 8),
        ([move, event("ignored", second, control, a, b)], 8),
        ([event("missing", first, missing, a, b)], 8),
        ([event("unresponsive", control, control, a, b)], 8),
        ([empty], 8), ([wider], 8), ([move], 9),
    ]
    for case, offset in tests:
        try:
            require_parity(case, offset)
        except ValueError:
            continue
        raise AssertionError("invalid paired-event case accepted")
    print("PASS paired input events: fixed projection width, distinct replays, ten negatives")


if __name__ == "__main__":
    self_test()
