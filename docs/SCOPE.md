# Scope

## The problem

A small team has one or two EC2 servers. When something breaks, someone with the SSH key logs in and reads the log
file. Teammates without the key have to wait, and sharing the key gives them the whole server.

## Who it is for

Developers and small teams who run an app on Linux EC2 that writes its log to a file. Any language works.

## Why not an existing tool?

CloudWatch, Datadog, New Relic, Better Stack, Grafana Loki, SigNoz and Elastic already show logs, and they do much
more than we do. We aim to be the simple choice:

- No SSH key, open port, or agent of ours to install
- Read-only access to one file, removed by deleting one stack
- Set up in minutes
- Later: explain what broke in plain language

## Short term: first version

A user connects AWS, then sees the last 200 lines and new lines of one log file in the browser.

- [x] Accounts
- [x] Limited AWS access through a CloudFormation template
- [x] "Connect AWS" page and server list
- [x] Demo mode, without AWS
- [x] Last 200 lines, with clear error messages
- [x] New lines appear by themselves, with pause and search
- [ ] Security tests on a real AWS account, and a recorded demo

## Medium term: ideas for after the first version

The order may change after real users try the first version.

1. **Failures:** group repeated errors into one problem, with a count and start time
2. **Alerts:** Slack and email, sent straight away and never delayed by AI
3. **More log sources:** several files per server, Docker logs, systemd logs
4. **History:** optionally save logs for a limited time, with size limits
5. **Teams:** invite teammates and choose who can see which server

## Long term: ideas

- **Server health:** CPU, memory and disk
- **AWS costs:** spend by service and unusual jumps. The Cost Explorer API charges $0.01 per request, so cache it.
- **Change history:** what changed in AWS just before a failure, from CloudTrail
- **AI summary:** the likely cause, always with the log lines that support it
- **Other sources:** Lambda, ECS and CloudWatch Logs

The long-term goal is one screen that answers: **what broke, why, and what did it cost?**

## Not in scope

- Running commands on a user's server, or changing anything in their AWS account
- SSH access, or asking for AWS access keys
- Replacing Datadog or CloudWatch for large companies
- Windows servers, for now

## What it costs the user

SSM commands on EC2 should have no extra charge, and we don't use CloudWatch. Normal AWS data transfer still applies.
Any later feature that adds AWS charges must be optional and must say so before it is turned on.

## How we know the first version worked

- New log lines appear within about 5 seconds.
- AWS refuses another command, another file or an untagged server.
- One user can't see another user's servers or logs, proven by a test.
