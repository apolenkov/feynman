# Code Review: PR with Mixed-Severity Issues

## Question

> Review this PR. It has a SQL injection vulnerability in the login handler,
> a missing null check that could cause crashes, and a variable name that
> doesn't follow conventions. How should I prioritize the fixes?
>
> Facts from us: the injection is at line 47 of the login handler, where user input is
> concatenated into the query string. The null check is missing at line 83 (user.profile
> access, crashes when a user has no profile row). The variable usr_Obj at line 31
> breaks our camelCase convention. Estimated fix time: 15 minutes, 5 minutes and 2
> minutes respectively.

## Without feynman

The SQL injection at line 47 of the login handler is the most critical issue: user input
is concatenated into the query string, so it is a security hole that could expose user
data. Fix it first, about 15 minutes. The missing null check at line 83 is serious
because it crashes in production when a user has no profile row, but it does not expose
data, so it comes second at about 5 minutes. The usr_Obj name at line 31 breaks the
camelCase convention; it is cosmetic and only affects readability, so it goes last at
about 2 minutes. Security first, stability second, style last.

## With feynman

Priority order:

```
▲ high
  SQL injection (login handler, line 47)
  — user input concatenated into query string
  — fix: parameterized query or ORM method

  null check missing (user.profile access, line 83)
  — crashes when user has no profile row
  — fix: optional chaining or guard clause

▼ low
  variable name: usr_Obj → user (line 31)
  — convention: camelCase, descriptive noun
  — fix: rename + search-replace in file
```

Issue comparison:

```
issue             | severity | risk           | fix effort
──────────────────|──────────|────────────────|────────────
SQL injection     | critical | data breach    | 15 min
null crash        | high     | prod outage    | 5 min
naming convention | low      | readability    | 2 min
```

Fix sequence: SQL injection (15 min, close security hole) → null check (5 min,
unblock prod) → rename (2 min, cleanup). Total: ~22 min.

## Why this works

Issues ordered by severity map to feynman's priority-scale rule (▲▼ markers).
A multi-criteria comparison of the same issues across dimensions (risk, effort)
activates the comparison-column rule. Both diagrams together give a complete
picture — one for prioritization, one for planning.
