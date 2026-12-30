#!/bin/sh
# PID 1. Only the supervisor writes to the serial port. No paths become shell code.
set -e
B=/bin/busybox
$B mount -t devtmpfs devtmpfs /dev
exec >/dev/hvc0 2>&1 </dev/null
$B chmod 600 /dev/hvc0 /dev/console
$B mount -t proc proc /proc
$B mount -t sysfs sysfs /sys
$B mount -t tmpfs -o size=256m,mode=1777 tmpfs /tmp
$B mount --bind /work /work
$B mount -o remount,bind,ro /work
cd /work
$B mkfifo /output
echo MC_READY
# Encode the test stream separately so it cannot impersonate the supervisor's control lines.
$B base64 </output &
reader=$!
set +e
$B su -s /bin/sh tester -c 'exec /bin/busybox env -i HOME=/tmp TMPDIR=/tmp PATH=/usr/bin:/bin /bin/sh /task' >/output 2>&1
code=$?
wait "$reader" || exit 1
echo
echo MC_EXIT:$code
$B poweroff -f
