"""Build the optional C3 developer runtime offline from explicitly downloaded packages."""
import hashlib
from pathlib import Path
import stat
import subprocess
import sys
import tempfile

from packages import HERE, ROOT
from image import build, Cpio


def main():
    dest = ROOT / 'out' / 'mac-isolation-v1'
    dest.mkdir(mode=0o700, parents=True, exist_ok=True)
    if dest.resolve() != dest:
        raise ValueError('Unexpected runtime directory')
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        stage = Path(tmp)
        base, _ = build(Path(sys.argv[1]), stage)
        scripts = Cpio()
        scripts.add('init', (HERE / 'task-init.sh').read_bytes(), stat.S_IFREG | 0o755)
        scripts.add('task', (HERE / 'task.sh').read_bytes())
        with (stage / 'base').open('wb') as image:
            image.write(base)
            image.write(scripts.finish())
        helper = stage / 'helper'
        subprocess.run(['/usr/bin/swiftc', '-target', 'arm64-apple-macos13', '-framework',
                        'Virtualization', 'main.swift', '-o', helper], check=True, cwd=HERE)
        subprocess.run(['/usr/bin/codesign', '--sign', '-', '--entitlements',
                        HERE / 'runner.entitlements', helper], check=True)
        subprocess.run([helper, '--check'], check=True)
        for name in ('helper', 'base', 'Image'):
            path = stage / name
            print(name, hashlib.sha256(path.read_bytes()).hexdigest())
            path.replace(dest / name)


if __name__ == '__main__':
    main()
