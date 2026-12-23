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
| Install packages after pulling changes | `docker compose run --rm --no-deps api npm ci` |

`docker compose down -v` **deletes the database**.

### Database migrations

The API applies new migrations each time it starts, so a new computer needs no extra step. In Docker, put
`docker compose exec api` before each command.

| Task | Command |
|---|---|
| Create one after changing `schema.ts` | `npm run migration:generate -w apps/api` |
| See which are applied | `npm run migration:show -w apps/api` |
| Apply new ones now | `npm run migration:run -w apps/api` |
| Undo the newest one | `npm run migration:revert -w apps/api` |

Revert shows what it will do and asks first. **It deletes the data** in the tables or columns it removes, and it can't
bring back data that a migration deleted. Restarting the API applies the migration again. To throw a migration away,
revert it, delete it with `npx drizzle-kit drop` in `apps/api`, then change `schema.ts` back.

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
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | empty, `587` | The email account that sends "Forgot password" emails. Only in `.env`. |
| `MAIL_FROM` | `SMTP_USER` | The sender, when `SMTP_USER` is not an email address |
| `APP_URL` | `http://localhost:3100` | Where users open the website. Links in emails start with it. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN` | empty | AWS credentials of our app. Only in `.env`. |
| `COOKIE_SECURE` | `false` | Set to `true` when the site uses HTTPS |

Never commit `.env`. Git already ignores it.

## Tests

| What | Docker | Local |
|---|---|---|
| API and website | `docker compose exec api npm test` | `npm test`, with `DATABASE_URL` set |
| API coverage | `docker compose exec api npm run test:coverage -w apps/api` | `npm run test:coverage -w apps/api`, with `DATABASE_URL` set |
| Types | `docker compose exec api npm run typecheck` | `npm run typecheck` |
| Code mistakes (ESLint) | `docker compose exec api npm run lint` | `npm run lint` |
| Fix the code style (Prettier) | `docker compose exec api npm run format` | `npm run format` |
| Production build | `docker compose exec web npm run build -w apps/web` | `API_INTERNAL_URL=http://localhost:4100 npm run build -w apps/web` |

Where the tests are:

```
apps/api/tests/
  api/        Every route, called over HTTP with a real test database
  database/   Tables, rules and migrations
  unit/       One module at a time: passwords, AWS replies, live log reading and more
  helpers/    Shared setup, such as a logged-in user and pretend AWS servers
apps/web/tests/
  components/ Forms, buttons and the live log page
  lib/        Calling the API
aws/          Log command and AWS template tests
```

**Adding a route?** Add it to the list in `apps/api/tests/api/app.test.ts`, or that test fails. The list also checks that
the route needs a login and handles unknown IDs.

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

## Sending email

"Forgot password" needs an email account. For Gmail, turn on 2-Step Verification, create an
[app password](https://myaccount.google.com/apppasswords), and put this in `.env`:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=you@gmail.com
SMTP_PASSWORD=the-app-password-without-spaces
```

Then restart the API and send yourself a test:

```bash
docker compose up -d api
docker compose exec api npm run check:email -w apps/api -- you@gmail.com
```

## Real AWS (not tested yet)

Follow [AWS-TEST.md](AWS-TEST.md). It covers the app's identity, test servers, security checks and cleaning up.

## If something goes wrong

| Problem | Fix |
|---|---|
| "port is already allocated" | Something else uses the port. Stop it, or change the left number under `ports` in `docker-compose.yml`. |
| The page doesn't load | Check `docker compose ps`, then `docker compose logs web api` |
| "Cannot find module", or an error naming `musl`, `gnu`, `esbuild` or `rolldown` | Delete `node_modules`, then run your setup's `npm ci` |
| "password authentication failed" after changing `.env` | The database keeps its first password. Change it back, or run `docker compose down -v` to start again with an empty database. |
| The site shows an error after you switch Git branches | The API stops if its files disappear for a moment. Run `docker compose restart api`. |
| No "Forgot password" email arrives | Look in the spam folder, then run `check:email` as shown under [Sending email](#sending-email) |
| The demo server is offline | Start the demo app, then choose **Check servers again** |
| "Try the demo" is missing | Set `DEMO_MODE=true`, then `docker compose up -d`. It is also hidden once you have opened the demo. |
