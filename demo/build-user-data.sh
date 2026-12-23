#!/bin/sh
# Prints a setup script to paste into EC2 "User data" (Amazon Linux 2023).
set -eu
cd "$(dirname "$0")/node-app"
cat <<'HEAD'
#!/bin/bash
set -euxo pipefail
dnf install -y nodejs
id demo >/dev/null 2>&1 || useradd --system --shell /sbin/nologin demo
install -d /opt/whatbroke-demo
install -d -o demo -g demo /var/log/whatbroke-demo
HEAD
for f in package.json server.js; do
  printf "cat > /opt/whatbroke-demo/%s <<'WHATBROKE_EOF'\n" "$f"
  cat "$f"
  echo WHATBROKE_EOF
done
cat <<'TAIL'
cat > /etc/systemd/system/whatbroke-demo.service <<'WHATBROKE_EOF'
[Unit]
Description=WhatBroke demo app
[Service]
User=demo
ExecStart=/usr/bin/node /opt/whatbroke-demo/server.js
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
WHATBROKE_EOF
systemctl daemon-reload
systemctl enable --now whatbroke-demo
TAIL
