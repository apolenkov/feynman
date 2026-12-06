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
[Read mode: A and B both enabled]
      |
      v
[Compare charge outcomes for a sample of users]
      |
      v
[Pilot on low-risk plans]
      |
      v
[Staged migration to full traffic on B]
  gate per stage: manual approval
  fallback per stage: rollback checkpoint
      |
      v
[Full traffic on B]
```

## Why this works

The ladder puts the steps in one order, and the stage that moves real traffic
carries its acceptance gate (manual approval) and its fallback (a rollback
checkpoint) as attributes. The reader sees where the gates and the fallback from
the question sit in the sequence.
