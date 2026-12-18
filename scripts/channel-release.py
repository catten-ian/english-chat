#!/usr/bin/env python3
"""Server-side frozen-snapshot promotion, beta deployment, and rollback."""
import argparse
import datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import time
import urllib.request

STORE = Path('/var/lib/ai-english/releases')
OLD_STORE = Path('/var/lib/ai-english/old-releases')
ROOTS = {c: Path('/var/www') / n for c, n in {
    'beta': 'english-beta', 'dev': 'english-dev', 'stable': 'english', 'old': 'english-old'}.items()}
PORTS = {'beta': 8096, 'dev': 8092, 'stable': 8091, 'old': 8093}
SERVICES = {c: 'ai-english' + ('' if c == 'stable' else '-' + c) for c in ROOTS}
MOUNTS = {c: '/english' + ('' if c == 'stable' else '-' + c) + '/' for c in ROOTS}
DIRECTORIES = ['server', 'js', 'css', 'img', 'vendor', 'shared', 'packages', 'game', 'music', 'node_modules', 'scripts', 'services', 'scheduler']
FILES = ['server.js', 'index.html', 'help.html', 'speaking-exam.html', 'speaking-review.html',
         'game-release.json', 'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']
METADATA = ['release.json', 'release-history.json']


def digest(file):
    with file.open('rb') as stream:
        checksum = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            checksum.update(chunk)
        return checksum.hexdigest()


def write(file, content):
    temporary = file.with_name(file.name + '.release-tmp')
    temporary.write_text(content, encoding='utf-8')
    if file.exists():
        shutil.copymode(file, temporary)
    os.replace(temporary, file)


def read_json(file, default):
    try:
        return json.loads(file.read_text(encoding='utf-8'))
    except FileNotFoundError:
        return default


def copy_snapshot(source, target):
    target.mkdir(parents=True, exist_ok=False)
    for name in DIRECTORIES:
        if (source / name).is_dir():
            shutil.copytree(source / name, target / name, copy_function=os.link, symlinks=True)
    for name in FILES + METADATA:
        if (source / name).is_file():
            os.link(source / name, target / name)
    # Snapshot files are immutable. All later writes must use os.replace/rsync.


def manifest(root):
    return {str(f.relative_to(root)): digest(f) for f in sorted(root.rglob('*'))
            if f.is_file() and not f.is_symlink() and 'node_modules' not in f.relative_to(root).parts}


def capture(destination):
    destination.mkdir(parents=True, exist_ok=False)
    for channel, root in ROOTS.items():
        copy_snapshot(root, destination / channel)
        write(destination / (channel + '-sha256.json'), json.dumps(manifest(destination / channel), indent=2) + '\n')
    write(destination / 'capture.json', json.dumps({'capturedAt': now(), 'channels': list(ROOTS)}, indent=2) + '\n')


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def checked_source(source):
    source = source.resolve(strict=True)
    if not source.is_relative_to(STORE) and not source.is_relative_to(OLD_STORE):
        raise ValueError('Release source must be an archived directory below the release stores')
    if source in (STORE, OLD_STORE) or not (source / 'server.js').is_file():
        raise ValueError('Invalid release source')
    return source


def install(source, channel, restore_metadata=False):
    root = ROOTS[channel]
    if root.is_symlink() or root.resolve() != root:
        raise ValueError('Unexpected channel root')
    for name in DIRECTORIES:
        target = root / name
        if (source / name).is_dir():
            target.mkdir(exist_ok=True)
            subprocess.run(['rsync', '-a', '--checksum', '--delete', '--link-dest=' + str(source / name),
                            str(source / name) + '/', str(target) + '/'], check=True)
        elif target.is_dir():
            shutil.rmtree(target)
    for name in FILES + (METADATA if restore_metadata else []):
        if (source / name).is_file():
            temporary = root / (name + '.release-tmp')
            shutil.copy2(source / name, temporary)
            os.replace(temporary, root / name)
        elif (root / name).is_file():
            (root / name).unlink()


def edit(file, transform):
    if file.is_file():
        original = file.read_text(encoding='utf-8')
        updated = transform(original)
        if updated != original:
            write(file, updated)


def adapt(root, channel, source_channel):
    for name in ['index.html', 'speaking-exam.html', 'speaking-review.html', 'help.html']:
        edit(root / name, lambda text: re.sub(r'<base href="(?:\./|/english(?:-beta|-dev|-old)?/)">',
             '<base href="' + MOUNTS[channel] + '">', text).replace('version=' + source_channel, 'version=' + channel))
    for file in (root / 'game/dist').rglob('*'):
        if file.is_file() and file.suffix in ['.js', '.css', '.html']:
            edit(file, lambda text: text.replace(MOUNTS[source_channel] + 'world-game/', MOUNTS[channel] + 'world-game/'))
    if channel == 'old':
        edit(root / 'js/storage.js', lambda text: text if "const _oldFetch = window.fetch" in text else text + '''
// Preserve the old channel API mount for archived clients.
if (location.pathname.startsWith('/english-old/') || new URLSearchParams(location.search).get('version') === 'old') {
  const _oldFetch = window.fetch.bind(window);
  window.fetch = (input, init) => _oldFetch(typeof input === 'string' && /^\/api(?:-beta|-dev)?\//.test(input) ? input.replace(/^\/api(?:-beta|-dev)?\//, '/api-old/') : input, init);
}
''')
    # Upgrade older snapshots so each channel reads its own release history.
    edit(root / 'server/routes/admin.js', lambda text: text.replace(
        "const file = path.join(DATA_DIR, 'release-history.json');",
        "const localHistory = path.join(BASE, 'release-history.json');\n  const file = fs.existsSync(localHistory) ? localHistory : path.join(DATA_DIR, 'release-history.json');"))
    for name in ['index.html', 'speaking-exam.html', 'speaking-review.html', 'help.html']:
        def fingerprint(text):
            def replace(match):
                asset = root / match[2]
                return match[1] + match[2] + '?v=' + digest(asset)[:16] + match[3] if asset.is_file() else match[0]
            return re.sub(r'((?:src|href)=")((?:js|css|img|vendor)/[^"?]+)(?:\?v=[^"\s]+)?(")', replace, text)
        edit(root / name, fingerprint)


