"""Fixed C2 lab inputs only. Never extract package files onto the host."""
import hashlib
import os
import stat
import struct
import tarfile
import zlib

from packages import HERE, ROOT, archives, verified


class Cpio:
    def __init__(self):
        self.buf = bytearray()
        self.names = set()

    def add(self, name, data=b'', mode=stat.S_IFREG | 0o644, device=(0, 0)):
        if name.startswith('/') or '..' in name.split('/') or not name:
            raise ValueError(name)
        parent = name.rpartition('/')[0]
        if parent and parent not in self.names:
            self.add(parent, mode=stat.S_IFDIR | 0o755)
        if name in self.names:
            raise ValueError('Duplicate entry ' + name)
        self.names.add(name)
        label = name.encode() + b'\0'
        fields = (len(self.names), mode, 0, 0, 1, 0, len(data), 0, 0, *device, len(label), 0)
        self.buf.extend(b'070701' + b''.join(b'%08x' % v for v in fields) + label)
        self.buf.extend(bytes(-len(self.buf) % 4))
        self.buf.extend(data)
        self.buf.extend(bytes(-len(self.buf) % 4))

    def finish(self):
        self.add('TRAILER!!!', mode=0)
        return self.buf


def build(cache, directory):
    base = Cpio()
    for folder in ('dev', 'proc', 'sys', 'tmp', 'work', 'etc'):
        base.add(folder, mode=stat.S_IFDIR | 0o755)
    base.add('dev/console', mode=stat.S_IFCHR | 0o600, device=(5, 1))
    base.add('bin/sh', b'busybox', stat.S_IFLNK | 0o777)
    base.add('etc/passwd', b'root:x:0:0::/:/bin/sh\ntester:x:1000:1000::/tmp:/bin/sh\n')
    base.add('etc/group', b'root:x:0:\ntester:x:1000:\n')
    base.add('etc/hosts', b'127.0.0.1 localhost\n')
    size = 0
    for item in archives():
        key = item[0]
        path = verified(cache, item)
        size += path.stat().st_size
        with tarfile.open(path, 'r:gz', ignore_zeros=True) as tar:
            for member in tar:
                name = member.name
                if name == 'boot/vmlinuz-virt':
                    buf = tar.extractfile(member).read()
                    start, length = struct.unpack_from('<II', buf, 8)
                    image = zlib.decompress(buf[start:start+length], 31)
                    if image[56:60] != b'ARM\x64':
                        raise ValueError('Bad kernel')
                    (directory / 'Image').write_bytes(image)
                    break
                if key.startswith('node_modules/'):
                    if not member.isfile():
                        continue
                    name = key + '/' + name.split('/', 1)[1]
                elif not (name in ('bin/busybox', 'usr/bin/node') or
                          (name.startswith(('lib/', 'usr/lib/')) and '.so' in name) or
                          name.endswith('.dat')):
                    continue
                if member.issym():
                    base.add(name, member.linkname.encode(), stat.S_IFLNK | 0o777)
                elif member.isfile():
                    base.add(name, tar.extractfile(member).read(),
                             stat.S_IFREG | (0o755 if member.mode & 0o111 else 0o644))
    return base.finish(), size


def inputs():
    files = {}
    for line in (HERE / 'inputs.sha256').read_text().splitlines():
        digest, name = line.split()
        path = ROOT / name
        if path.resolve() != path or not path.is_file() or not name.startswith('src/') or any(
                p.startswith('.') for p in name.split('/')):
            raise ValueError(name)
        with path.open('rb') as f:
            meta = os.fstat(f.fileno())
            if not stat.S_ISREG(meta.st_mode) or meta.st_nlink != 1 or meta.st_uid != os.getuid():
                raise ValueError(name)
            data = f.read(10 * 1024**2 + 1)
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError('Changed input ' + name)
        files[name] = data
    if len(files) != 3 or sum(map(len, files.values())) > 10 * 1024**2:
        raise ValueError('Input budget')
    return files


def overlay(files, command):
    ram = Cpio()
    for name, data in files.items():
        ram.add('work/' + name, data)
    script = (HERE / 'init.sh').read_text().replace('@TASK@', command)
    ram.add('init', script.encode(), stat.S_IFREG | 0o755)
    return ram.finish()
