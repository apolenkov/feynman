# Context Splitting: Product Initiative to Deploy a New Onboarding Assistant

## Question

> We want to launch a new onboarding assistant next quarter. It touches web UI, backend,
> legal review, and customer support. How should we split work so leadership can
> understand risk, dependencies, and rollout order in one view?
>
> Facts from us: we plan a pilot with 10% of new users. Telemetry must emit
> onboarding_success and onboarding_fail. The assistant must fall back to silent mode if
> latency exceeds 300ms, the kill-switch must work in under 2 minutes, and there is a
> 60-day rollback check after the pilot.

## Without feynman

The initiative spans engineering, legal and support, so start with discovery and
alignment between them. UI and backend work then starts, because both rely on design
contracts, and integration tests follow. Run the pilot with 10% of new users, with a
60-day rollback check afterwards, and do the global rollout only after legal and
reliability checks are complete. Throughout, telemetry must emit onboarding_success and
onboarding_fail, the assistant must fall back to silent mode if latency exceeds 300ms,
and the kill-switch must work in under 2 minutes.

## With feynman

Scope decomposition:

```
[Onboarding assistant]
  ├── Product & UX
  │     ├── onboarding copy
  │     ├── microcopy guardrails
  │     └── in-app hints
  ├── Platform
  │     ├── assistant API
  │     ├── telemetry events
  │     └── admin flags
  ├── Legal & Compliance
  │     ├── consent text
  │     └── data retention policy
  └── Operations
        ├── runbook
        ├── on-call drill
        └── rollback script
```

Cross-team launch flow:

```
[Legal approves data flow] --> [Backend API contract ready]
                                   |
                                   v
 [UX/Copy draft] --> [Integration tests] --> [10% pilot]
                                   |               |
                           fail --> [fix + retest]   v
                                                  [60-day rollback check]
                                   |
                                   +--> [full rollout]
```

Dependency safety frame:

- legal-ok: mandatory
- telemetry path: must emit onboarding_success and onboarding_fail
- fallback: always-on silent mode if latency > 300ms
- rollback: kill-switch <2 minutes

Priority lanes:

```
▲ high
  legal/consent review
  backend idempotency
  kill-switch + rollback readiness
▼ low
  copy polishing
  dashboard cosmetics
```

## Why this works

The question has nested uncertainty and cross-team constraints. The tree diagram makes
the decomposition explicit. The flow diagram shows execution order and rework loops.
The frame and priority lanes turn soft governance requirements into checkable launch
conditions.
