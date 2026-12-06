# Release Readiness: Monthly Deployment to Production

## Question

> We have a monthly release with API, web, and mobile changes. What gates and
> rollback triggers do we need before and after deploy?
>
> Facts from us: gate owners are platform (migrations), product QA, SRE and infosec. Our
> bars are migrations that pass a dry-run and stay backward-compatible, smoke tests
> covering 100% of critical auth and checkout paths, error rate <= baseline + 0.2%, and
> zero new critical security findings. After the production deploy we monitor for one
> hour. Current status: staging deploy done, smoke tests in progress, security gate
> pending, rollback drill ready, comms draft in progress.

## Without feynman

Before deploy, each owner signs off on one bar: platform on migrations (dry-run,
backward-compatible), product QA on smoke tests covering 100% of critical auth and
checkout paths, SRE on error rate within baseline + 0.2%, and infosec on zero new
critical findings. Right now smoke tests are in progress and the security gate is
pending. If deployment passes, monitor key metrics for one hour and then announce
success. Roll back on increased errors or critical latency regressions.

## With feynman

```
[Pre-release plan] --> [Staging deploy]
                      |
                      v
              [Smoke + regression]
                      |
             pass ----+---- fail
              |              |
              v              v
        [Production]    [Stop + fix]
              |
              v
        [Observe 60 min]
              |
      pass ----+---- fail
       |              |
       v              v
[Done + announce] 
[Rollback + incident]
```

Readiness gates:

```
criterion            | gate type | owner          | must be true
--------------------|-----------|----------------|----------------------
migration safety     | schema    | platform       | dry-run + backward-compatible
auth/checkout smoke  | functional| product qa      | 100% critical paths
error budget         | reliability| sre            | error rate <= baseline + 0.2%
security regression  | security  | infosec        | zero new critical findings
```

Readiness status:

- staging-deploy: done
- smoke-tests: in progress
- security-gate: pending
- rollback-drill: ready
- comms-draft: in progress

Priority ladder:

```
▲ high
  no data loss
  idempotent migrations
  auth + checkout paths
▼ low
  branding tweaks
  help-center wording
```

## Why this works

The flow diagram shows what blocks progression to production and where rollback
branches back. The gate table gives objective pass criteria. The status frame and
priority scale separate urgent reliability conditions from polish work.
