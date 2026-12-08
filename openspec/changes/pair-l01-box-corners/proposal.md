## Why

One bottom border currently satisfies multiple top borders at the same column. An incomplete box above a complete box can pass the closure rule.

## What Changes

Match corners once per side and display column, pairing each closer with the nearest unmatched opener. Keep diagnostic ordering and source offsets.

## Impact

L01 reports unmatched box corners in a single pass through a Visual. Tree branches without box openers retain their existing interpretation.
