"""Run: python3 tests/iris_disc_read_pocketbase_036_runtime.py /path/to/pocketbase

Requires Linux Bubblewrap and PocketBase 0.36.3. Only the allowlisted snapshot
is mounted; the server and HTTP client share a network namespace with only lo.
"""
from contextlib import closing, contextmanager
import hashlib
import hmac
import http.client
import os
from pathlib import Path
import secrets
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ('0001_create_collections.js', '0097_create_candidate_disc_versions.js')
NATIVE, GATE, IRIS = 'candidate_disc_native', 'enforce_user_ativo', 'iris_disc_read'
SECRET, SCOPE = 'PMAIS_IRIS_DISC_READ_SECRET', 'PMAIS_IRIS_DISC_READ_SCOPE'
A, B, V, W = (c * 15 for c in 'abvw')
ROUTE = f'/backend/v1/iris-disc/candidates/{A}/vacancies/{V}'
PDF = b'%PDF-1.4\n%\xff\x80\x00\nSynthetic DISC bytes\n%%EOF\n'


def sandbox(binary):
    with tempfile.TemporaryDirectory(prefix='iris-disc-lab-') as tmp:
        stage = Path(tmp)
        shutil.copyfile(__file__, stage / 'test.py')
        for name in MIGRATIONS:
            shutil.copyfile(ROOT / 'pocketbase/migrations' / name, stage / name)
        for name in (NATIVE, GATE, IRIS):
            source = ROOT / 'pocketbase/hooks' / (name + '.js')
            if source.is_file() or name != IRIS:
                shutil.copyfile(source, stage / source.name)
        subprocess.run([
            'bwrap', '--unshare-all', '--die-with-parent', '--clearenv',
            '--ro-bind', '/usr', '/usr', '--ro-bind', '/lib', '/lib',
            '--ro-bind', '/lib64', '/lib64', '--dev', '/dev', '--proc', '/proc',
            '--tmpfs', '/tmp', '--ro-bind', tmp, '/snapshot',
            '--ro-bind', str(Path(binary).resolve(strict=True)), '/pocketbase',
            '--setenv', 'HOME', '/tmp', '--setenv', 'TMPDIR', '/tmp', '--chdir', '/tmp',
            '/usr/bin/python3', '/snapshot/test.py', '--sandboxed',
        ], check=True)


def signed(key, path=ROUTE, delta=0):
    timestamp = str(int(time.time()) + delta)
    signature = hmac.new(key.encode(), f'iris-disc-read-v1\n{timestamp}\nGET\n{path}'.encode(),
                         hashlib.sha256).hexdigest()
    return {'X-PMais-Disc-Timestamp': timestamp, 'X-PMais-Disc-Signature': signature}


def runtime():
    assert set(os.environ) <= {'HOME', 'TMPDIR', 'LC_CTYPE', 'PWD'}
    assert {name for _, name in socket.if_nameindex()} == {'lo'}
    assert len(Path('/proc/net/route').read_text().splitlines()) == 1
    assert subprocess.check_output(['/pocketbase', '--version'], text=True).strip() == 'pocketbase version 0.36.3'
    with tempfile.TemporaryDirectory() as tmp:
        exercise(Path(tmp))


