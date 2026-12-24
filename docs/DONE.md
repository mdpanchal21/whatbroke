# What is done

Newest first. Everything here was checked locally. **Nothing has run on a real AWS account yet.**

## Load older lines in the live log

- "Load older" at the top of the live log adds up to 200 lines at a time, back to the start of the file. New lines keep
  coming, the lines on screen don't move, and search covers the lines that were added.
- The command on the server has one more input, `Before`. It accepts digits only, and still reads only the one fixed file.
- If the file was replaced or emptied meanwhile, the page says so instead of showing lines of another file.
- Connections made before this need one stack update. Until then the live log works as before, and the button says that the
  read command is too old. The steps are in the connection's Settings.
- Updating the stack with the same log path no longer restarts saving, so no saved line is missed or repeated.
- One user can ask for at most 60 pages a minute.

**Checked:** the command was tested on Amazon Linux, Ubuntu and Alpine, also with very long and blank lines. 250 API tests,
116 website tests, linting, type checks and a production build. In Chrome against a simulated AWS, a log of 3,718 lines was
loaded back to its start and was identical to the file. A stack made with the old template was updated the same way.

**Known:** AWS returns at most 24,000 characters per command, so a page has fewer lines when lines are long. The page loads
older lines up to 5,000 lines. Rotated files (`app.log.1`) are not read. Not tried on real AWS.

## Connection settings

- A connection can be renamed.
- When the log path changes, the new connection code can be pasted in Settings. The saved logs and problems stay, and the
  saved log shows where the new file starts.
- A new code is only saved after a real read of the log worked, or when no server is online to test it.
- A code from another AWS account or region is refused, because its servers would leave the saved logs behind.
- Pasting the same code again continues where saving was, so no line is missed.
- Remove is now in Settings. Only an unfinished connection, which has no Settings tab, still shows it at the top.

**Checked:** 242 API tests, 110 website tests, linting, type checks and a production build. The whole change of a log path
was also tried in Chrome against a simulated AWS.

**Known:** lines written to the new file before its first read are not saved. Updating the stack was not tried on real AWS.

## Forgot password and show password

- Every password box has an eye button that shows what was typed.
- "Forgot password?" on the login page emails a link to choose a new password. The link works once, for 30 minutes, and
  only the newest one counts. Only its hash is stored.
- The new password logs out all other devices and logs in this browser.
- The answer is the same for an email without an account, so nobody can find out who uses WhatBroke.
- At most 5 emails an hour can be asked for one address.
- Emails go through the account set in `.env`, always encrypted. Without one, the page says that emails are not set up.
  `npm run check:email` sends a test email.

**Checked:** 237 API tests, 102 website tests, linting, type checks and a production build. The whole flow was also tried in
Chrome with a temporary encrypted mail server.

**Known:** nothing was sent through a real email provider yet. If sending fails, only the API log says so.

## Account settings

- Signup asks for a name. It is shown at the top right, and can be changed in the account settings. Login still uses the
  email, so two users can have the same name.
- The name opens a menu, like in the AWS console: account settings, theme and log out.
- The theme can be light, dark, or the same as the device.
- The account settings show your email, and forms to change the name and the password.
- The current password is needed. After 10 wrong tries in 15 minutes, the user must wait.
- Changing the password logs out all other devices. This browser stays logged in with a new session.
- The email is no longer shown in the top bar.

**Checked:** 224 API tests, 94 website tests, linting, type checks and a production build. The menu, and changing the password
with two logged-in browsers, were also tried in Chrome.

**Known:** accounts made before this have no name until the user adds one, and only see the person icon.

## Problems page

- Errors in saved logs are grouped: the same error on the same server is one problem, with how many times, first and last
  seen, and its stack trace.
- Works for Node.js, Python, Java and Go errors, and for JSON logs. Times, numbers, IDs and line numbers don't matter when
  comparing two errors. The message and the place in the code do.
- "Mark as fixed" moves a problem to the Fixed list. If the error happens again, it opens again with the label "Came back".
- An error that is cut in two by a read is joined and counted once.
- Problems belong to the saved logs: they are deleted together, after 7 days without the error, and above 500 per server.
- The top bar has a menu with Connections and Problems.

**Checked:** 217 API tests, 78 website tests, linting, type checks and a production build. Repeated errors on two servers,
the pages and "Mark as fixed" were also tried in Chrome against a simulated AWS, at desktop and phone size.

