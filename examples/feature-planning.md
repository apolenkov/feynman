# Feature Planning: Build Internal Search or Use Managed API

## Question

> We need fast text search by title/body tags. Should we build it ourselves or use
> a managed search service? Compare the options by cost, speed, and maintenance.
>
> Facts from us: building in-house is estimated at 8-12 weeks with 2 engineers on call
> and 60-120ms query latency with cache; a managed service at 1-2 weeks and 40-80ms. We
> can spend 2 weeks on a POC and one sprint on a v1 migration. A vendor contract review
> (SLA, data residency) and a provider outage fallback drill are required before
> signing. If we adopt the managed API, the rollback trigger is P95 above 2x baseline
> with rising cost; we can cut volume by 50% and enable the fallback within 45 minutes,
> owned by on-call and the search guild.

## Without feynman

Building search in-house gives us full control over ranking, but takes 8-12 weeks, needs
schema indexing work and query tuning, and ties up 2 engineers on call; latency would be
60-120ms with cache. A managed API takes 1-2 weeks, gives 40-80ms and better relevance
out of the box, but increases vendor dependency and recurring cost. I would run the
2-week POC on the managed option and plan the v1 migration for one sprint if it holds
up, after reviewing the vendor contract (SLA, data residency) and drilling the provider
outage fallback. If we adopt it, roll back when P95 goes above 2x baseline while cost
rises: cut volume by 50% and enable the fallback within 45 minutes, owned by on-call and
the search guild.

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
