# Setup

Choose one way: [Docker](#with-docker) (recommended) or [without Docker](#without-docker).

| Address | What it is |
|---|---|
| http://localhost:3100 | The web app |
| http://localhost:4100/health | API and database status |
| http://localhost:8100 | Demo app: create orders, errors and crashes |
| localhost:5544 | PostgreSQL (Docker only) |

No AWS account is needed. Create an account in the web app, then choose **Try the demo**.

## With Docker

**You need:** Docker with Docker Compose, and Git. Node.js is not needed.

### First time

```bash
cp .env.example .env     # then change POSTGRES_PASSWORD
docker compose run --rm --no-deps api npm ci
docker compose up -d
```

If `id -u` or `id -g` doesn't print `1000`, put your numbers in `.env` as `HOST_UID` and `HOST_GID`.

### Every day

| Task | Command |
|---|---|
| Start | `docker compose up -d` |
| Stop | `docker compose stop` |
| Status | `docker compose ps` |
| App logs | `docker compose logs -f api web` |
| Apply a new migration | `docker compose restart api` |
| Install packages after pulling changes | `docker compose run --rm --no-deps api npm ci` |

`docker compose down -v` **deletes the database**.

## Without Docker

**You need:** Node.js 24, PostgreSQL 17, and Git. Other recent versions may work but aren't tested. Use Linux or WSL.

If the Docker version is running, stop it first with `docker compose stop`, because the ports are the same.

### First time

```bash
# Tests create their own databases, so this user needs CREATEDB.
sudo -u postgres psql -c "CREATE ROLE whatbroke LOGIN CREATEDB PASSWORD 'change-me'"
sudo -u postgres createdb -O whatbroke whatbroke

npm ci
```

### Start it

Use three terminals, all in the project folder. The `.env` file is only read by Docker, so the settings go here.

```bash
# Terminal 1: API. Also applies new migrations.
export DATABASE_URL='postgres://whatbroke:change-me@localhost:5432/whatbroke'
export DEMO_MODE=true DEMO_LOG_FILE="$PWD/demo/logs/app.log"
npm run dev -w apps/api
```

```bash
# Terminal 2: web app
API_INTERNAL_URL=http://localhost:4100 npm run dev -w apps/web
```

```bash
# Terminal 3: demo app
LOG_FILE="$PWD/demo/logs/app.log" PORT=8100 node demo/node-app/server.js
```

Unlike in Docker, the demo app doesn't restart by itself after **Crash it**. Run its command again.

**Switching between Docker and local:** some packages differ between the two. Delete `node_modules` and run that
setup's `npm ci` again.

## Settings

| Name | Default | Meaning |
|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | see `.env.example` | Docker database |
| `HOST_UID`, `HOST_GID` | `1000` | Your Linux user, so Docker doesn't create root-owned files |
| `DATABASE_URL` | none | Required by the API. Docker sets it for you. |
| `API_INTERNAL_URL` | none | Required by the web app. Docker sets it for you. |
| `PORT` | `4100` | API port |
| `DEMO_MODE` | `false` | Shows "Try the demo" |
| `DEMO_LOG_FILE` | empty | The demo app's log file |
| `COMPOSE_PROFILES` | empty | `demo` also starts the demo app in Docker |
| `WHATBROKE_PRINCIPAL_ARN` | empty | The IAM user or role our app runs as, for real AWS |
| `COOKIE_SECURE` | `false` | Set to `true` when the site uses HTTPS |

Never commit `.env`. Git already ignores it.

## Tests

| What | Docker | Local |
|---|---|---|
| API | `docker compose exec api npm test` | `npm test`, with `DATABASE_URL` set |
| Types | `docker compose exec api npm run typecheck` | `npm run typecheck` |
| Production build | `docker compose exec web npm run build -w apps/web` | `API_INTERNAL_URL=http://localhost:4100 npm run build -w apps/web` |

These work the same way in both setups. The log command tests need Docker, because they run on real Linux images:

```bash
# AWS template
docker run --rm -v "$PWD/aws:/aws:ro" node:24-alpine node --test /aws/template.test.mjs
docker run --rm -v "$PWD/aws:/aws:ro" python:3.13-slim sh -c 'pip install -q cfn-lint && cfn-lint /aws/connect-template.json'

# Log command
docker run --rm -v "$PWD/aws:/aws:ro" public.ecr.aws/amazonlinux/amazonlinux:2023 sh /aws/test-read-log.sh
docker run --rm -v "$PWD/aws:/aws:ro" public.ecr.aws/docker/library/ubuntu:24.04 sh /aws/test-read-log.sh
```

After changing `aws/read-log.sh` or `aws/document.mjs`, rebuild the template:

```bash
docker run --rm -u "$(id -u):$(id -g)" -v "$PWD/aws:/aws" node:24-alpine node /aws/build-template.mjs
```

## Real AWS (not tested yet)

**You need:** an AWS account. Set a budget alert first; it warns you but doesn't stop spending.

1. **Our app's identity:** create an IAM user or role and put its ARN in `.env` as `WHATBROKE_PRINCIPAL_ARN`. The `api`
   container also needs its AWS credentials, which `docker-compose.yml` doesn't pass in yet. Never commit them.
2. **Test server:** launch a small Amazon Linux 2023 EC2 with:
   - an IAM role that has the `AmazonSSMManagedInstanceCore` policy
   - the tag `WhatBroke` = `true`
   - outbound internet, no inbound ports and no key pair
   - the demo app, by pasting this file into **User data**:
     ```bash
     mkdir -p generated && sh demo/build-user-data.sh > generated/ec2-user-data.sh
     ```
3. **Connect:** in our app choose **Connect AWS** and follow the steps. The demo app's log path is
   `/var/log/whatbroke-demo/app.log`.
4. **Clean up:** stop or terminate the EC2 when you finish, and delete the stack to remove access.

## If something goes wrong

| Problem | Fix |
|---|---|
| "port is already allocated" | Something else uses the port. Stop it, or change the left number under `ports` in `docker-compose.yml`. |
| The page doesn't load | Check `docker compose ps`, then `docker compose logs web api` |
| "Cannot find module", or an error naming `musl`, `gnu`, `esbuild` or `rolldown` | Delete `node_modules`, then run your setup's `npm ci` |
| "password authentication failed" after changing `.env` | The database keeps its first password. Change it back, or run `docker compose down -v` to start again with an empty database. |
| The demo server is offline | Start the demo app, then choose **Check servers again** |
| "Try the demo" is missing | Set `DEMO_MODE=true`, then `docker compose up -d`. It is also hidden once you have opened the demo. |
