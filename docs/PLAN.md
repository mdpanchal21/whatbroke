# Overall project plan

What we are building is in [SCOPE.md](SCOPE.md). This file covers how, and what can go wrong.
Mark an edge case as done only when a test proves it.

## Remaining week 1 work

### Day 5: show the last 200 lines

- Add "read log" to the `Gateway` interface, for both AWS and the demo.
- AWS: send the command, wait for its result, then read the header line and the log lines.
- Demo: run the same `aws/read-log.sh` on the demo log, so both use the same rules.
- New API route that checks the server belongs to the logged-in user.
- Log page, opened by clicking a server.

**Done when:** the demo shows real lines, and each problem below has its own clear message.

### Day 6: live updates

- Ask for new lines every 3 seconds, only while the page is open and visible.
- Pause and resume, search in the loaded lines, highlight errors.
- Share one read between people watching the same server.

**Done when:** a new demo line shows within about 5 seconds, and nothing is lost or repeated in normal use.

### Day 7: prove it

- Test on a real AWS account, including everything AWS must refuse.
- Repeat with a Python app.
- Record a demo.

**Needs:** an AWS account with a budget alert, and AWS credentials for the `api` container.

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
- [ ] Log text that looks like HTML is shown as text, never run in the browser
- [ ] Colour codes and invalid characters don't break the page

Known limits:

- Lines written to the old file just before it is rotated can be missed, if we hadn't read them yet.
- If a file is emptied and grows past our last position between two reads, we can't tell and will miss lines.
- Log paths may use only letters, numbers, dots, dashes and underscores. A path that goes through a symlink is refused.

### Server

- [x] Offline servers are shown as offline
- [x] A server that is deleted or loses its tag disappears after the next check
- [ ] It goes offline while someone is watching
- [ ] The command never finishes: stop waiting and say so
- [ ] SSM has no result yet just after sending: wait and retry
- [ ] The server has no SSM agent, no role or no internet, so it never appears: explain how to fix it

### AWS account

- [x] Wrong, incomplete or changed connection code
- [x] AWS refuses the role, or our app has no AWS credentials
- [x] More than one page of servers
- [x] AWS fails during a check: keep the old list and show "Check failed"
- [ ] The user deletes the stack while connected: explain that access was removed
- [ ] AWS says we are sending too many requests: slow down
- [ ] The user changes the log path: they must paste the new connection code. The connected page has no form for it yet.

### Security

- [x] A user opens or changes another user's connection
- [x] A user pastes another customer's role: the external ID won't match
- [x] Shell characters in the log path or in the command inputs
- [x] Password guessing on one email
- [x] A copied login cookie is used after logout
- [ ] A user reads another user's log
- [ ] AWS itself refuses other commands and untagged servers
- [ ] Secrets inside log lines. Decide whether to hide common patterns, and warn users that viewers can see them.
- [ ] SSM may keep each command's output in the user's AWS account for a while, so log lines could be visible in its
      command history. Confirm this on day 7 and tell users.

### Live view

- [ ] The tab is hidden, the laptop sleeps or the network drops: stop, then catch up
- [ ] The user is logged out while watching
- [ ] Many viewers or many tabs: don't multiply AWS requests
- [ ] The page stays open all day: keep only the latest lines in memory
- [ ] The user scrolls up to read: don't jump back to the bottom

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
