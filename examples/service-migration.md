# Service Migration: Move Billing to a New Provider

## Question

> We need to migrate billing from Provider A to Provider B. What is the safest rollout
> sequence with fallback and acceptance gates?

## Without feynman

Start in read mode to keep both providers enabled, compare charge outcomes for a
sample of users, run a pilot for low-risk plans, then run a staged migration to
full traffic with manual approval and rollback checkpoints.

## With feynman

Migration ladder:

```
[Dual-run: A and B enabled, B in read mode]
      |
      v
[Compare charge outcomes on a user sample]
      |
      +-- outcomes differ beyond agreed threshold --> [Hold: do not advance]
      |
      v
[Pilot on low-risk plans]
      |
      +-- gate not met --> [Roll back to last checkpoint]
      |
      v
[Staged migration toward full traffic]
      |
      +-- each stage requires --> [Manual approval]
      |
      +-- each stage requires --> [Rollback checkpoint]
      |
      +-- gate not met --> [Roll back to last checkpoint]
      |
      v
[Full traffic on B]
```

## Why this works

The key value in a migration is to show not just the steps but the conditions for moving
between stages. The flow makes this explicit: each stage is followed by its gate, the next
stage is reachable only when that gate is met, and every failed gate leads to a rollback
checkpoint.
