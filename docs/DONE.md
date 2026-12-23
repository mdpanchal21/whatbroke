# What is done

Newest first. Everything here was checked locally. **Nothing has run on a real AWS account yet.**

## Day 4: accounts and "Connect AWS" (2026-12-22)

- Signup, login and logout. Passwords use scrypt; sessions last 7 days and only their hashes are stored.
- 10 failed logins for one email block that email for 15 minutes.
- "Connect AWS" page with the template, the values to enter, and a connection code check.
- Server list with online and offline status, and a button to check again.
- Demo mode, which shows the sample app as a pretend server.
- The planned `log_sources` table was removed, because each connection has one log path and stores it itself.

**Checked:** 25 API tests, type checks, a production build, and a click-through of the whole site in Chrome,
including a phone-sized screen and dark mode. AWS replies were simulated.

## Day 3: AWS access template (2026-12-22)

- CloudFormation template that creates the fixed read command and the limited role.
- One output, `ConnectionCode`, to paste into the app.
- Fixed a day 2 mistake: hidden folders such as `~/.pm2/logs/` were refused as log paths.

**Checked:** 9 template tests, and `cfn-lint` found no problems.

## Day 2: log command and demo app (2026-12-22)

- `aws/read-log.sh`: last 200 lines first, then only new lines. Handles replaced files, emptied files, unfinished
  lines, very long lines and falling behind. Refuses symlinks.
- Demo app with buttons to place an order, cause an error and crash.
- EC2 setup script that installs the demo app on Amazon Linux 2023.

**Checked:** 19 checks each on Amazon Linux 2023 and Ubuntu 24.04 images. The generated setup script and command also
ran together on an Amazon Linux image, with `systemctl` faked.

## Day 1: project base (2026-12-22)

- Next.js web app, Express API and PostgreSQL, all running in Docker.
- Database migrations, and database rules that stop one user's server being linked to another user's connection.

## Still to prove on real AWS

- [ ] The template creates the stack, and the role works from our app
- [ ] AWS refuses another command and an untagged server
- [ ] Changing the log path really removes the old command
- [ ] The read command works through SSM, not only when run directly
- [ ] The EC2 setup script starts the demo app with the real `systemctl`

## Known gaps

- The `api` container has no way to receive AWS credentials yet.
- Before going online: HTTPS with `COOKIE_SECURE=true`, email verification, password reset and a signup limit.
- The login limit is kept in memory, so it resets on restart and isn't shared between several API servers.
