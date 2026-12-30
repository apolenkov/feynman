# dependabot-updates Specification

## Purpose

Keep dependency updates predictable: Dependabot raises version updates on the 1st and 15th of each month at 09:00 UTC in one grouped pull request with at most one open version pull request, while security updates stay separate.

## Requirements

### Requirement: Twice-monthly dependency version updates

Dependabot version updates SHALL run on the 1st and 15th of each month at 09:00 UTC for every configured package ecosystem and for every multi-ecosystem group.

#### Scenario: Schedule declared for each entry

- **WHEN** `.github/dependabot.yml` is parsed
- **THEN** every update entry and the multi-ecosystem group declare `schedule.interval: cron` with `cronjob: '0 9 1,15 * *'` and `timezone: UTC`

### Requirement: One version pull request per repository

Version updates for the members of the shared multi-ecosystem group SHALL be raised in one pull request per scheduled run.

#### Scenario: Several members have updates in the same run

- **WHEN** a scheduled run finds version updates for the npm root, npm `/tools/codex` and github-actions members
- **THEN** Dependabot opens one pull request for the group

### Requirement: Bounded open pull requests

Each version update entry and the multi-ecosystem group SHALL allow at most one open version pull request.

#### Scenario: Limit value checked

- **WHEN** `.github/dependabot.yml` is validated
- **THEN** every `open-pull-requests-limit` value is 1 or less

### Requirement: Cooldown and security updates

Version updates SHALL keep a seven-day cooldown. Security updates SHALL remain separate from the version schedule and grouped for each ecosystem.

#### Scenario: Security updates stay independent

- **WHEN** `.github/dependabot.yml` is validated
- **THEN** each update entry retains `cooldown.default-days: 7` and a `security-updates` group applying to security updates with pattern `'*'`
