# WhatBroke

**See what broke on your EC2 servers, without SSH.**

When an app on EC2 fails, someone usually has to SSH into the server and run `tail -f app.log`. Teammates without the
key must wait, and sharing the key gives them the whole server. WhatBroke is being built to show that log file in the
browser instead, using AWS access that can read one file and nothing else on the server.

> **Status: in development.** Accounts, the "Connect AWS" page, the server list, live log lines and a demo
> are built. Testing on a real AWS account comes next. It has not been tested on a real AWS account yet.

## Features

| Feature | Status |
|---|---|
| Signup, login, logout, change password and forgot password | Done |
| Connect an AWS account with a limited role | Built, tested with simulated AWS replies |
| Setup guide as a PDF, with your values filled in | Done |
| List servers, online or offline | Built, tested with simulated AWS replies |
| Demo mode, no AWS account needed | Done |
| Last 200 log lines in the browser | Built, tested with simulated AWS replies |
| Load older lines, page by page, back to the start of the file | Built, tested with a simulated AWS |
| Live updates, pause, search and highlighted errors | Built, tested with simulated AWS replies |
| Save logs in the background if you choose to, kept for 7 days | Built, tested with a simulated AWS |
| View, search and delete saved logs | Built, tested with a simulated AWS |
| Problems page: the same errors grouped, with stack trace and "Mark as fixed" | Built, tested with a simulated AWS |
| Slack and email alerts | Later |
| Server health, AWS costs, change history, AI summary | Later |

## How it works

```mermaid
flowchart LR
  B[Browser] --> W[Next.js web app]
  W --> A[Express API]
  A --> D[(PostgreSQL)]
  A -->|limited IAM role| S[AWS Systems Manager]
  S -->|one fixed command| L[Log file on EC2]
```

1. You run our CloudFormation template in your AWS account and enter the path of your log file.
2. AWS creates a limited role and one fixed "read this log file" command.
3. You paste the connection code from AWS into WhatBroke. It contains no password or key.
4. WhatBroke lists the servers you tagged. Open one to see its last 200 log lines, then new lines as they
   arrive. **Load older** goes further back.

It is designed for any app that writes its log to a file on Linux: Node.js, Python, Java, PHP, Go and others.

## Security

- **No SSH keys, AWS access keys or open ports**, and no agent of ours to install.
- **One command only.** The role can't run anything else, and only works on servers you tag.
- **The log path is fixed in your AWS account.** WhatBroke can't change it to read another file.
- **Each user's data is separate**, checked by the API and by database rules.
- **Passwords and sessions** are stored only as hashes.
- **Easy to remove.** Deleting one CloudFormation stack ends all access.

AWS doesn't allow every permission to be narrowed. The remaining limits are listed in [CONTEXT.md](CONTEXT.md).

## Tech stack

| Part | Technology |
|---|---|
| Web | Next.js, React, TypeScript |
| API | Node.js, Express, TypeScript, Zod |
| Database | PostgreSQL, Drizzle ORM |
| AWS | Systems Manager, IAM, CloudFormation |
| Code quality | ESLint, Prettier |
| Tests | Vitest, Testing Library, Supertest, Node test runner, cfn-lint |
| Local setup | Docker Compose |

## Quick start

You only need Docker. In the project folder, run:

```bash
cp .env.example .env     # then change POSTGRES_PASSWORD
docker compose run --rm --no-deps api npm ci
docker compose up -d
```

Open http://localhost:3100, create an account and choose **Try the demo**.

To run it without Docker, see [docs/SETUP.md](docs/SETUP.md).

## Project structure

```
apps/web    Website (Next.js)
apps/api    API and database changes (Express)
aws         The read-only log command and the AWS access template
demo        Sample app that writes logs, for demo mode
docs        Scope, plan, progress and setup
```

## Documents

- [CONTEXT.md](CONTEXT.md): how the project works and why. Start here before changing code.
- [docs/SCOPE.md](docs/SCOPE.md): short-term and long-term goals
- [docs/PLAN.md](docs/PLAN.md): overall plan, edge cases and backlog
- [docs/AWS-TEST.md](docs/AWS-TEST.md): how to test on a real AWS account
- [docs/DONE.md](docs/DONE.md): what is finished and how it was checked
- [docs/THEME.md](docs/THEME.md): colours, page parts and design rules
- [docs/SETUP.md](docs/SETUP.md): setup with or without Docker, tests and troubleshooting
