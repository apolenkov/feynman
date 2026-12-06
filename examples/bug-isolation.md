# Bug Isolation: Intermittent 500s in Checkout

## Question

> Checkout API starts returning 500s at random intervals under normal load. How do we
> isolate root cause without a full-service shutdown?

## Without feynman

Start by checking logs, then look at DB and cache metrics, then inspect release notes,
and finally reproduce with synthetic traffic around the failure window. If needed, roll
back gradually while validating with a canary cohort.

## With feynman

Isolation flow:

```
[Check logs]
      |
      v
[Look at DB and cache metrics]
      |
      v
[Inspect release notes]
      |
      v
[Reproduce with synthetic traffic around the failure window]
      |
      +-- if needed --> [Roll back gradually] --> [Validate with canary cohort]
```

## Why this works

The flow fixes the order of the checks: logs first, then DB and cache metrics, then
release notes, then reproduction with synthetic traffic around the failure window.
Rollback is shown as a conditional last step, done gradually and validated on a canary
cohort, which avoids a full-service shutdown.
