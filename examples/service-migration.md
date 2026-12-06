# Service Migration: Move Billing to a New Provider

## Question

> We need to migrate billing from Provider A to Provider B. What is the safest rollout
> sequence with fallback and acceptance gates?
>
> Facts from us: we can run both providers side by side (dual-run) and replay 30 days of
> past traffic against Provider B. Pilot sizes we can use are 5% and 30% of users, and
> an auto-scaling smoke check is available. Acceptance thresholds: divergence rate at
> most 1%, failed callbacks under 0.2%, p95 latency at most baseline + 20ms, and no
> growth of the reconciliation queue. Back-off signals are an error rate above an agreed
> threshold, critical incidents and a payment failure spike. Fallback to A must complete
> in under 10 minutes and is owned by on-call plus the fintech lead.

## Without feynman

Run both providers in dual-run mode and replay the 30 days of traffic, requiring
divergence of at most 1%. Then pilot at 5%, run the auto-scaling smoke check, widen to
30% and then 100%, advancing only while failed callbacks stay under 0.2%, p95 is within
baseline + 20ms and the reconciliation queue is not growing. An error rate above the
threshold stops the 30% wave; critical incidents or a payment failure spike mean
fallback to A within 10 minutes (on-call plus the fintech lead).

## With feynman

Migration ladder:

```
[Dual-run mode]
      |
      v
[Replay 30 days of traffic]
      |
      v
[Compare divergence <= 1%]
      |
      v
[Pilot 5% users]
      |
      v
[Auto-scaling smoke] --> [Pilot 30% users] --> [100% rollout]
      |
      +--> [Error rate > threshold] --> [Disable 30% wave]
      |
      +--> [Critical incidents] --> [Fallback to A]
```

Vendor comparison:

```
Option A (keep)   | Option B (move)      | Hybrid (dual)
------------------|----------------------|---------------------
steady risk       | new integration risk | controlled transition
low complexity    | higher validation    | higher ops cost
higher cost risk  | lower long-term cost | medium monitoring
fast execution    | phased execution     | slower initial step
```

Go/no-go gates:

- divergence_rate <= 1%
- failed callbacks < 0.2%
- latency_p95 <= baseline + 20ms
- reconciliation queue no growth

Fallback playbook:

- trigger: payment failure spike
- action: switch traffic to A
- deadline: < 10 minutes
- owner: on-call + fintech lead

Execution priority:

```
▲ high
  reconciliation accuracy
  callback reliability
▼ low
  brand messaging tweaks
  custom dashboard layout
```

## Why this works

The key value in a migration is to show not just the steps but the conditions for moving
between stages. The flow makes this explicit: the next stage is reachable only when the
metrics pass and the fallback is ready.
