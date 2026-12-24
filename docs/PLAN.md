# Overall project plan

What we are building is in [SCOPE.md](SCOPE.md). This file covers how, and what can go wrong.
Mark an edge case as done only when a test proves it.

## Remaining work on the first version

- [x] Let the API receive AWS credentials
- [x] A script that checks what AWS allows and refuses
- [ ] Follow [AWS-TEST.md](AWS-TEST.md) on a real AWS account
- [ ] Record a demo

**Waiting for:** an AWS account.

## Backlog

Ideas we agreed to keep for later. Nothing here is started.

### 1. Replace short polling with SSE and a smart reader

Today the browser asks our API every 3 seconds, and the API asks AWS at most every 2.5 seconds per server. That is fine
for now. The user must not have to change anything in AWS for this.

- **Browser to API:** one open connection (Server-Sent Events) instead of a request every 3 seconds.
- **API to AWS:** read every few seconds while the log is busy, and slow down to every 10 seconds while it is quiet.
- **Keep:** the shared reader, positions, pause and recovery in `log-streams.ts`. Keep polling as a backup.
- **Check:** the user is still logged in while the connection is open, and that the chosen host allows long connections.
- **Cost:** after a quiet period, the first new line can be up to about 10 seconds late.
- **Do it when:** the real AWS test shows we are near AWS limits, or about 100 people watch at once.

SSM can't tell us that a log changed, so the API must keep asking AWS. Streaming through SSM Session Manager would avoid
that, but it needs new AWS permissions and must be as limited as today's command.

### 2. Smaller items

- Run the tests on GitHub for every pull request, then require them before merging
- Choose free hosting. Then add a production start command, HTTPS cookies, a signup limit and email verification.

## Edge cases

`[x]` handled and tested locally. `[ ]` still to do.

### Log file

- [x] The file doesn't exist, is a folder, or is empty
- [x] The file is swapped for a symlink to a private file
- [x] The file is replaced (rotated) or emptied in place
- [x] The last line is only half written
- [x] One line is longer than the limit
- [x] The log grows faster than we read: jump to the newest lines and report how much was skipped
- [x] Log text that looks like shell commands is never run
- [x] Log text that looks like HTML is shown as text, never run in the browser
- [x] Colour codes and control characters are removed

Known limits:

- Lines written to the old file just before it is rotated can be missed, if we hadn't read them yet.
- If a file is emptied and grows past our last position between two reads, we can't tell and will miss lines.
- Log paths may use only letters, numbers, dots, dashes and underscores. A path that goes through a symlink is refused.

### Server

- [x] Offline servers are shown as offline
- [x] A server that is deleted or loses its tag disappears after the next check
- [x] It goes offline while someone is watching: keep the lines and keep trying
- [x] The command never finishes: stop waiting and say so
- [x] SSM has no result yet just after sending: wait and retry
- [ ] The server has no SSM agent, no role or no internet, so it never appears: explain how to fix it

### AWS account

- [x] Wrong, incomplete or changed connection code
- [x] AWS refuses the role, or our app has no AWS credentials
- [x] More than one page of servers
- [x] AWS fails during a check: keep the old list and show "Check failed"
- [x] The user deletes the stack while connected: explain that access was removed
- [x] AWS says we are sending too many requests: tell the user
- [x] Slow down by ourselves when AWS says that
- [x] The user changes the log path: they paste the new connection code in the connection's settings

### Security

- [x] A user opens or changes another user's connection
- [x] A user pastes another customer's role: the external ID won't match
- [x] Shell characters in the log path or in the command inputs
- [x] Password guessing on one email
- [x] A copied login cookie is used after logout
- [x] A user reads another user's log
- [ ] AWS itself refuses other commands and untagged servers
- [x] Secrets inside saved log lines: hide common patterns, and tell users it can't catch everything
- [ ] Secrets in the live view are still shown as they are
- [ ] SSM may keep each command's output in the user's AWS account for a while, so log lines could be visible in its
      command history. Confirm this on real AWS and tell users.

### Live view

- [x] The tab is hidden or the network drops: stop, then catch up
- [x] The user is logged out while watching
- [x] Many tabs: don't multiply AWS requests
- [x] The page stays open all day: keep only the latest 10,000 lines
- [x] The user scrolls up to read: don't jump back to the bottom
- [x] Older lines are loaded while new ones arrive: no gap, no repeat, and the lines on screen don't move
- [x] The file is replaced or emptied while the user goes back: say so, never show lines of another file as older ones
- [x] The stack was made before older lines existed: live updates still work, and the button says what to do

Known limits:

- After more than 10 minutes away, or an API restart, the page starts again from the last 200 lines.
- Older lines can be loaded up to 5,000 lines on the page. Rotated files, such as `app.log.1`, are not read.
- Each API server has its own memory. With several API servers, each would read the log separately.

## Later stages

Each stage starts only when the one before works for real users. Details are in [SCOPE.md](SCOPE.md).

| Stage | Build | Main risks |
|---|---|---|
| 2. Failures and alerts | Background checks, error grouping, Slack and email | Repeated alerts; one problem split into many; alerts lost on a crash |
| 3. More sources | Several files, Docker, systemd | Each new command needs the same strict limits |
| 4. History | Saved logs, search, automatic deletion | Storage cost; private data; very noisy apps |
| 5. Teams | Invites and roles | Someone keeps access after leaving |
| 6. Costs, changes, AI | Cost Explorer, CloudTrail, summaries | AWS and AI charges; wrong answers; instructions hidden in log lines that try to trick the AI |

## Open questions

1. When will an AWS account be available for testing?
2. Is a delay of a few seconds good enough for users, or is true streaming needed?
3. Where will the app be hosted, and what AWS identity will it use there?
4. Is 3 seconds between reads acceptable to AWS limits with many users?