def exercise(root):
    snapshot, data, migrations, hooks = Path('/snapshot'), root / 'data', root / 'migrations', root / 'hooks'
    migrations.mkdir()
    hooks.mkdir()
    for name in MIGRATIONS:
        shutil.copyfile(snapshot / name, migrations / name)
    shutil.copyfile(snapshot / (NATIVE + '.js'), hooks / (NATIVE + '.pb.js'))
    for name in (GATE, IRIS):
        source = snapshot / (name + '.js')
        # Stock PB lacks SKIP's binding. Adapt only the secret lookup in this lab.
        if source.is_file():
            (hooks / (name + '.pb.js')).write_text(source.read_text().replace('$secrets.get(', '$os.getenv('))
    (migrations / '0098_fixture.js').write_text(FIXTURE)
    flags = [f'--dir={data}', f'--hooksDir={hooks}', f'--migrationsDir={migrations}']
    result = subprocess.run(['/pocketbase', 'migrate', 'up', *flags], capture_output=True, text=True)
    output = result.stdout + result.stderr
    assert result.returncode == 0 and 'Failed to apply migration' not in output, output
    with sqlite3.connect(data / 'data.db') as db:
        assert set(MIGRATIONS) <= {r[0] for r in db.execute('SELECT file FROM _migrations')}
        assert db.execute('SELECT version, size_bytes FROM candidate_disc_versions ORDER BY version').fetchall() == [
            (1, len(PDF) + 1), (2, len(PDF)), (3, len(PDF)),
        ]
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]

    def request(path, headers, status, method='GET', duplicate=None):
        conn = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
        try:
            conn.putrequest(method, path)
            for name, value in headers.items():
                conn.putheader(name, value)
            if duplicate:
                conn.putheader(duplicate, headers[duplicate])
            conn.endheaders()
            response = conn.getresponse()
            body = response.read()
            assert response.status == status, (method, path, response.status, status, body[:180])
            assert response.getheader('Location') is None
            return response, body
        finally:
            conn.close()

    @contextmanager
    def serve(key, scope):
        env = {**os.environ, **({SECRET: key} if key is not None else {}),
               **({SCOPE: scope} if scope is not None else {})}
        with (root / 'server.log').open('w+') as log:
            proc = subprocess.Popen(['/pocketbase', 'serve', f'--http=127.0.0.1:{port}', '--dev', *flags],
                                    cwd=root, stdout=log, stderr=log, env=env)
            try:
                for _ in range(100):
                    assert proc.poll() is None, 'PocketBase exited early'
                    try:
                        with socket.create_connection(('127.0.0.1', port), timeout=.1):
                            break
                    except OSError:
                        time.sleep(.05)
                else:
                    raise AssertionError('PocketBase did not start')
                yield log
            except Exception:
                log.seek(0)
                print(''.join(line for line in log if '/#/pbinstal/' not in line
                              and '`_superusers`' not in line and '`tokenKey`' not in line), file=sys.stderr)
                raise
            finally:
                proc.terminate()
                proc.wait(timeout=5)

    key = secrets.token_hex(32)
    pair = f'{A}:{V}'
    scope = f'{pair}:{int(time.time()) + 300}'

    def roundtrip(version=2, expected=PDF, headers=None):
        response, body = request(ROUTE, {**signed(key), **(headers or {})}, 200)
        assert body == expected
        assert response.getheader('Content-Type') == 'application/pdf'
        assert response.getheader('Cache-Control') == 'private, no-store'
        assert response.getheader('X-PMais-Disc-Version') == str(version)
        assert response.getheader('X-PMais-Disc-Bytes') == str(len(expected))
        assert response.getheader('Content-Range') is None

    def denied(status=403, path=ROUTE, headers=None, method='GET', duplicate=None):
        response, body = request(path, signed(key) if headers is None else headers, status, method, duplicate)
        assert PDF not in body
        assert response.getheader('X-PMais-Disc-Version') is None
        assert response.getheader('X-PMais-Disc-Bytes') is None
        assert 'no-store' in response.getheader('Cache-Control', '')

    def fixture_update(sql, args=()):
        with closing(sqlite3.connect(data / 'data.db')) as db, db:
            db.execute(sql, args)

    storage = data / 'storage'
    latest = next(p for p in storage.rglob('*.pdf') if p.read_bytes() == PDF and p.parent.name == '2' * 15)

    @contextmanager
    def no_writes():
        def files():
            return {p.relative_to(storage): p.read_bytes() for p in storage.rglob('*') if p.is_file()}

        def version(db):
            return db.execute('PRAGMA data_version').fetchone()[0]

        with closing(sqlite3.connect(data / 'data.db')) as db, closing(sqlite3.connect(data / 'auxiliary.db')) as aux:
            before = (version(db), version(aux), files())
            yield
            assert (version(db), version(aux), files()) == before, 'Requests committed a DB or storage change'

    with no_writes(), serve(key, scope) as log:
        roundtrip()
        print('PASS signed byte roundtrip from latest active row, metadata and no-store')
        log_offset = (root / 'server.log').stat().st_size
        other = ROUTE.replace(A, B).replace(V, W)
        denied(path=other, headers=signed(key, other))
        denied(headers={})
        denied(headers=signed(secrets.token_hex(32)))
        denied(headers=signed(key, other))
        for delta in (-90, 90):
            denied(headers=signed(key, delta=delta))
        for name, value in (
            ('Origin', 'null'), ('Origin', ''), ('Range', 'bytes=0-1'), ('Range', ''),
            ('Authorization', 'non-credential'), ('Cookie', 'browser=synthetic'),
            ('X-PMais-Disc-Timestamp', 'malformed'), ('X-PMais-Disc-Signature', 'malformed'),
        ):
            denied(headers={**signed(key), name: value})
        for path in (ROUTE + '?', ROUTE + '?version=1', ROUTE.replace('/' + A, '/%61' + A[1:])):
            denied(path=path)
        for name in ('X-PMais-Disc-Timestamp', 'X-PMais-Disc-Signature'):
            denied(duplicate=name)
        for method in ('HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE'):
            denied(method=method)
        denied(method='OPTIONS', headers={'Origin': 'https://fixture.example.invalid',
                                          'Access-Control-Request-Method': 'GET'})
        # Dev-mode SQL tracing proves these refusals do not query application state.
        log.seek(log_offset)
        assert 'SELECT ' not in log.read(), 'A rejected request queried the database'
        roundtrip(headers={'If-None-Match': '*', 'If-Modified-Since': 'Wed, 01 Jan 2099 00:00:00 GMT'})
    print('PASS exact request, scope and HMAC denials before DB access; zero DB/storage writes')

    for invalid_key, invalid_scope in ((None, scope), ('A' + key[1:], scope), (key[:-1], scope),
                                        (key, None), (key, scope + ' '), (key, pair),
                                        (key, f'{pair}:{int(time.time()) - 1}'),
                                        (key, f'{pair}:{int(time.time()) + 1200}'),
                                        (key, f'{B}:{W}:{int(time.time()) + 300}')):
        with no_writes(), serve(invalid_key, invalid_scope):
            denied(headers=signed(invalid_key or key))
    print('PASS absent/malformed secret and absent/non-exact scope deny')

    with serve(key, scope):
        latest_bytes = latest.read_bytes()
        latest.unlink()
        with no_writes():
            denied(404)
        latest.write_bytes(latest_bytes + b'x')
        with no_writes():
            denied(404)
        latest.write_bytes(latest_bytes)
        for column, values in (('size_bytes', (0, len(PDF) - 1, len(PDF) + .5, 10485761)),
                               ('pdf', ('', 'synthetic.pdf')),
                               ('version', (2.5, 2147483648))):
            with closing(sqlite3.connect(data / 'data.db')) as db:
                original = db.execute(f'SELECT {column} FROM candidate_disc_versions WHERE id=?', ('2' * 15,)).fetchone()[0]
            for invalid in values:
                fixture_update(f'UPDATE candidate_disc_versions SET {column}=? WHERE id=?', (invalid, '2' * 15))
                with no_writes():
                    denied(404)
            fixture_update(f'UPDATE candidate_disc_versions SET {column}=? WHERE id=?', (original, '2' * 15))

        fixture_update('UPDATE candidate_disc_versions SET removed=1 WHERE version=2')
        with no_writes():
            roundtrip(1, PDF + b'\n')
        fixture_update('UPDATE candidate_disc_versions SET removed=1 WHERE version=1')
        with no_writes():
            denied(404)
        fixture_update('UPDATE candidate_disc_versions SET removed=0 WHERE version IN (1, 2)')
        fixture_update('UPDATE candidates SET vacancy_id=? WHERE id=?', (W, A))
        with no_writes():
            denied(404)
        fixture_update('UPDATE candidates SET vacancy_id=? WHERE id=?', (V, A))
        fixture_update('DELETE FROM vacancies WHERE id=?', (V,))
        with no_writes():
            denied(404)
        fixture_update("INSERT INTO vacancies (id, cliente, cargo) VALUES (?, 'Synthetic', 'Synthetic')", (V,))
        fixture_update('DELETE FROM candidates WHERE id=?', (A,))
        with no_writes():
            denied(404)
    print('PASS invalid/missing files and metadata, removal, reassignment and missing records; no request writes')

    with serve(key, scope):
        native_path = f'/backend/v1/candidates/{A}/vacancies/{V}/disc'
        request(native_path, signed(key, native_path), 401)
    print('PASS the native DISC route still requires human authentication')


