#!/usr/bin/env python3
"""Apply only to the disposable Direct source copied by check.sh."""
from pathlib import Path
import sys

source=Path(sys.argv[1])
text=source.read_text()
edits=(
    ('#include "direct_motion.h"', '#include "direct_motion.h"\n#include "ereader-lab-owner.h"'),
    ('    struct mCore *core;','    struct mCore *core;\n    pthread_t ereader_owner;'),
    ('    d->core=c;','    d->core=c;\n    d->ereader_owner=pthread_self();'),
    ('void direct_close(struct Direct *d) {','#include "queue-only.inc"\n\nvoid direct_close(struct Direct *d) {'),
    ('int direct_save(struct Direct *d,int slot) {', '''int direct_save(struct Direct *d,int slot) {
#ifndef EREADER_UNFENCED_STATE_BASELINE
    if (reader_snapshot_unavailable(d)) return EREADER_LAB_STATE_UNCAPTURED;
#endif'''),
    ('int direct_load(struct Direct *d,int slot) {', '''int direct_load(struct Direct *d,int slot) {
#ifndef EREADER_UNFENCED_STATE_BASELINE
    if (reader_snapshot_unavailable(d)) return EREADER_LAB_STATE_UNCAPTURED;
#endif'''),
    ('    if (!d || d->link_lock) return DIRECT_LINK_BEGIN_FAILED;', '''    if (!d || d->link_lock || !pthread_equal(d->ereader_owner,pthread_self()) ||
        reader_blocks_link(d)) return DIRECT_LINK_BEGIN_FAILED;'''),
)
for old,new in edits:
    if text.count(old)!=1:
        raise SystemExit("Direct lab source marker missing or duplicated: "+old)
    text=text.replace(old,new,1)
source.write_text(text)