def health(channel):
    for attempt in range(30):
        try:
            with urllib.request.urlopen('http://127.0.0.1:' + str(PORTS[channel]) + '/api/health', timeout=3) as response:
                if response.status == 200 and json.load(response).get('status') == 'ok':
                    return
        except (OSError, ValueError):
            pass
        time.sleep(0.5)
    raise RuntimeError(channel + ' health check failed')


def record(channel, event):
    root = ROOTS[channel]
    rows = read_json(root / 'release-history.json', [])
    if isinstance(rows, dict):
        rows = rows.get('events', [])
    for row in rows:
        if row.get('status') == 'active':
            row['status'] = 'superseded'
    rows.append(event)
    write(root / 'release-history.json', json.dumps(rows[-60:], ensure_ascii=False, indent=2) + '\n')
    write(root / 'release.json', json.dumps(event, ensure_ascii=False, indent=2) + '\n')


def retain_old(before, release_id):
    OLD_STORE.mkdir(parents=True, exist_ok=True)
    index = read_json(OLD_STORE / 'index.json', {'releases': []})
    entries = index.get('releases', [])
    # Newest first is explicit. Directory mtime changes when snapshots are copied.
    if not entries:
        seed = release_id + '-previous-old'
        copy_snapshot(before / 'old', OLD_STORE / seed)
        entries.append(seed)
    if not (OLD_STORE / release_id).exists():
        copy_snapshot(ROOTS['old'], OLD_STORE / release_id)
    entries = [release_id] + [name for name in entries if name != release_id]
    obsolete = entries[3:]
    write(OLD_STORE / 'index.json', json.dumps({'retain': 3, 'current': release_id, 'releases': entries[:3]}, indent=2) + '\n')
    for name in obsolete:
        target = OLD_STORE / name
        if target.parent != OLD_STORE or target.is_symlink() or not target.resolve().is_relative_to(OLD_STORE):
            raise ValueError('Invalid old release path')
        if target.is_dir():
            shutil.rmtree(target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['capture', 'promote', 'deploy-beta', 'rollback'])
    parser.add_argument('--id', required=True)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--channel', choices=list(ROOTS))
    parser.add_argument('--source-channel', choices=list(ROOTS), default='beta')
    parser.add_argument('--metadata', type=Path, help='JSON keyed by target channel, with commit and note')
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{2,100}', args.id):
        parser.error('Invalid release ID')
    lock = open('/var/lock/ai-english-release.lock', 'w')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    before = STORE / args.id
    if args.command == 'capture':
        if args.apply:
            capture(before)
        print('SNAPSHOT', before)
        return
    plans = [('old', 'stable'), ('stable', 'dev'), ('dev', 'beta')]
    if args.command != 'promote':
        if args.command == 'rollback' and not args.channel:
            parser.error('rollback requires --channel')
        plans = [(args.channel if args.command == 'rollback' else 'beta', args.source_channel)]
        if not args.source:
            parser.error('--source is required')
        checked_source(args.source)
    metadata = read_json(args.metadata, {}) if args.metadata else {}
    for target, source_channel in plans:
        row = metadata.get(target, {})
        if not re.fullmatch(r'[0-9a-f]{40}', row.get('commit', '')) or not row.get('note', '').strip():
            parser.error('Each target requires a Git commit and release note in --metadata')
        print('PLAN', source_channel, '->', target, row['commit'], flush=True)
    if not args.apply:
        return
    # Capture all sources before the first mutation. Never cascade newly deployed channels.
    capture(before)
    changed = []
    try:
        for channel, source_channel in plans:
            source = checked_source(before / source_channel if args.command == 'promote' else args.source)
            expected = read_json(before / (source_channel + '-sha256.json'), {}) if args.command == 'promote' else manifest(source)
            if manifest(source) != expected:
                raise RuntimeError('Release source changed after capture')
            root = ROOTS[channel]
            env_hash = digest(root / '.env')
            data_inode = (root / 'data').stat().st_ino
            changed.append(channel)
            subprocess.run(['systemctl', 'stop', SERVICES[channel]], check=True)
            install(source, channel)
            adapt(root, channel, source_channel)
            subprocess.run(['node', '--check', str(root / 'server.js')], check=True)
            if digest(root / '.env') != env_hash or (root / 'data').stat().st_ino != data_inode:
                raise RuntimeError('Channel configuration or data changed')
            event = dict(metadata[channel], version=args.id + '-' + channel, channel=channel,
                         action='rollback' if args.command == 'rollback' else 'release', status='active',
                         releasedAt=now(), source=source_channel, snapshot=str(source), rollbackSnapshot=str(before / channel))
            record(channel, event)
            subprocess.run(['systemctl', 'start', SERVICES[channel]], check=True)
            health(channel)
            print('DEPLOYED', channel, event['version'], flush=True)
        if args.command == 'promote':
            retain_old(before, args.id + '-old')
    except BaseException:
        for channel in reversed(changed):
            subprocess.run(['systemctl', 'stop', SERVICES[channel]], check=True)
            install(before / channel, channel, restore_metadata=True)
            subprocess.run(['systemctl', 'start', SERVICES[channel]], check=True)
            health(channel)
        raise


if __name__ == '__main__':
    main()
