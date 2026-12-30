"""Explicit setup step. Fetch only pinned, integrity-checked archives; never run installers."""
import base64
import concurrent.futures
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.parse import urlparse

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def runtime_deps():
    raw = (ROOT / 'package-lock.json').read_bytes()
    if hashlib.sha256(raw).hexdigest() != '7a87bda4a8b27b68a84da3ed8dbad6e8a1da9c24cc8c441aa740c757502b6cee':
        raise ValueError('Lab dependency lock changed. Review before updating the lab.')
    lock = json.loads(raw)['packages']
    result = {}
    def visit(key):
        if key in result:
            return
        item = lock[key]
        result[key] = item
        for name in item.get('dependencies', {}):
            prefix = key
            while True:
                child = (prefix + '/' if prefix else '') + 'node_modules/' + name
                if child in lock:
                    visit(child)
                    break
                if not prefix:
                    raise ValueError('Missing dependency ' + name)
                prefix = prefix.rpartition('node_modules/')[0].rstrip('/')
    for package in ('vitest', '@esbuild/linux-arm64', '@rollup/rollup-linux-arm64-musl'):
        visit('node_modules/' + package)
    return result


def archives():
    for key, item in runtime_deps().items():
        algo, encoded = item['integrity'].split('-', 1)
        if algo != 'sha512' or '..' in Path(key).parts:
            raise ValueError('Invalid dependency')
        digest = base64.b64decode(encoded).hex()
        url = 'https://registry.npmjs.org' + urlparse(item['resolved']).path
        yield key, url, algo, digest
    for line in (HERE / 'alpine.sha256').read_text().splitlines():
        digest, name = line.split()
        yield name, 'https://dl-cdn.alpinelinux.org/alpine/v3.22/main/aarch64/' + name, 'sha256', digest


def verified(cache, item, download=False):
    name, url, algo, digest = item
    path = cache / digest
    if not path.exists() and download:
        with tempfile.NamedTemporaryFile(dir=cache, delete=False) as f:
            tmp = Path(f.name)
        try:
            subprocess.run(['/usr/bin/curl', '-q', '--proto', '=https', '--proto-redir', '=https', '--fail',
                            '--silent', '--show-error', '--location', '--max-time', '300',
                            '--retry', '2', '-o', str(tmp), url], check=True)
            if hashlib.new(algo, tmp.read_bytes()).hexdigest() != digest:
                raise ValueError('Integrity mismatch: ' + name)
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
    if path.is_symlink() or not path.is_file() or hashlib.new(algo, path.read_bytes()).hexdigest() != digest:
        raise ValueError('Missing or changed package: ' + name)
    return path


if __name__ == '__main__':
    cache = Path(sys.argv[1])
    cache.mkdir(mode=0o700, exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        for p in pool.map(lambda item: verified(cache, item, True), archives()):
            print(p.name[:12], p.stat().st_size, flush=True)
