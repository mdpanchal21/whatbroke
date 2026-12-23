# What is done

Newest first. Everything here was checked locally. **Nothing has run on a real AWS account yet.**

## Tests reorganised and gaps filled (2026-12-23)

- API tests are sorted into `api`, `database`, `unit` and `helpers`. Website tests are in `components` and `lib`.
- Every API route is listed in one test, which fails if a new route is added without being listed.
- New tests: broken and oversized requests, demo routes, a save that fails halfway, failed migrations, settings, and the
  website's login, signup and connection forms.
- `npm run test:coverage` fails if API line coverage drops below 95%.

**Checked:** 102 API tests and 22 website tests. API line coverage is 99.7%, not counting the two files that only start
the program.

**Not covered by automatic tests:** real AWS, and whole pages in a real browser.

## Day 7: ready for real AWS, not finished (2026-12-23)

- The API can receive AWS credentials through `.env`.
- `npm run check:aws` tries the one thing we may do and six things AWS must refuse.
- Step-by-step guide: [AWS-TEST.md](AWS-TEST.md).

**Checked:** 54 API tests. The check script is tested against a simulated role, including one test for each hole it must
notice. The demo app's setup script ran on an Amazon Linux image, and the real log command read its errors and crash.
The same was checked locally with a small Python app, which isn't in this repository. It also kept reading after that
app replaced its log file.

**Not done:** everything on a real AWS account, and the recorded demo.

## Day 6: live updates (2026-12-23)

- New lines appear by themselves about every 3 seconds, only while the page is visible.
- Pause and resume, search in the loaded lines, and highlighted errors.
- Scrolling up stops the page from jumping; "Jump to newest" goes back down.
- However many tabs are open, each server is read at most once every 2.5 seconds.
- After an error the page tries again by itself, waiting longer each time. If AWS says we send too many requests, the API
  slows down too.
- "Lines skipped" and "file replaced" are shown at the right place in the log.
- Recent lines are kept in the API's memory only, and forgotten 10 minutes after the last viewer leaves.

**Checked:** 45 API tests, 10 log page tests in a simulated browser, type checks and a production build. The API code also
followed the running demo app's log, and each new line arrived once.

**Not checked:** the live page has not been tested in a real browser by us, and AWS replies were simulated.

## Day 5: last 200 log lines (2026-12-23)

- Click a server to see the last 200 lines of its log, with a Refresh button.
- Real AWS: sends the fixed command through SSM and waits up to about 15 seconds for the result.
- Demo: runs the same `aws/read-log.sh` on the demo app's log.
- Clear messages for: server offline, no answer, file not found, not a file, symlink, access refused, stack changed or
  deleted, and too many requests.
- If a refresh fails, the lines already on screen stay there.
- Colour codes and control characters are removed. HTML in a log line is shown as text.

**Checked:** 36 API tests, type checks and a production build. The tests include one user trying to read another user's
log. AWS replies were simulated.

The project owner opened the page in a browser and saw the demo log.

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
- [ ] AWS refuses another command and an untagged server (`npm run check:aws`)
- [ ] Changing the log path really removes the old command
- [ ] The read command works through SSM, not only when run directly. Reading a log from our app works too.
- [ ] The EC2 setup script starts the demo app with the real `systemctl`

## Known gaps

- Before going online: HTTPS with `COOKIE_SECURE=true`, email verification, password reset and a signup limit.
- The login limit and recent log lines are kept in memory, so they reset on restart and aren't shared between several API
  servers.
