# Project context

Start here. This file explains the project to a new developer or AI agent.

| File | What it answers |
|---|---|
| [docs/SCOPE.md](docs/SCOPE.md) | What are we building, now and later? What are we not building? |
| [docs/PLAN.md](docs/PLAN.md) | How will we build it, which edge cases must it handle, and what is in the backlog? |
| [docs/DONE.md](docs/DONE.md) | What is finished, and how was it checked? |
| [docs/AWS-TEST.md](docs/AWS-TEST.md) | How do I prove it works, and is safe, on real AWS? |
| [docs/THEME.md](docs/THEME.md) | How should every page look, and which parts do I use? |
| [docs/SETUP.md](docs/SETUP.md) | How do I run it, with Docker or without? |

## The project in one minute

Developers often SSH into an EC2 server and run `tail -f app.log` to see what their app is doing. That means
sharing SSH keys, which give far more access than reading a log.

WhatBroke shows the same log file in the browser. The user connects their AWS account with a limited role
that can do one thing: read **one log file** on servers they have **tagged**. It works for an app in any language,
because it reads files and not code.

**Now:** accounts, the "Connect AWS" page, the server list, live log lines, saving logs, the problems page and demo mode are built.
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
   last 200 lines, then asks for new ones every few seconds. "Load older" runs the same command for the lines before.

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
| Older lines are asked for by byte position, and not kept by the API | The command stays one fixed file with digits as input. Every tab can go back on its own. |
| A changed read command must keep working with stacks made before | Users update their stack when they want to. New inputs are only sent when needed, and AWS refuses them with a clear message. |
| Demo and AWS share one `Gateway` interface | The whole app can be used and tested without an AWS account. |
| The user chooses about saving logs while connecting | Log lines can hold private data, so nothing is chosen in advance. It can be changed in the connection's settings. Turning it off asks whether to keep the saved lines. |
| Saved lines are deleted after 7 days, or above 20 MB per server | The database can't fill up, and old private data doesn't pile up |
| The background worker runs inside the API | No extra service to run. Its state is in PostgreSQL, so restarts and several copies are safe. |
| Problems are found while lines are saved, in the same transaction | Each error counts exactly once, also after a crash or restart |
| Drizzle ORM | Typed queries that stay close to SQL, and it supports the database rules that keep users separate |
| Email + password with sessions in PostgreSQL | Logging out really ends the session. Only hashes are stored. |
| Links in emails start with `APP_URL`, not with the address of the request | An attacker can change the address of a request, and would receive the token |

## Where things are

| Path | Contents |
|---|---|
| `aws/read-log.sh` | The command that reads the log. Runs as root on the user's server, so change it with great care. |
| `aws/document.mjs` | Builds the SSM document and holds the allowed log path pattern |
| `aws/build-template.mjs` | Builds `aws/connect-template.json`, the CloudFormation template |
| `aws/test-read-log.sh`, `aws/template.test.mjs` | Tests for the above |
| `apps/api/src/server.ts`, `app.ts` | Starts the API; connects services and routes |
| `apps/api/src/modules/auth/` | Signup, login, sessions, password hashing and reset |
| `apps/api/src/shared/mailer.ts` | Sends emails through the account in `.env` |
| `apps/api/src/modules/connections/` | AWS connections, connection code, setup guide PDF |
| `apps/api/src/modules/servers/` | One server and its log. `log-streams.ts` shares one read of each server between all open tabs. |
| `apps/api/src/modules/saved-logs/` | Saving log lines when the user turns it on, and hiding secrets in them. `log-saver.ts` is the background worker. |
| `apps/api/src/modules/problems/` | Finds errors in saved lines and groups them. `detect-problems.ts` holds the rules. |
| `apps/api/src/aws/gateway.ts` | Talks to AWS, plus the demo version |
| `apps/api/src/aws/log-output.ts` | Reads the output of the log command |
| `apps/api/src/database/schema.ts` | Every table and its rules, written with Drizzle ORM |
| `apps/api/src/database/database.ts` | Connects Drizzle and applies migrations |
| `apps/api/src/shared/` | Settings, error messages and safe error logging |
| `apps/api/drizzle/` | Migrations that Drizzle generates from `schema.ts`. Never edit them by hand. |
| `apps/web/app/` | Next.js pages |
| `apps/web/components/log-view.tsx`, `lib/use-live-log.ts` | The live log page |
| `apps/web/components/saved-log-view.tsx` | The saved log page |
| `apps/web/components/`, `lib/` | Forms and buttons; helpers for calling the API |
| `apps/api/src/aws/aws-check.ts`, `scripts/check-aws.ts` | Checks what AWS allows and refuses |
| `demo/` | Sample app that writes logs, with "break it" and "crash it" buttons |

