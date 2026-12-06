# Incident Response: API Latency Spike and 502s

## Question

> My API started returning intermittent 502s and latency jumped from 120ms to
> 4s. I have Redis, API pods, and DB replicas. How should we triage and restore
> service in the next 20 minutes?
>
> Facts from us: we have a queue fallback available, and the write path is
> security-sensitive, so stopping writes is allowed if needed.

## Without feynman

The API latency went from 120ms to 4s, so with 20 minutes to restore service, first
verify whether the issue is traffic-related or a deployment regression, then inspect
pods, then check cache hit rates, and then inspect database query times. If the pods are
overloaded, scale horizontally and enable degraded mode, and turn on the queue fallback
for non-critical work. If Redis errors increase, fail over to DB reads with a strict
timeout. If replicas are behind on replication lag, move read traffic back to primary
only. Because the write path is security-sensitive, stop writes if needed, and notify
users of elevated error rates.

## With feynman

Triage and restore sequence:

```
[Alert: 502 + latency spike] --> [1) Confirm incident scope]
                                  |
                                  +--> [Critical path only]
                                  |        |
                                  |        +--> [Disable non-core features]
                                  |        |
                                  |        +--> [Enable queue fallback]
                                  |
                                  +--> [2) Isolate root layer]
                                           |
                                   [Cache regression?]
                                      |
                                yes -->|                   |--> no
                                       v                   v
                               [Scale API / limit RPS]   [Deployment rollback?]
                                      |                   |
                                      pass                    fail
                                      |                      |
                                      v                      v
                             [Service partially stable]
                                      |                   |
                                      v                   v
                               [Resolve]       [Rollback last deploy]
                                                       |
                                                       v
                                         [Restore response rate]
```

Live status summary:

```
step-1        ......... in-progress
step-2        ......... pending
step-3        ......... pending
external-comm ......... on-call-channel
```

Priority gates:

```
▲ high
  API error budget burn
  Security-sensitive write path (stop writes if needed)
▼ low
  Nice-to-have dashboards
  Cosmetic alert updates
```

## Why this works

This example combines sequential flow (triage stages), branch isolation, status
frames, and priority scale. It turns ad-hoc firefighting into an explicit,
readable execution plan before any action is taken.
