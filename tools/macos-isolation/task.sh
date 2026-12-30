#!/bin/sh
set -e
read -r test </target
case "$test" in
  *.test.mjs|*.test.cjs|*.test.js)
    exec /usr/bin/node --test --test-reporter=tap "./$test";;
  *.test.ts)
    exec /usr/bin/node /node_modules/vitest/vitest.mjs run "./$test" --environment node --maxWorkers 1 --minWorkers 1 --no-cache --reporter=json;;
  *) exit 2;;
esac
