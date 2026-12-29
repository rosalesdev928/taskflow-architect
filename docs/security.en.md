# Security

[Español](security.md) · [Index](../README.en.md#documents)

## Controls

| Risk                                      | Control                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------ |
| Password theft                            | Argon2id with the minimum cost that OWASP recommends. Never returned or logged             |
| Trying many passwords                     | 10 attempts per minute per address and 20 every 15 minutes per account                     |
| Finding out who has an account at sign-in | Same answer and same work if the email does not exist                                      |
| Token theft from the page                 | The access token lives 15 minutes in memory; the refresh token, in an `HttpOnly` cookie    |
| Refresh token theft                       | It works once. Reusing an old one ends the whole session. The database only holds its hash |
| Requests from other sites (CSRF)          | `SameSite=Strict` cookie, limited to `/api/v1/auth`, and a check of `Origin`               |
| Seeing the data of others                 | Every query filters by user; what belongs to others answers `404`                          |
| SQL injection                             | Every query uses parameters                                                                |
| Code injected into the page (XSS)         | React escapes the text and the content policy blocks foreign scripts                       |
| Unexpected data                           | Unknown fields and contents over 64 KB are rejected                                        |
| Faking the address to avoid limits        | Nginx overwrites `X-Forwarded-For`; the API only trusts the proxy                          |
| Forged tokens                             | Algorithm, issuer, audience and expiry are all required                                    |

## System passwords

- There are no credentials in the code. On the first start, [`secrets.sh`](../infra/scripts/secrets.sh) generates them at random and leaves each service a file that only it can read. If `.env` is used, Git ignores it.
- The API does not start with the example secret, or with an insecure cookie outside localhost.
- CI looks for secrets in the whole history with gitleaks.

## Least privilege

- **Database:** one user per service. The worker cannot read the tasks or the users. See [Database](database.en.md#users-and-permissions).
- **Own containers:** no root, a read-only file system and no Linux capabilities.
- **Network:** Nginx only reaches the API. Ports are published on `127.0.0.1` only.
- **AWS:** one role per service, and each one reads only its secrets. See [AWS](aws.en.md).

## Dependencies

Versions are pinned in the lock files. CI runs `npm audit`, `pip-audit` and Trivy on the images, and fails on high or critical vulnerabilities that already have a fix.

## Personal data

Events only carry identifiers and dates, never titles or descriptions. When a message is invalid, the worker logs which field failed, not its content.

## Accepted risks

| Risk                                                                         | Reason                                                                                             |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| After signing out, an access token already issued works for up to 15 minutes | It avoids asking the database on every request. The session cannot be refreshed                    |
| Registration reveals whether an email already has an account                 | Avoiding it requires confirmation by email, which does not exist yet                               |
| No email verification, password recovery or second factor                    | Out of scope for this version                                                                      |
| Traffic between containers is not encrypted locally                          | It is a private network on a single machine. On AWS, connections to the data and the queue use TLS |
| Without Redis, each process counts the limits on its own                     | Staying available is preferred                                                                     |
