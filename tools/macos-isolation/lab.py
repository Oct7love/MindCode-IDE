"""Offline lab. Run only the included fixtures. No general command or project argument."""
import argparse
import fcntl
import json
import math
import os
import hashlib
import plistlib
from pathlib import Path
import platform
import re
import selectors
import socket
import statistics
import subprocess
import shutil
import tempfile
import time

from image import build, inputs, overlay
from packages import HERE

VITEST = ('/node_modules/vitest/vitest.mjs run src/test/unit/utils/lineDiff.test.ts '
          '--environment node --maxWorkers 1 --minWorkers 1 --no-cache --reporter=json')
STALL = b"""
import { spawn } from 'node:child_process'
const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},500)'])
child.on('spawn', () => console.log('CHILD_RUNNING'))
setInterval(()=>{},500)
"""
LIMIT = 1024**2


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


def run(helper, folder, name, task, files, base):
    start = time.monotonic()
    ram = folder / 'ram'
    with ram.open('wb') as out:
        out.write(base)
        out.write(overlay(files, task))
    boot = time.monotonic()
    env = dict(PATH='/usr/bin:/bin', MC_FAKE_SECRET='fixture', SSH_AUTH_SOCK='/fake',
               HTTP_PROXY='http://127.0.0.1:1', NPM_TOKEN='fixture')
    helper_proc = subprocess.Popen([helper, folder / 'Image', ram], env=env,
                                   stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                   stderr=subprocess.PIPE)
    ready = stopped = result = reason = child_at = node = None
    deadline = boot + 20
    received = b''
    events = b''
    try:
        with selectors.DefaultSelector() as streams:
            for pipe in (helper_proc.stdout, helper_proc.stderr):
                streams.register(pipe, selectors.EVENT_READ)
            while streams.get_map():
                for key, _ in streams.select(0.025):
                    data = os.read(key.fd, 16384)
                    if not data:
                        streams.unregister(key.fd)
                    elif key.fileobj == helper_proc.stderr:
                        events += data
                    elif not stopped:
                        if len(data) + len(received) > LIMIT:
                            reason = 'output'
                        received += data[:LIMIT-len(received)]
                now = time.monotonic()
                if ready is None and b'MC_READY' in received:
                    ready = now
                    deadline = now + 60
                if node is None and b'NODE_READY' in received:
                    node = now
                if child_at is None and b"CHILD_RUNNING" in received:
                    child_at = now
                    if name == "timeout":
                        deadline = min(deadline, now + 1)
                if result is None and b'MC_RESULT:' in received:
                    result = now
                if name == 'cancel' and b'CHILD_RUNNING' in received:
                    reason = 'cancel'
                if now >= deadline:
                    check(not stopped, 'Unknown VM stop status')
                    reason = 'timeout'
                if reason and not stopped:
                    stopped = now
                    helper_proc.terminate()
                    deadline = now + 7
        rc = helper_proc.wait(timeout=2)
    finally:
        if helper_proc.poll() is None:
            helper_proc.terminate()
            try:
                helper_proc.wait(timeout=7)
            except subprocess.TimeoutExpired:
                helper_proc.kill()
                helper_proc.wait()
        ram.unlink()
    end = time.monotonic()
    output = received.decode(errors='replace').replace('\r', '')
    log = events.decode(errors='replace')
    check(rc == 0 and ready and 'STOPPED ' in log, log + output[:500])
    stats = dict(case=name, bytes=len(received), ready_ms=round((ready-boot)*1000, 2),
                 total_ms=round((end-start)*1000, 2),
                 cleanup_ms=round((end-(stopped or result or end))*1000, 2),
                 stop=log.split('STOPPED ')[-1].strip())
    if name in ('cancel', 'timeout', 'output'):
        check(reason == name and 'STOPPING' in log and stats['stop'] in ('forced', 'cancelled')
              and (name == 'output' or 'CHILD_RUNNING' in output), log)
    else:
        code = re.findall(r'MC_RESULT:(\d+)', output)
        check(not stopped and len(code) == 1 and stats['stop'] == 'guest', log + output[:500])
        stats['exit'] = int(code[0])
        if name == 'boundary':
            check(node and code == ['0'] and '# pass 1' in output, output[:1300])
            stats['node_ms'] = round((node-boot)*1000, 2)
            stats['guest'] = re.search('BOUNDARY (.*)', output)[1]
        elif name == 'vitest':
            report = json.JSONDecoder().raw_decode(output[output.index('{"num'):])[0]
            check(code == ['0'] and report['success'] and
                  report['numPassedTests'] == report['numTotalTests'] == 10, output[:400])
        else:
            check(code == ['1'], 'Unexpected negative control result')
            if name == 'assertion':
                check('ERR_ASSERTION' in output, 'Expected assertion failure')
            elif name == 'missing':
                check('lineDiff' in output and 'numPassedTests":0' in output, 'Missing import not detected')
            elif name == 'empty':
                check('No test files' in output or 'numTotalTests":0' in output, 'Unexpected empty result')
    print(json.dumps(stats), flush=True)
    return stats


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    parser.add_argument('helper', type=Path)
    parser.add_argument('--helper-sha256', required=True, help='Hash recorded at local build time')
    parser.add_argument('--runs', type=int, default=20)
    args = parser.parse_args()
    check(platform.system() == 'Darwin' and platform.machine() == 'arm64'
          and 1 <= args.runs <= 100, 'Needs an arm64 Mac and 1-100 runs')
    helper = args.helper.resolve(strict=True)
    check(hashlib.sha256(helper.read_bytes()).hexdigest() == args.helper_sha256, 'Helper changed')
    subprocess.run(['/usr/bin/codesign', '--verify', '--strict', helper], check=True)
    entitlement = subprocess.check_output(['/usr/bin/codesign', '-d', '--entitlements', '-', '--xml', helper])
    check(plistlib.loads(entitlement) == {'com.apple.security.virtualization': True}, 'Unexpected entitlement')
    check(shutil.disk_usage('/tmp').free >= 300 * 1024**2, 'Not enough temporary space')
    with HERE.joinpath('lab.py').open() as lock, socket.socket() as listener, \
            tempfile.TemporaryDirectory(prefix='mc-vz-', dir='/tmp') as tmp:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        start = time.monotonic()
        directory = Path(tmp)
        files = inputs()
        base, size = build(args.cache, directory)
        print(json.dumps(dict(cache_bytes=size, base_bytes=len(base),
                              kernel_bytes=(directory / 'Image').stat().st_size,
                              helper_bytes=helper.stat().st_size,
                              prepare_ms=round((time.monotonic()-start)*1000),
                              input_bytes=sum(map(len, files.values())))), flush=True)
        listener.bind(('127.0.0.1', 0))
        listener.listen()
        with socket.create_connection(listener.getsockname()), listener.accept()[0]:
            pass
        marker = directory / 'host-only'
        marker.write_text('host sentinel')
        sample = dict(port=listener.getsockname()[1], marker=str(marker))
        fixture = {'boundary.mjs': (HERE / 'boundary.mjs').read_bytes(),
                   'sample.json': json.dumps(sample).encode()}
        def trial(name, task, selection):
            return run(helper, directory, name, task, selection, base)
        runs = [trial('boundary', '--test --test-reporter=tap boundary.mjs', fixture) for _ in range(args.runs)]
        trial('vitest', VITEST, files)
        trial('assertion', '--test --test-reporter=tap case.mjs', {'case.mjs': b"import assert from 'node:assert';assert.fail()"})
        trial('empty', VITEST, {})
        trial('missing', VITEST, {k: v for k, v in files.items() if k != 'src/shared/lineDiff.ts'})
        for name in ('cancel', 'timeout'):
            trial(name, 'case.mjs', {'case.mjs': STALL})
        trial('output', 'case.mjs', {'case.mjs': b"setInterval(()=>console.log('x'.repeat(65536)),1)"})
        check(files == inputs() and marker.read_text() == 'host sentinel', 'Host change')
        listener.setblocking(False)
        try:
            listener.accept()[0].close()
            raise RuntimeError('Unexpected host connection')
        except BlockingIOError:
            pass
    check(not directory.exists(), 'Temporary directory retained')
    for field in ('ready_ms', 'node_ms', 'total_ms', 'cleanup_ms'):
        seq = sorted(r[field] for r in runs)
        print(field, 'median/p95/max', round(statistics.median(seq), 2), seq[math.ceil(.95*len(seq))-1], max(seq))
    print('PASS: no host connections, inputs unchanged, temporary directory removed')


if __name__ == '__main__':
    main()
