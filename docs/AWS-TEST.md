# Testing on real AWS

Follow this once you have an AWS account. Until every box is ticked, don't claim the project works on real AWS.

**Safety:** never share or commit access keys. Do all of this in **one region**, for example Mumbai (`ap-south-1`).

## 1. Protect your bill

- [ ] **Billing → Budgets:** create a small monthly budget with an email alert. It warns you but doesn't stop spending.

## 2. Give our app an identity

- [ ] **IAM → Users:** create the user `whatbroke-app`, without console access.
- [ ] Give it only this inline policy:

```json
{
  "Version": "2012-10-17",
  "Statement": [{ "Effect": "Allow", "Action": "sts:AssumeRole", "Resource": "arn:aws:iam::*:role/*WhatBrokeRole*" }]
}
```

- [ ] Create an access key for it, and put these in `.env`:

```
WHATBROKE_PRINCIPAL_ARN=arn:aws:iam::YOUR_ACCOUNT_ID:user/whatbroke-app
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
```

- [ ] Run `docker compose up -d`

This key is for testing on your own computer. When the app is hosted, prefer an IAM role, which has no permanent key.

## 3. Start two test servers

- [ ] **IAM → Roles:** create a role for EC2 with the policy `AmazonSSMManagedInstanceCore`.
- [ ] Create the setup script on your computer:

```bash
mkdir -p generated && sh demo/build-user-data.sh > generated/ec2-user-data.sh
```

- [ ] **EC2 → Launch instance**, twice, with small free-tier eligible sizes if offered:

| Setting | Server A | Server B |
|---|---|---|
| Image | Amazon Linux 2023 | Amazon Linux 2023 |
| Tag `WhatBroke` | `true` | **no tag** |
| IAM instance profile | the role above | the role above |
| Key pair | none | none |
| Public IP | on | on |
| Inbound rules | none | none |
| User data | paste `generated/ec2-user-data.sh` | empty |

- [ ] Wait until both are **Online** in **Systems Manager → Fleet Manager**.

## 4. Connect

- [ ] In WhatBroke choose **Connect AWS** and follow the steps. **Save the ExternalId**, because step 6 needs it.
- [ ] Use the stack name `whatbroke` and the log path `/var/log/whatbroke-demo/app.log`. AWS asks you to confirm that the
      stack creates an IAM role.
- [ ] Paste the connection code. Only server A should be listed, as online.

## 5. Check the log page

Open **Session Manager** on server A to run the commands.

- [ ] The last lines appear.
- [ ] **Load older** adds lines on top, back to the start of the file. Write down how long one click takes.
- [ ] `curl -X POST localhost:8000/break`: the error appears in about 5 seconds. Write down the real time.
- [ ] `curl -X POST localhost:8000/crash`: the crash and the restart appear.
- [ ] Stop server A: a clear message appears and the old lines stay. Start it again: new lines return.

## 6. Prove that AWS refuses everything else

```bash
docker compose exec api npm run check:aws -w apps/api -- 'CONNECTION_CODE' EXTERNAL_ID SERVER_A_ID SERVER_B_ID
```

- [ ] Every line says `pass`. `AWS ALLOWED THIS` means a security problem: stop and fix it before anything else.

The check changes nothing on the servers. It tries harmless commands that AWS should refuse.

## 7. Check what happens on changes

- [ ] Remove the tag from server A: reading stops with a clear message. Add it back.
- [ ] Update the stack with a different log path, then run step 6 with the **old** code: "Can read the log" must now fail.
- [ ] Create a stack with an older template (`git show a5cc69c:aws/connect-template.json`): the live log works, and Load older
      says that the read command is too old. Update it as shown in the connection's Settings: Load older works.
- [ ] Delete the stack: the log page says that access is gone.

## 8. Answer the open questions

- [ ] **Systems Manager → Run Command → Command history:** are our log lines visible there, and for how long?
- [ ] Leave the log page open for 30 minutes. Does AWS ever say there are too many requests?
- [ ] Look at the bill the next day. Did reading logs cost anything?

Write the answers in [DONE.md](DONE.md) and [PLAN.md](PLAN.md).

## 9. Clean up

- [ ] Terminate both servers and delete the `whatbroke` stack.
- [ ] Delete the access key and remove it from `.env`.
