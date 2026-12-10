#!/usr/bin/env python3
"""Classify bounded gameplay evidence, not arbitrary frame counts."""
from pathlib import Path
import json

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]

# Exact predicates, independently checked on one matched artifact and route.
START = frozenset({"published_play_frame", "normal_play_entry"})
INTERACTION = frozenset({"semantic_input_effect", "matched_negative_control"})
LOOP = frozenset({"terminal_or_level_objective", "post_terminal_reentry", "verified_play_after_reentry"})
FULL = frozenset({
    "all_declared_required_modes_and_routes", "end_to_end_progression_or_endless_rules",
    "all_declared_mechanics_and_rare_state_controls", "declared_save_continue_contract",
    "declared_reference_oracles_and_scope",
})
KNOWN = START | INTERACTION | LOOP | FULL


def grade(checks, *, compiled=False, blocked_before_f1=False):
    checks = frozenset(checks)
    if checks - KNOWN:
        raise ValueError("unknown claims are not gameplay evidence")
    if blocked_before_f1:
        if checks:
            raise ValueError("pre-first-frame blocker cannot also establish gameplay")
        return "compiled-pre-first-frame" if compiled else "blocked-before-first-frame"
    if not START <= checks:
        return "compiled-only" if compiled else "unverified"
    if not INTERACTION <= checks:
        return "play-entry-only"
    if not LOOP <= checks:
        return "interaction-no-cycle"
    return "complete-declared-scope" if FULL <= checks else "cycle-verified-not-complete"


def public_cases():
    path = ROOT / "experiments/public-holdout-matrix/matrix.json"
    matrix = json.loads(path.read_text())
    assert matrix["schema"] == 1
    pinned = {c["id"]: c for c in matrix["cases"]}
    # These sets describe report scope, not an automated re-run or a
    # promotion of every exact-scope recipe to a complete game.
    exact = (
        ("Apotris", "apotris-420-tested-routes", "7eda29831676604c9755d1b534da5b9035d8553c",
         START | INTERACTION | LOOP,
         {"game_over_done_play_again", "restarted_piece_moves", "hold_swap_keeps_next_queue"}),
        ("Snek", "snek-11-restart-and-record", "9b41723d3e0f330ffed18ffaee34a4b8390ec976",
         START | INTERACTION | LOOP,
         {"f498_restart", "neutral_title_at_f560", "new_process_f240_record_eight_vs_four"}),
        ("ZenF", "zenf-continue-cursor-f140", "8597696bc3dca24e55ced5d8a9232b737f1b1afa", START | INTERACTION,
         {"f70_continue_vs_no_sram", "f140_saved_tower_cursor_vs_no_buttons"}),
    )
    for name, key, revision, checks, required in exact:
        row = pinned[key]
        if (row["state"] != "verified-exact-scope"
                or row["descriptor"]["revision"] != revision
                or not required <= set(row["requiredChecks"])):
            raise ValueError(f"{name}: pinned evidence changed; revisit classification")
        yield name, revision[:7], grade(checks, compiled=True)
    # This older frozen C bundle is independently identified by class
    # digests in its replay, not by a descriptor for current HEAD.
    c2048 = ROOT / "experiments/c2048-noop-spawn/check.sh"
    if not c2048.is_file():
        raise ValueError("2048 C: frozen replay recipe is missing")
    yield "2048 C 1.01", "frozen replay eee08b2", grade(START | INTERACTION, compiled=True)
    # Bounded probes reported compilation followed by refusal before F1.
    # Leave revision unbound here: these are negative report boundaries,
    # not assertions about every build, HEAD, or all profiles of these ROMs.
    for name in ("Celeste Classic", "Double Maze", "2048 Zig"):
        yield name, "bounded observation", grade((), compiled=True, blocked_before_f1=True)


def self_test():
    assert grade((), compiled=True) == "compiled-only"
    assert grade((), compiled=True, blocked_before_f1=True) == "compiled-pre-first-frame"
    assert grade(START | INTERACTION, compiled=True) == "interaction-no-cycle"
    cycle = START | INTERACTION | LOOP
    assert grade(cycle) == "cycle-verified-not-complete"
    assert grade(cycle - {"verified_play_after_reentry"}) == "interaction-no-cycle"
    assert grade(cycle - {"matched_negative_control"}) == "play-entry-only"
    assert grade(START | INTERACTION | {"terminal_or_level_objective"}) == "interaction-no-cycle"
    assert grade(cycle | FULL) == "complete-declared-scope"  # synthetic truth-table input
    for omitted in FULL:
        assert grade(cycle | (FULL - {omitted})) == "cycle-verified-not-complete"
    for partial, options in [({"ran_f550"}, {}), (cycle, {"blocked_before_f1": True})]:
        try:
            grade(partial, **options)
        except ValueError:
            continue
        raise AssertionError("contradictory/partial evidence accepted")


if __name__ == "__main__":
    self_test()
    for name, revision, status in public_cases():
        print(f"{name}: {status} ({revision})")
    print("PASS: compiled, interaction, repeatable cycle and full declared coverage never collapse")
