# Architecture Review: Auth Service Topology

## Question

> How does our auth service connect to the user database and rate limiter?
> Walk me through the request path.
>
> Facts from us: the endpoint is POST /auth/token and requests hit the rate limiter
> before the auth service. The rate limiter is Redis-based with 100 requests per 60
> seconds per IP and answers 429 over the limit. The auth service looks the user up by
> email in the user database. Passwords are checked with bcrypt, bad credentials get
> 401, and tokens are JWTs signed with RS256 and a 15 minute TTL.

## Without feynman

A request to POST /auth/token first reaches the Redis-based rate limiter, which allows
100 requests per 60 seconds per IP. Over the limit the caller gets a 429 and the
database is never touched. Within the limit, the auth service looks the user up by email
in the user database and checks the password against the stored hash with bcrypt. A
mismatch returns 401; a match issues a JWT signed with RS256 and a 15 minute TTL.

## With feynman

```
[POST /auth/token]
        |
        v
[Rate Limiter: Redis, 100 req/60s per IP]
        |
  over limit --> 429 Too Many Requests
        |
  within limit
        |
        v
[Auth Service: validate credentials]
        |
        v
[UserDB: SELECT hash WHERE email = ?]
        |
        v
[bcrypt.compare(password, hash)]
        |
  match --> issue JWT (RS256, 15 min TTL) --> 200 OK
        |
  no match --> 401 Unauthorized
```

Three components, one path. Rate limiter sits in front — database never sees
throttled traffic.

## Why this works

The response describes a hierarchy of sequential components with decision
branches, activating feynman's flow-integrity and frame-block rules. The flow
diagram shows each processing stage as a box with arrows marking the request
path and branch outcomes.
