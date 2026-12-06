# API Flow: POST /api/login Request Lifecycle

## Question

> Walk me through exactly what happens when a client sends POST /api/login.
> Include middleware, validation, and the response path.
>
> Facts from us: the middleware order is CORS, then body-parser. Passwords are hashed
> with bcrypt and the session token is a JWT. Failed validation returns 400, unknown
> user or wrong password 401, and a dependency timeout 503/504; rate limiting and
> overload answer 429/503.

## Without feynman

When a login request arrives the framework runs the CORS middleware first, then
body-parser parses the JSON payload. The validation layer checks that email and password
are present and well-formed, and returns 400 if not. The controller calls the auth
service, which queries the database for the user. An unknown user, or a password that
fails the bcrypt comparison, returns 401. If the credentials match, a JWT session token
is issued and returned with 200. A dependency timeout surfaces as 503/504, and rate
limiting or overload as 429/503.

## With feynman

```
[Client] --> [CORS middleware] --> [body-parser] --> [Validation]
                                                          |
                                                   pass --+-- fail
                                                   |           |
                                                   v           v
                                            [Controller]     [400 Bad Request]
                                                   |
                                                   v
                                            [AuthService]
                                                   |
                                                   v
                                            [UserRepository]
                                                   |
                                         found ----+---- not found
                                         |                   |
                                         v                   v
                                  bcrypt.compare       [401 Unauthorized]
                                         |
                                 match --+-- mismatch
                                 |               |
                                 v               v
                          [issue JWT]     [401 Unauthorized]
                                 |
                                 v
                          [200 OK + token]
```

### Timing lens: what can degrade and where

```
[Client]
   |
   v
[CORS] --> [Parser] --> [Validation] --> [Controller] --> [AuthService]
                                   |                   |
                                   |                   +--> [401]
                                   |
                                   +--> [429/503]
                                   +--> [400]

[AuthService] --> [UserRepository] --> [bcrypt.compare]
                                   |
                                   +-- mismatch --> [401]
                                   |
                                   +-- hit --> [JWT sign] --> [200]
```

Error-path table:

```
stage              | symptom      | response | recovery
-------------------|--------------|----------|-------------------
validation failed   | 400          | reject   | fix request payload
user not found      | 401          | reject   | prompt signup/help
credentials mismatch| 401          | reject   | suggest retry/reset
dependency timeout  | 503/504      | fail     | retry/backoff
success            | 200          | token    | cache token metadata
```

## Why this works

The request lifecycle is a sequential flow with conditional branches, which
activates feynman's flow-diagram rules. Boxes (`[…]`) mark processing stages;
arrows (`-->`) mark data flow; branch splits show the conditional paths at
validation and credential-check points.
