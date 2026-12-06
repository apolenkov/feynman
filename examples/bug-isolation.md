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
      | if needed
      v
[Roll back gradually] --may run in parallel-- [Validate with canary cohort]
```

## Why this works

The flow fixes the order of the checks: logs, then DB and cache metrics, then
release notes, then reproduction around the failure window. Rollback is the
conditional last step; it is gradual and runs alongside canary validation, so
the service never shuts down completely.
