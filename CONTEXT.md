# Project context

Start here. This file explains the project to a new developer or AI agent. Last updated: 2026-12-23, after the first part of day 7.

| File | What it answers |
|---|---|
| [docs/SCOPE.md](docs/SCOPE.md) | What are we building, now and later? What are we not building? |
| [docs/PLAN.md](docs/PLAN.md) | How will we build it, which edge cases must it handle, and what is in the backlog? |
| [docs/DONE.md](docs/DONE.md) | What is finished, and how was it checked? |
| [docs/AWS-TEST.md](docs/AWS-TEST.md) | How do I prove it works, and is safe, on real AWS? |
| [docs/SETUP.md](docs/SETUP.md) | How do I run it, with Docker or without? |

## The project in one minute

Developers often SSH into an EC2 server and run `tail -f app.log` to see what their app is doing. That means
sharing SSH keys, which give far more access than reading a log.

WhatBroke shows the same log file in the browser. The user connects their AWS account with a limited role
that can do one thing: read **one log file** on servers they have **tagged**. It works for an app in any language,
because it reads files and not code.

**Now:** accounts, the "Connect AWS" page, the server list, live log lines and demo mode are built.
**Next:** testing on a real AWS account, following [docs/AWS-TEST.md](docs/AWS-TEST.md).
**Not proven yet:** nothing has run on a real AWS account.

## How it works

```
Browser -> Next.js web app -> Express API -> AWS Systems Manager (SSM) -> log file on EC2
                                   |
                               PostgreSQL
```

1. The user runs our CloudFormation template in their own AWS account. It creates a fixed "read this log file"
   command (an SSM document) and a limited IAM role.
2. The template outputs a connection code: `whatbroke1|region|roleArn|documentName|logPath`. It holds no secret.
3. The user pastes the code into our app. The API assumes the role with that connection's external ID.
4. The API lists servers tagged `WhatBroke=true`. When the user opens one, it runs the read command there, shows the
   last 200 lines, then asks for new ones every few seconds.

## Decisions already made

Don't reopen these without a new reason.

| Decision | Why |
|---|---|
| No SSH | An SSH key can give full control of the server. The project owner rejected it for this reason. |
| No agent of our own | Users shouldn't have to install our software. SSM's agent is already on many common EC2 images. |
| No CloudWatch for now | EC2 app logs don't reach CloudWatch by default, and users pay for collection above the free amount. |
| One fixed SSM command | General SSM access can run any command as root. Our role can run only our document. |
| The log path is fixed in the user's AWS account | Our app, or someone who breaks into it, can't change which file is read. |
| One connection = one stack = one log path | Simple to understand and remove. More files means more connections. |
| The SSM document has no fixed name | A new path should replace the document, so an old version with an old path can't be run. |
| The external ID always comes from our database | Otherwise a user could paste another customer's role and read their logs. |
| Live updates ask again every few seconds | Simpler than an open connection, and SSM commands can't stream anyway |
| Demo and AWS share one `Gateway` interface | The whole app can be used and tested without an AWS account. |
| Email + password with sessions in PostgreSQL | Logging out really ends the session. Only hashes are stored. |

## Where things are

| Path | Contents |
|---|---|
| `aws/read-log.sh` | The command that reads the log. Runs as root on the user's server, so change it with great care. |
| `aws/document.mjs` | Builds the SSM document and holds the allowed log path pattern |
| `aws/build-template.mjs` | Builds `aws/connect-template.json`, the CloudFormation template |
| `aws/test-read-log.sh`, `aws/template.test.mjs` | Tests for the above |
| `apps/api/src/app.ts` | Express app and routes |
| `apps/api/src/auth.ts`, `password.ts` | Signup, login, sessions, password hashing |
| `apps/api/src/connections.ts`, `connection-code.ts` | AWS connections and servers |
| `apps/api/src/servers.ts` | One server and its log |
| `apps/api/src/gateway.ts` | Talks to AWS, plus the demo version |
| `apps/api/src/log-streams.ts` | Shares one read of each server between all open tabs |
| `apps/api/src/log-output.ts` | Reads the output of the log command |
| `apps/api/migrations/` | Database changes, run in name order |
| `apps/web/app/` | Next.js pages |
| `apps/web/components/log-view.tsx`, `lib/use-live-log.ts` | The live log page |
| `apps/web/components/`, `lib/` | Forms and buttons; helpers for calling the API |
| `apps/api/src/aws-check.ts`, `scripts/check-aws.ts` | Checks what AWS allows and refuses |
| `demo/` | Sample app that writes logs, with "break it" and "crash it" buttons |

**Database:** `users`, `sessions`, `aws_connections`, `servers`, and `schema_migrations`.

**API:** the browser reaches it through the web app at `/api/...`.

| Route | Purpose |
|---|---|
| `GET /health` | API and database status |
| `POST /auth/signup`, `/auth/login`, `/auth/logout`; `GET /auth/me` | Accounts |
| `GET /connections`, `POST /connections` | List, create |
| `POST /connections/demo` | Open the demo |
| `GET /connections/:id`, `DELETE /connections/:id` | View, remove |
| `POST /connections/:id/connect` | Check a connection code and save the servers |
| `POST /connections/:id/refresh` | Ask AWS for the servers again |
| `GET /servers/:id` | One server |
| `GET /servers/:id/log` | Its recent lines. Add `?stream=…&after=…` from the last reply to get only new ones. |
| `GET /connect-template.json` | Download the CloudFormation template |

## The log command

Input: `Inode` and `Offset`, digits only. Send `0` and `0` for the first read, then send back `inode` and `next`.

```
WHATBROKE/1 status=ok inode=7540176 start=60 next=935 skipped=0 rotated=0
...log lines...
```

Other statuses are `not_found`, `not_a_file` and `symlink`. `skipped` is the number of bytes jumped over because
we were too far behind. `rotated=1` means the file was replaced or emptied.

## What the AWS role can and can't do

- It can run one command, which reads one log file, on servers tagged `WhatBroke=true`.
- Only our app's AWS identity can use the role, and only with that connection's external ID.
- Deleting the CloudFormation stack removes all access.
- AWS can't narrow two read permissions. In that region, the role can see basic details of every server managed by
  Systems Manager. It could also read another command's output if it knew that command's random ID, but it has no
  permission to list those IDs.
- Anyone in the user's AWS account who can add tags can make another server readable, for the same log path only.

## Rules for changing the code

- **Users are separate.** Every query filters by `user_id`. Another user's item returns 404, the same as a missing one.
- **Never add AWS permissions** to the role without asking the project owner.
- **Never store or log** AWS keys, passwords, session tokens or users' log lines.
- **Every route needs tests.** Add it to the list in `apps/api/tests/api/app.test.ts`. Where tests go is in
  [docs/SETUP.md](docs/SETUP.md#tests).
- After changing `aws/read-log.sh` or `aws/document.mjs`, rebuild the template. A test fails if you forget.
- Don't edit a migration that has already run. Add a new numbered file, then restart the API.
- Demo data must always be labelled as a demo.
- `UserError` messages are shown to users. Other errors are logged and hidden.
- Read `apps/web/AGENTS.md` before web changes. This Next.js version differs from older ones.
- Write user-facing text in short, plain English.
- Keep [docs/DONE.md](docs/DONE.md) honest: say what was tested, how, and what wasn't.
