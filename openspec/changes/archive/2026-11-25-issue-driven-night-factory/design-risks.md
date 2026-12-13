# Issue-driven night factory: risks, migration and deferred readiness

Part of [design.md](design.md).

## Risks / Trade-offs

- Expiring/missing artifact or job log → deny and retain consumed/unknown history, never fall back to a convenient older checkpoint.
- Fast-forward ref publication is not expected-old CAS → native serialization plus complete continuity/readback; preserve siblings/conflicts and report needs-human.
- Squash-only history gives no ancestry between a factory branch head and its delivered squash commit → remote branch cleanup (`expected...delivered` must be `ahead|identical`) preserves the branch after a squash delivery. The REST ref DELETE has no expected-old CAS; neither a CAS guarantee nor automatic cleanup after squash is claimed. Cleanup stays human-driven and the DELETE path is reachable only if the repository ever delivers by non-squash merge.
- Emergency stop (the `stop` role only; any other role is refused, ADR 0007 emergency stop exception) verifies repository, owner, actor, registry and run identity but not control-file equality, so it still works when control files drifted from the approved release; ordinary effects keep the full control closure and fail closed on an absent or non-false `stop.json`. The authoritative stop state is the readback of disabled mutating workflows, cancelled runs and unarmed PRs; the stop role has no contents write and does not set `stop.json`.
- Dispatch choices `admit`, `operation-intent`, `operation-outcome` and `retry-claim` have no hosted job yet; the workflow gate lists them as explicitly unwired until the repair delivery wires them. The static gate also asserts the disabled posture (inactive policy, no schedule or non-token secret, no `FACTORY_*` set true), that every token-authenticating job grants `actions` explicitly and that every controller step receives the repository-variable policy pin. Actual token access and trusted pinned admission before checked-out repository code are hosted conditions.
- Bot-token PR workflows may require human approval and closed events do not cascade → actual hosted permission/CI/closure proof remains separate; explicit dispatch/sweep contract.
- No transport/budget/active deployment yet → source and local positive fixtures only; provider effects remain denied.

## Migration Plan

Land one disabled source PR after local gates and independent final review. Coordinator owns merge. Activation/bootstrap/provider and hosted acceptance require later explicit assignments; no repo settings, state ref, secrets, external issues or provider calls change as a side effect of this source PR. Existing product workflows are not disabled by the factory stop registry.

## Deferred Readiness

Additional targets are Waiting: targets have not been assigned; only feynman is authorized. The contract template stays Prepared with zero invented target rows. Unknown provider/budget and deployed producer/control IDs are expected deny states, not silently chosen defaults.
