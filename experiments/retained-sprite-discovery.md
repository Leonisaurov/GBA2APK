# Experimental retained sprite discovery certificate

Run `node experiments/retained-sprite-discovery.test.js`. The test constructs two synthetic inputs with different ROM, task arena, sprite arena, and Thumb alignment placements. No cartridge is needed or distributed.

The offline certificate consumes decoded semantic facts about a writer, sprite scheduler, actor task reader, and phase-0 callback. It validates edge relations and the shared ABI asserted by these facts, and returns source/destination edges in the `retained-sprite-candidate/v1` format. Extracting those semantic facts from actual instruction streams is a separate frontend job, not part of this public experiment. It supplies no global roots and does not certify external call graphs or incoming computed edges.

The witness model runs after the original guest store. It checks canonical sprite row, active task, restored owner from task data, and the saved caller. The dispatcher validates the current callback, active flag, Thumb mode, and exact caller/target. A real implementation needs host-owned identity generations for callback/owner lanes, allocation and reset, including writes from DMA. The model rejects copied witnesses and stale sprite/task/owner/reset generations, but does not implement those counters or a production dispatcher. The witness may persist across repeated scheduler calls while its fields remain valid; each call would still need a separate one-shot execution permit and a complete guarded return proof.

The phase-zero gate inspects the branch's sampled register and flags, not a second read of mutable memory after an IRQ. Other phases are not admitted by this experiment.

## Thumb adapter for original firmware fixtures

Run `bash experiments/check-thumb-sprite-discovery.sh` with GNU ARM tools on
PATH, or set `ARM_TOOLCHAIN_PREFIX`. The script assembles and links two original
Thumb layouts in a temporary directory. The four role labels supply anchors
only; the adapter derives ABI facts, literal pools, store and branch locations,
caller/veneer returns, and phase edges from the instructions. Both layouts
exercise relocated instructions and different task/sprite geometry. Negative
images modify individual instructions or role anchors and must return no
certificate. This adapter recognizes only the demonstrated synthetic code
shapes; arbitrary ABI discovery, certification of an entire callback body,
and admission to runtime dispatch remain separate tasks. No ARM/Thumb bytes or
cartridge image are shipped by the experiment.