**Database:** `users`, `sessions`, `password_resets`, `aws_connections`, `servers`, `saved_log_lines`, `saved_log_positions`, `problems`. Drizzle keeps its list of applied migrations in the `drizzle` schema.

**API:** the browser reaches it through the web app at `/api/...`.

| Route | Purpose |
|---|---|
| `GET /health` | API and database status |
| `POST /auth/signup`, `/auth/login`, `/auth/logout`; `GET /auth/me` | Accounts |
| `POST /auth/forgot-password` | Email a link to choose a new password. Same answer for an unknown email. |
| `POST /auth/reset-password` | Use that link once |
| `PUT /auth/name` | Change the name shown in the top bar |
| `PUT /auth/password` | Change the password. Ends every other session. |
| `GET /connections`, `POST /connections` | List, create |
| `POST /connections/demo` | Open the demo |
| `GET /connections/:id`, `DELETE /connections/:id` | View, remove |
| `GET /connections/:id/setup-guide.pdf` | Setup steps with this connection's values filled in |
| `POST /connections/:id/connect` | Check a connection code and save the servers. `saveLogs` turns saving logs on or off. |
| `POST /connections/:id/refresh` | Ask AWS for the servers again |
| `PUT /connections/:id/save-logs` | Turn saving on, or off with `keep` true or false for the lines saved so far |
| `GET /servers/:id` | One server |
| `GET /servers/:id/log` | Its recent lines. Add `?stream=…&after=…` from the last reply to get only new ones. |
| `GET /servers/:id/log/older` | The lines before `inode` and `before`, taken from `older` in the last reply. `older` is null at the start of the file. |
| `GET /servers/:id/saved-log` | Its saved lines. `search`, `hours` and `before` (a line ID) narrow them down. |
| `DELETE /servers/:id/saved-log` | Delete its saved lines |
| `PUT /connections/:id/name` | Rename a connection |
| `GET /problems` | The user's open problems, or the fixed ones with `?fixed=true` |
| `GET /problems/:id` | One problem with its stack trace |
| `PUT /problems/:id/fixed` | Mark as fixed, or open again |
| `GET /connect-template.json` | Download the CloudFormation template |

## The log command

Input: `Inode`, `Offset` and `Before`, digits only. Send `0` and `0` for the first read, then send back `inode` and `next`.
For older lines, send `inode` and `start` back as `Inode` and `Before`. `start=0` means there is nothing older.

```
WHATBROKE/1 status=ok inode=7540176 start=60 next=935 skipped=0 rotated=0
...log lines...
```

Other statuses are `not_found`, `not_a_file`, `symlink`, and `replaced` when older lines are no longer in the file. `skipped` is the number of bytes jumped over because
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
- **Never store or log** AWS keys, passwords, or session tokens.
- **Save log lines only when the user turned it on**, always through `hideSecrets`, and never write them to our own logs.
- **Every route needs tests.** Add it to the list in `apps/api/tests/api/app.test.ts`. Where tests go is in
  [docs/SETUP.md](docs/SETUP.md#tests).
- After changing `aws/read-log.sh` or `aws/document.mjs`, rebuild the template. A test fails if you forget.
- **Use Drizzle for the database**, not hand-written SQL files or queries. To change a table, edit `schema.ts`, run
  `npm run migration:generate -w apps/api`, read the generated file, then restart the API. A test fails if you forget.
- Log errors with `logError`. Drizzle's own message contains the values of the failed query.
- Demo data must always be labelled as a demo.
- API code is grouped by feature in `apps/api/src/modules`. `*.routes.ts` handles the request and reply, `*.service.ts`
  holds the logic and database queries, and `*.validation.ts` checks the input. Services never use Express.
- `UserError` messages are shown to users. Other errors are logged and hidden.
- Read `docs/THEME.md` before adding or changing a page.
- Read `apps/web/AGENTS.md` before web changes. This Next.js version differs from older ones.
- Run `npm run lint` and `npm run format` before a commit. ESLint uses its own TypeScript 6 from the project root,
  because its TypeScript support doesn't work with version 7 yet. The apps build with version 7.
- Security headers are set in `apps/api/src/app.ts` (Helmet) and `apps/web/next.config.ts`. A script, image or font from
  another site is blocked until it is allowed there.
- Write user-facing text in short, plain English.
- Keep [docs/DONE.md](docs/DONE.md) honest: say what was tested, how, and what wasn't.