**Known:** only errors saved from now on are found, not the lines saved earlier. When a message contains a changing word,
such as a user name, each one becomes its own problem. Other languages are found, but their traces may be cut short.
Lines skipped in a very busy log are not counted. There are no alerts yet.

## Saving logs is chosen while connecting

- The last setup step asks "Save logs?" and explains both answers. Nothing is chosen in advance.
- With yes, saving starts as soon as the connection is finished.
- A finished connection has two tabs, **Servers** and **Settings**. The save logs switch is in Settings.
- The Servers tab shows if saving is on, and warns when a server's log can't be saved.

**Checked:** 173 API tests, 70 website tests, linting, type checks and a production build. The whole flow was also tried in
Chrome against a simulated AWS.

## Saved logs page

- A server page has two tabs. **Live** reads the server, as before. **Saved** shows what is in our database.
- Search, a time filter, and "Load older" for 200 more lines at a time. Errors are marked as in the live log.
- "Delete saved logs" removes everything saved for that server, after a question. Saving goes on if it is turned on.
- Logs that were kept after saving was turned off can still be read.

**Checked:** 171 API tests, 69 website tests, linting, type checks and a production build. Reading, searching, loading older
lines and deleting were also tried in Chrome against a simulated AWS, at desktop and phone size.

**Known:** a search shows only the matching lines, not the lines around them. When a server is deleted in AWS or loses its
tag, its saved lines can't be opened any more, although they stay in the database until they are 7 days old.

## Saving logs in the background

- With "Save logs" on, a worker inside the API saves new lines even when nobody has WhatBroke open.
- A quiet server is read every 30 seconds, and a busy one every 5. After a failure the wait doubles, up to 10 minutes.
- Its state is in the database: it continues after a restart, and two copies of the API never read the same server at once.
- The server list is checked every 5 minutes, so started, stopped and newly tagged servers are noticed.
- The connection page shows when a server was last read, and which servers can't be saved and why.
- Saving pauses for a user who has not logged in for 30 days, and continues after the next login.

**Checked:** 160 API tests, 60 website tests, linting, type checks and a production build. Against a simulated AWS, with no page
open: an error was saved, nothing was repeated or lost over an API restart, and a deleted stack was reported on the page.

**Known:** a log that grows faster than about 4 KB per second is not saved completely, and a note shows what was skipped.
One worker reads at most 10 servers at the same time. How AWS limits this many commands is not tested yet.

## Save logs switch

- One switch per connection, off by default. When it is off, nothing from the log goes in the database.
- When it is on, new lines are saved. Lines from before it was turned on are not copied.
- Turning it off asks: "Do you want to keep your old logs?" Yes keeps them, no deletes them.
- Before saving, text that looks like a password, token, key or email is hidden.
- Saved lines are deleted after 7 days. Above 20 MB per server, the oldest lines go first.
- Removing a connection deletes its saved lines.

**Checked:** 148 API tests, 53 website tests, linting, type checks and a production build. Turning on, saving, cancel, keep and
delete were also tried in Chrome against a simulated AWS.

**Known:** hiding secrets can't catch everything.

## Theme

- A look that is familiar to AWS console users: navy top bar, white boxes, tables and one orange main button.
- Light and dark mode, following the computer's setting or the user's choice.
- Breadcrumbs, and status labels with an icon and a word.
- The footer and the PDF say that WhatBroke is not affiliated with Amazon Web Services.
- [THEME.md](THEME.md) explains the colours, page parts and rules for new pages.

**Checked:** 49 website tests, including text contrast in both modes. The main pages were viewed in Chrome at desktop size, and the
server and log pages also at phone size. There were no browser errors, so the security headers block nothing we need.

## Code quality, folders and security headers

- ESLint and Prettier for the whole project: `npm run lint` and `npm run format`.
- API code is grouped by feature, with routes, services and validation in separate files.
- Security headers on the website and the API. Other sites can't show WhatBroke in a frame.

**Checked:** 113 API tests, 22 website tests, linting, type checks and a production build. The headers were read from the
running site.

**Known:** the website's policy still allows inline scripts, which Next.js needs unless every page gets a one-time code.

## Database moved to Drizzle ORM

- Tables are described in `apps/api/src/database/schema.ts`, and every query uses Drizzle.
- Migrations are generated from that file. They replace the hand-written SQL files, so an older database must be reset.
- The rules that keep each user's data separate are still in the database.
- When a query fails, its values are kept out of the API's logs.
- Commands to generate, show, run and revert migrations. Revert asks first, and deletes the data in what it removes.

