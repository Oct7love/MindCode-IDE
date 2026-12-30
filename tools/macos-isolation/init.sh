#!/bin/sh
set -e
B=/bin/busybox
$B mount -t devtmpfs devtmpfs /dev
exec >/dev/hvc0 2>&1 </dev/null
echo MC_READY
$B mount -t proc proc /proc
$B mount -t sysfs sysfs /sys
$B mount -t tmpfs -o size=256m,mode=1777 tmpfs /tmp
$B mount --bind /work /work
$B mount -o remount,bind,ro /work
cd /work
set +e
$B su -s /bin/sh tester -c 'exec /bin/busybox env -i HOME=/tmp TMPDIR=/tmp PATH=/usr/bin:/bin /usr/bin/node @TASK@'
echo MC_RESULT:$?
$B poweroff -f