FIXTURE = '''migrate((app) => {
  // Suppress PocketBase's asynchronous first-run installer and its DB writes.
  const admin = new Record(app.findCollectionByNameOrId('_superusers'), {email: 'fixture@example.invalid'})
  admin.setPassword($security.randomString(32))
  app.save(admin)
  const vacancies = app.findCollectionByNameOrId('vacancies')
  const candidates = app.findCollectionByNameOrId('candidates')
  for (const [c, v] of [['a', 'v'], ['b', 'w']]) {
    app.save(new Record(vacancies, { id: v.repeat(15), cliente: 'Synthetic', cargo: 'Synthetic' }))
    app.save(new Record(candidates, { id: c.repeat(15), vacancy_id: v.repeat(15), nome: 'Synthetic' }))
  }
  const versions = app.findCollectionByNameOrId('candidate_disc_versions')
  const pdf = %s
  for (const version of [1, 2, 3]) {
    const bytes = version === 1 ? pdf.concat([10]) : pdf
    const row = new Record(versions, {
      id: String(version).repeat(15),
      candidate_id: 'a'.repeat(15), vacancy_id: 'v'.repeat(15), actor_id: 'x'.repeat(15),
      version, size_bytes: bytes.length, removed: version === 3,
    })
    row.set('pdf', $filesystem.fileFromBytes(bytes, 'disc_' + 'x'.repeat(15) + '.pdf'))
    app.save(row)
  }
})''' % list(PDF)


if __name__ == '__main__':
    if sys.argv[1:] == ['--sandboxed']:
        runtime()
    else:
        sandbox(sys.argv[1])
