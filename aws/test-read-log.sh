#!/bin/sh
# Tests read-log.sh inside a real Linux image. See README for the command.
set -u
here=$(cd "$(dirname "$0")" && pwd)
dir=/var/log/lvtest
log=$dir/app.log
failed=0
mkdir -p $dir

read_log() { # inode offset before
  sed "s#__LOG_PATH__#$log#; s#{{ Inode }}#$1#; s#{{ Offset }}#$2#; s#{{ Before }}#${3:-0}#" "$here/read-log.sh" >/tmp/r.sh
  sh /tmp/r.sh >/tmp/out 2>/tmp/err
  head -n 1 /tmp/out >/tmp/head
  tail -n +2 /tmp/out >/tmp/body
}
get() { sed "s/.* $1=\([^ ]*\).*/\1/" /tmp/head; }
check() { # name actual expected
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got [$2] expected [$3]"; cat /tmp/head /tmp/err; failed=1; fi
}
fresh() { rm -rf $log; }
# Reads the newest lines, then older ones until the start of the file. All parts together must be the file again.
read_all() {
  read_log 0 0
  cp /tmp/body /tmp/all
  pages=1
  while [ "$(get start)" -gt 0 ] && [ $pages -lt 100 ]; do
    [ $(wc -c </tmp/out) -lt 24000 ] || echo "too big for SSM"
    read_log "$(get inode)" 0 "$(get start)"
    [ "$(get status)" = ok ] || break
    cat /tmp/body /tmp/all >/tmp/joined
    mv /tmp/joined /tmp/all
    pages=$((pages + 1))
  done
  [ "$(cksum </tmp/all)" = "$(cksum <$log)" ] && echo "same, $pages reads" || echo different
}

fresh; read_log 0 0
check "missing file" "$(get status)" not_found
mkdir $log; read_log 0 0
check "folder" "$(get status)" not_a_file
fresh; ln -s /etc/shadow $log; read_log 0 0
check "symlink to a private file" "$(get status)" symlink
check "symlink leaks nothing" "$(wc -c </tmp/body)" 0

fresh; : >$log; read_log 0 0
check "empty file" "$(get status) $(get next)" "ok 0"

fresh; seq 1 500 >$log; read_log 0 0
check "first read: 200 lines" "$(wc -l </tmp/body)" 200
check "first read: newest lines" "$(head -n1 /tmp/body)-$(tail -n1 /tmp/body)" 301-500
i=$(get inode); n=$(get next)
read_log $i $n
check "nothing new" "$(wc -c </tmp/body) $(get next)" "0 $n"
echo "new line" >>$log; printf 'half' >>$log; read_log $i $n
check "holds back unfinished line" "$(cat /tmp/body)" "new line"
echo " done" >>$log; read_log $i $(get next)
check "then sends it whole" "$(cat /tmp/body)" "half done"

n=$(get next); awk 'BEGIN{for(i=1;i<=3000;i++)printf "line %06d\n",i}' >>$log; read_log $i $n
check "far behind: ends at newest" "$(tail -n1 /tmp/body)" "line 003000"
check "far behind: whole lines only" "$(grep -vc '^line [0-9]\{6\}$' /tmp/body)" 0
check "far behind: skipped is exact" "$(($(get skipped) + $(wc -c </tmp/body)))" 36000
check "stays under SSM limit" "$([ $(wc -c </tmp/out) -lt 24000 ] && echo yes)" yes

n=$(get next); echo "after empty" >$log; read_log $i $n
check "file emptied in place" "$(get rotated) $(cat /tmp/body)" "1 after empty"
n=$(get next); mv $log $log.1; awk 'BEGIN{for(i=0;i<9;i++)print "new file"}' >$log; read_log $i $n
check "file replaced" "$(get rotated) $(wc -l </tmp/body)" "1 9"

fresh; head -c 50000 /dev/zero | tr '\0' x >$log; read_log 0 0
check "one huge line makes progress" "$(get next)" 50000
fresh; echo 'नमस्ते $(id) `id` {"a":"b"}' >$log; read_log 0 0
check "text is never executed or changed" "$(cat /tmp/body)" 'नमस्ते $(id) `id` {"a":"b"}'

fresh; seq 1 1000 >$log; read_log 0 0; i=$(get inode); read_log $i 0 $(get start)
check "older: the 200 lines before" "$(head -n1 /tmp/body)-$(tail -n1 /tmp/body)" 601-800
echo "written meanwhile" >>$log; read_log $i 0 $(get start)
check "older: new lines change nothing" "$(head -n1 /tmp/body)-$(tail -n1 /tmp/body)" 401-600
check "older: back to the start of the file" "$(read_all)" "same, 6 reads"
fresh; awk 'BEGIN{for(i=1;i<=3000;i++)printf "%d %0*d\n\n",i,i%700,i}' >$log
check "older: long and blank lines" "$(read_all | cut -d, -f1)" same
fresh; { seq 1 300; head -c 70000 /dev/zero | tr '\0' x; echo; seq 1 300; } >$log
check "older: through one huge line" "$(read_all | cut -d, -f1)" same
fresh; { echo first; head -c 30000 /dev/zero | tr '\0' x; } >$log
check "older: huge unfinished line" "$(read_all | cut -d, -f1)" same
fresh; seq 1 1000 >$log; read_log 0 0; i=$(get inode); n=$(get start); echo short >$log; read_log $i 0 $n
check "older: file emptied" "$(get status) $(wc -c </tmp/body)" "replaced 0"
mv $log $log.1; seq 1 1000 >$log; read_log $i 0 $n
check "older: file replaced" "$(get status) $(wc -c </tmp/body)" "replaced 0"
rm -f $log; ln -s /etc/shadow $log; read_log $(stat -L -c %i /etc/shadow) 0 5
check "older: symlink to a private file" "$(get status) $(wc -c </tmp/body)" "symlink 0"
check "no temp files left" "$(ls /tmp/tmp.* 2>/dev/null | wc -l)" 0
exit $failed
