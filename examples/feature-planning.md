# Feature Planning: Build Internal Search or Use Managed API

## Question

> We need fast text search by title/body tags. Should we build it ourselves or use
> a managed search service? Compare the options by cost, speed, and maintenance.
>
> Facts from us: our estimates are 8-12 weeks, 60-120ms query latency with cache and 2
> engineers on call for building in-house, against 1-2 weeks and 40-80ms for a managed service.
> We would run a 2-week POC and then plan the v1 migration in one sprint. Before signing we
> review the vendor contract (SLA, data residency) and drill a provider outage fallback. If
> we adopt the managed API, the rollback trigger is P95 above 2x baseline with rising cost;
> the response is to cut volume by 50% and enable the fallback within 45 minutes, owned by
> on-call and the search guild.

## Without feynman

Building search internally gives us full control over ranking but requires schema
indexing work, query tuning, and ongoing reliability engineering. A managed API
is faster to deliver and has better relevance out of the box, but it increases
vendor dependency and recurring cost. We can reduce risk by evaluating latency,
cost, and maintenance for a 6-month period and then revisiting.

## With feynman

Decision matrix:

```
Option            | build-internal                  | managed-search-service
------------------|--------------------------------|--------------------------
speed-to-market   | 8-12 weeks                    | 1-2 weeks
query latency     | 60-120ms (with cache)          | 40-80ms
maintenance       | high (2 engineers, on-call)     | low
vendor lock-in    | none                           | medium-high
relevance quality | custom control, tuning effort   | high, pre-tuned
```

Decision flow:

```
[Need search by title/body now?] --> [Yes]
                                   |
                                   v
                     [Need search now?] --> [Evaluate managed by default]
                                                  |
                                                  v
                                       [POC in 2 weeks]
                                                 |
                           +-------------------- +--------------------+
                           |                                         |
                           v                                         v
                   [Latency/cost ok]                              [No]
                         |                                         |
                         +--> [Adopt]                              +--> [Re-open internal build path]
                               |
                               +--> [Plan v1 migration in 1 sprint]
```

Governance priority:

```
▲ high
  Vendor contract review (SLA, data residency)
  Incident drill: provider outage fallback plan
▼ low
  UI polish in search result cards
  Advanced synonym tuning
```

Phased rollout map:

```
[Decision]
  |
  v
[POC + telemetry]
  |
  +-- latency/cost tests fail? --+--> [Re-scope]
  |
  +-- latency/cost tests pass? --> [Fallback path] --> [Adoption path]
                                  |
                                  +--> [Cost optimization] --> [Quarterly review]
```

Rollback frame:

```
Managed API chosen:
- fail trigger: P95 > 2x baseline + cost ↑
- response: cut volume 50%, enable fallback
- rollback time: 45 min
- owner: on-call + search guild
```

Context split before execution:

```
[Business goal]
  ├── [Performance]
  │     ├── latency
  │     └── availability
  ├── [Economics]
  │     ├── direct cost
  │     └── hidden support cost
  └── [Risk]
        ├── lock-in
        ├── security
        └── reversibility
```

## Why this works

The plain comparison becomes explicit with columns, and the execution path becomes
operational through a flow diagram. This helps teams decide with one view of
trade-offs and controls.