**Checked:** 111 API tests, 22 website tests, type checks and a production build. A clean copy of the project also
installed, created its tables in a new database, reverted them, and started. One test fails if the tables and the
migrations don't match. Connecting, live logs and failures were also run against a simulated AWS.

**Known:** `npm audit` reports 4 moderate warnings from `drizzle-kit`, a development tool. They concern a development web
server that we don't use.

## Setup guide and clearer settings errors

- "Download setup guide (PDF)" on the connection page: steps, what we can and can't access, and fixes for common
  problems. The connection's own ExternalId and WhatBrokePrincipalArn are filled in.
- The AWS template has its own button. AWS accepts only the JSON file, so both are needed.
- A wrong setting stops the API with a short message that names the setting, without showing its value.

**Checked:** 108 API tests, 22 website tests, type checks and a production build. Both files were downloaded through the
website, and the PDF pages were checked by eye.

**Not checked:** the guide's steps have not been followed on real AWS.

## Tests reorganised and gaps filled

- API tests are sorted into `api`, `database`, `unit` and `helpers`. Website tests are in `components` and `lib`.
- Every API route is listed in one test, which fails if a new route is added without being listed.
- New tests: broken and oversized requests, demo routes, a save that fails halfway, failed migrations, settings, and the
  website's login, signup and connection forms.
- `npm run test:coverage` fails if API line coverage drops below 95%.

**Checked:** 102 API tests and 22 website tests. API line coverage is 99.7%, not counting the two files that only start
the program.

**Not covered by automatic tests:** real AWS, and whole pages in a real browser.

## Ready for real AWS, not finished

- The API can receive AWS credentials through `.env`.
- `npm run check:aws` tries the one thing we may do and six things AWS must refuse.
- Step-by-step guide: [AWS-TEST.md](AWS-TEST.md).

**Checked:** 54 API tests. The check script is tested against a simulated role, including one test for each hole it must
notice. The demo app's setup script ran on an Amazon Linux image, and the real log command read its errors and crash.
The same was checked locally with a small Python app, which isn't in this repository. It also kept reading after that
app replaced its log file.

**Not done:** everything on a real AWS account, and the recorded demo.

## Live updates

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

The project owner then tested accounts, the demo, live logs, failures and privacy by hand in a browser, and all worked.

**Not checked:** AWS replies were simulated.

## Last 200 log lines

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

## Accounts and "Connect AWS"

- Signup, login and logout. Passwords use scrypt; sessions last 7 days and only their hashes are stored.
- 10 failed logins for one email block that email for 15 minutes.
- "Connect AWS" page with the template, the values to enter, and a connection code check.
- Server list with online and offline status, and a button to check again.
- Demo mode, which shows the sample app as a pretend server.
- The planned `log_sources` table was removed, because each connection has one log path and stores it itself.

**Checked:** 25 API tests, type checks, a production build, and a click-through of the whole site in Chrome,
including a phone-sized screen and dark mode. AWS replies were simulated.

## AWS access template

- CloudFormation template that creates the fixed read command and the limited role.
- One output, `ConnectionCode`, to paste into the app.
- Hidden folders such as `~/.pm2/logs/` are allowed in log paths.

**Checked:** 9 template tests, and `cfn-lint` found no problems.

## Log command and demo app

- `aws/read-log.sh`: last 200 lines first, then only new lines. Handles replaced files, emptied files, unfinished
  lines, very long lines and falling behind. Refuses symlinks.
- Demo app with buttons to place an order, cause an error and crash.
- EC2 setup script that installs the demo app on Amazon Linux 2023.

**Checked:** 19 checks each on Amazon Linux 2023 and Ubuntu 24.04 images. The generated setup script and command also
ran together on an Amazon Linux image, with `systemctl` faked.

## Project base

- Next.js web app, Express API and PostgreSQL, all running in Docker.
- Database migrations, and database rules that stop one user's server being linked to another user's connection.

## Still to prove on real AWS

- [ ] The template creates the stack, and the role works from our app
- [ ] AWS refuses another command and an untagged server (`npm run check:aws`)
- [ ] Changing the log path really removes the old command
- [ ] The read command works through SSM, not only when run directly. Reading a log from our app works too.
- [ ] The EC2 setup script starts the demo app with the real `systemctl`

## Known gaps

- Before going online: HTTPS with `COOKIE_SECURE=true`, email verification and a signup limit.
- The login limit and recent log lines are kept in memory, so they reset on restart and aren't shared between several API
  servers.
