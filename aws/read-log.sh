#!/bin/sh
# Prints lines from ONE fixed log file: the newest ones, or older ones on request. SSM runs this as root, so:
#  - LOG_PATH is written in when the user creates the document; callers can't change it.
#  - Inode, Offset and Before are the only inputs, and the document allows digits only.
#  - The opened file must really be LOG_PATH. Otherwise anyone who can write to the
#    log folder could swap the log for a symlink to a private file.
#
# Output: one header line, then the log lines.
#   WHATBROKE/1 status=ok inode=<n> start=<byte> next=<byte> skipped=<bytes> rotated=<0|1>
#   WHATBROKE/1 status=not_found|not_a_file|symlink|replaced
# Send inode and next back as Inode and Offset to get the lines that follow.
# Inode 0 means "first read": the last 200 lines.
# For older lines, send inode and start back as Inode and Before: the last 200 lines before that byte.
set -u
LC_ALL=C
export LC_ALL

LOG_PATH='__LOG_PATH__'
INODE='{{ Inode }}'
OFFSET='{{ Offset }}'
BEFORE='{{ Before }}'
MAX_BYTES=20000 # SSM returns at most 24,000 characters
FIRST_LINES=200

fail() {
  echo "WHATBROKE/1 status=$1"
  exit 0
}

[ -e "$LOG_PATH" ] || fail not_found
[ -f "$LOG_PATH" ] || fail not_a_file
exec 3<"$LOG_PATH"
# Checked on the open file, so it can't be swapped between the check and the read.
[ "$(readlink /proc/self/fd/3)" = "$LOG_PATH" ] || fail symlink

set -- $(stat -L -c '%i %s' /proc/self/fd/3)
inode=$1
size=$2

if [ "$BEFORE" != 0 ]; then
  if [ "$inode" != "$INODE" ] || [ "$size" -lt "$BEFORE" ]; then fail replaced; fi
  # Now the same as the first read of a file that ends there.
  size=$BEFORE
  INODE=0
fi

rotated=0
from=0
if [ "$INODE" != 0 ]; then
  if [ "$inode" = "$INODE" ] && [ "$size" -ge "$OFFSET" ]; then
    from=$OFFSET
  else
    rotated=1 # a new file, or the same file was emptied
  fi
fi

# Too far behind: jump to the newest part. Start one byte early, so that dropping
# everything up to the first newline never loses a complete line.
start=$from
jumped=0
if [ $((size - from)) -gt "$MAX_BYTES" ]; then
  start=$((size - MAX_BYTES - 1))
  jumped=1
fi

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
tail -c "+$((start + 1))" <&3 | head -c "$((size - start))" >"$tmp"
length=$(wc -c <"$tmp")

drop=0
if [ "$jumped" = 1 ]; then
  drop=$(head -n 1 "$tmp" | wc -c)
  [ "$drop" -lt "$length" ] || drop=0 # one huge line: show part of it
fi

# Leave an unfinished last line for the next read, unless it alone fills the limit.
# Older lines can only end inside a line that was too long for one read, so there it is kept.
end=$length
if [ "$BEFORE" = 0 ] && [ "$length" -gt 0 ] && [ -n "$(tail -c 1 "$tmp" | tr '\000' x)" ]; then
  end=$((length - $(tail -n 1 "$tmp" | wc -c)))
  if [ "$end" -le "$drop" ]; then
    if [ "$length" -ge "$MAX_BYTES" ]; then end=$length; else end=$drop; fi
  fi
fi

if [ "$INODE" = 0 ]; then
  keep=$(tail -c "+$((drop + 1))" "$tmp" | head -c "$((end - drop))" | tail -n "$FIRST_LINES" | wc -c)
  drop=$((end - keep))
  skipped=0
else
  skipped=$((start + drop - from))
fi

echo "WHATBROKE/1 status=ok inode=$inode start=$((start + drop)) next=$((start + end)) skipped=$skipped rotated=$rotated"
tail -c "+$((drop + 1))" "$tmp" | head -c "$((end - drop))"
