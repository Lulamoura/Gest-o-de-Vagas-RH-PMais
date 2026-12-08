"""Exercise native DISC custody with PocketBase 0.36.3 in a loopback-only sandbox."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import hashlib
import hmac
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
FLAG = 'PMAIS_GV_DISC_NATIVE_ENABLED'
PREVIEW = 'https://modulo-de-gestao-de-vagas-rh-4d7cd--preview.goskip.app'
PREVIEW_HEADERS = {'Origin': PREVIEW, 'Sec-Fetch-Site': 'cross-site'}
A, B, V, W = (c * 15 for c in 'abvw')
ROUTE = f'/backend/v1/candidates/{A}/vacancies/{V}/disc'
OTHER = f'/backend/v1/candidates/{B}/vacancies/{W}/disc'
PDF = b'%PDF-1.4\n%\xff\x80\x00\nSynthetic custody bytes, not a parsed report\n%%EOF\n'
REMOTE_TEST_KEY = 'fixture-only-not-a-secret'
DELETE_CASES = ('candidate', 'vacancy', 'actor')
HISTORY_STATES = ('none', 'active', 'removed')


def deletion_ids(target, state):
    suffix = target[0] + state[0] + '0' * 12
    return 'c' + suffix, 'v' + suffix


def multipart(*files, **fields):
    boundary = 'disc-test-boundary'
    parts = []
    for field, name, data in files:
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{name}"\r\n'
                     'Content-Type: application/pdf\r\n\r\n'.encode() + data + b'\r\n')
    for field, value in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"\r\n\r\n{value}\r\n'.encode())
    return b''.join(parts) + f'--{boundary}--\r\n'.encode(), {'Content-Type': f'multipart/form-data; boundary={boundary}'}


def main():
    assert {name for _, name in socket.if_nameindex()} == {'lo'}
    assert len(Path('/proc/net/route').read_text().splitlines()) == 1
    binary = os.environ['POCKETBASE_BIN']
    assert subprocess.check_output([binary, '--version'], text=True).strip().endswith(' 0.36.3')
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        migrations, hooks = root / 'migrations', root / 'hooks'
        migrations.mkdir()
        hooks.mkdir()
        migration_names = ('0001_create_collections.js', '0078_add_remote_access_control.js',
                           '0097_create_candidate_disc_versions.js', '0098_add_candidate_disc_removed.js')
        for name in migration_names:
            shutil.copyfile(ROOT / 'pocketbase/migrations' / name, migrations / name)
        (migrations / '0002_fixture.js').write_text(FIXTURE)
        # Stock PB has no SKIP $secrets binding. Only adapt its lookup; run the real gate.
        access = (ROOT / 'pocketbase/hooks/enforce_user_ativo.js').read_text()
        (hooks / 'access.pb.js').write_text(access.replace('$secrets.get(', '$os.getenv('))
        for source in sorted((ROOT / 'pocketbase/hooks').glob('candidate_disc_*.js')):
            shutil.copyfile(source, hooks / (source.stem + '.pb.js'))
        flags = [f'--dir={root / "data"}', f'--migrationsDir={migrations}', f'--hooksDir={hooks}']
        result = subprocess.run([binary, 'migrate', 'up', *flags], capture_output=True, text=True)
        assert result.returncode == 0 and 'Failed to apply migration' not in result.stdout + result.stderr, result.stdout + result.stderr
        db_path = root / 'data/data.db'
        with sqlite3.connect(db_path) as db:
            ledger = {row[0] for row in db.execute('SELECT file FROM _migrations')}
            assert set(migration_names) <= ledger
        storage = root / 'data/storage'

        def snapshot():
            with sqlite3.connect(db_path) as db:
                rows = db.execute('SELECT * FROM candidate_disc_versions ORDER BY version').fetchall()
            return rows, {p.relative_to(storage): p.read_bytes() for p in storage.rglob('*') if p.is_file()}

        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]

        def req(path, status, token='', method='GET', body=None, headers=None):
            request = urllib.request.Request(
                f'http://127.0.0.1:{port}{path}', body,
                {**({'Authorization': token} if token else {}), **(headers or {})}, method=method)
            try:
                response = urllib.request.urlopen(request, timeout=5)
            except urllib.error.HTTPError as exc:
                response = exc
            with response:
                raw = response.read()
                assert response.status == status, (path, method, response.status, status, raw)
                return raw, response.headers

        def login(role):
            raw, _ = req('/backend/v1/access/login', 200, method='POST',
                         body=json.dumps({'identity': f'{role}@example.invalid', 'password': 'fixture-password'}).encode(),
                         headers={'Content-Type': 'application/json'})
            response = json.loads(raw)
            return response['token'], response['record']['id']

        @contextmanager
        def serve(setting):
            env = {k: v for k, v in os.environ.items() if k != FLAG}
            if setting is not None:
                env[FLAG] = setting
            env['GV_RH_ACCESS_HMAC_SECRET'] = REMOTE_TEST_KEY
            with (root / 'runtime.log').open('w+') as log:
                proc = subprocess.Popen([binary, 'serve', f'--http=127.0.0.1:{port}', *flags],
                                        stdout=log, stderr=log, env=env)
                try:
                    for _ in range(100):
                        try:
                            req('/api/health', 200)
                            break
                        except urllib.error.URLError:
                            time.sleep(.05)
                    else:
                        raise AssertionError('PocketBase did not start')
                    yield
                except Exception:
                    log.seek(0)
                    print(''.join(line for line in log if '/#/pbinstal/' not in line))
                    raise
                finally:
                    proc.terminate()
                    proc.wait(timeout=5)

        file_part = ('pdf', 'ficticio.pdf', PDF)

        def upload(token, status=201, route=ROUTE, data=None, headers=None):
            body, content_type = data or multipart(file_part)
            return req(route + '/upload', status, token, 'POST', body, {**content_type, **(headers or {})})

        # Tracer: native request through the real auth stack, persistence, exact download.
        with serve('true'):
            token, actor = login('rh')
            for path, method, request_headers in (
                (ROUTE, 'GET', 'authorization,content-type'),
                (ROUTE + '/upload', 'POST', 'authorization,content-type'),
                (ROUTE + '/versions/1/remove', 'POST', 'authorization,content-type'),
            ):
                _, preflight = req(path, 204, method='OPTIONS', headers={
                    **PREVIEW_HEADERS, 'Access-Control-Request-Method': method,
                    'Access-Control-Request-Headers': request_headers,
                })
                assert preflight['Access-Control-Allow-Origin'] in (PREVIEW, '*')
                assert set(request_headers.split(',')) <= {
                    header.strip().lower() for header in preflight['Access-Control-Allow-Headers'].split(',')
                }
                assert method in preflight['Access-Control-Allow-Methods']
            raw, headers = upload(token, headers=PREVIEW_HEADERS)
            first = json.loads(raw)
            assert set(first) == {'version', 'created', 'size_bytes'} and first['version'] == 1
            assert first['size_bytes'] == len(PDF) and headers['Cache-Control'] == 'private, no-store'
            raw, headers = req(ROUTE + '?version=1', 200, token, headers=PREVIEW_HEADERS)
            assert raw == PDF and headers['Content-Disposition'].startswith('attachment;')
            assert headers['X-Content-Type-Options'] == 'nosniff'
            print('PASS multipart upload, exact byte readback and private download headers')

            before = snapshot()
            req(ROUTE, 401, headers=PREVIEW_HEADERS)
            upload('', 401, headers=PREVIEW_HEADERS)
            target = ROUTE + '/versions/1/remove'
            req(target, 401, method='POST', headers=PREVIEW_HEADERS)
            for role in ('admin', 'superadmin'):
                privileged, _ = login(role)
                req(ROUTE, 200, privileged, headers={'Sec-Fetch-Site': 'same-origin'})
            for origin in (None, 'null', PREVIEW + '.example.invalid',
                           'https://another--preview.goskip.app',
                           'https://modulo-de-gestao-de-vagas-rh-4d7cd.goskip.app'):
                denied_origin = {'Sec-Fetch-Site': 'cross-site'}
                if origin is not None:
                    denied_origin['Origin'] = origin
                req(ROUTE, 403, token, headers=denied_origin)
                upload(token, 403, headers=denied_origin)
                req(target, 403, token, 'POST', headers=denied_origin)
            req(ROUTE, 403, token, headers={'Origin': 'https://another--preview.goskip.app'})
            req(ROUTE, 403, token, headers={**PREVIEW_HEADERS, 'Sec-Fetch-Site': 'same-site'})
            req(ROUTE, 200, token, headers=PREVIEW_HEADERS)
            print('PASS three SDK preflights; exact Preview admitted and five cross-site controls denied on read/upload/remove')
            for role in ('viewer', 'operator'):
                denied, _ = login(role)
                req(ROUTE, 403, denied, headers=PREVIEW_HEADERS)
                upload(denied, 403, headers=PREVIEW_HEADERS)
                req(target, 403, denied, 'POST', headers=PREVIEW_HEADERS)
            upload(token, 404, ROUTE.replace(V, W))
            upload(token, 404, OTHER)
            req(OTHER, 404, token)
            req(OTHER + '/versions/1/remove', 404, token, 'POST')
            req(ROUTE + '/ingest', 404, token, 'POST', b'{}', {'Content-Type': 'application/json'})
            upload(token, 400, data=(b'{}', {'Content-Type': 'application/json'}))
            for invalid in (multipart(), multipart(file_part, file_part), multipart(file_part, actor_id=actor),
                            multipart(file_part, ('other', 'other.pdf', PDF)),
                            multipart(('pdf', 'ficticio.txt', PDF)),
                            multipart(('pdf', 'ficticio.pdf', b'')),
                            multipart(('pdf', 'ficticio.pdf', b'plain text'))):
                upload(token, 400, data=invalid)
            upload(token, 400, data=multipart(('pdf', 'ficticio.pdf', PDF.ljust(10 * 1024 * 1024 + 1, b'x'))))
            assert snapshot() == before, 'rejected operations changed custody rows or bytes'

            with sqlite3.connect(db_path) as db:
                row, filename, stored_actor, size = db.execute('SELECT id,pdf,actor_id,size_bytes FROM candidate_disc_versions').fetchone()
            assert stored_actor == actor and size == len(PDF)
            assert filename.startswith('disc_') and filename.endswith('.pdf') and 'ficticio' not in filename
            records = '/api/collections/candidate_disc_versions/records'
            req(records, 403, token)
            req(records, 403, token, 'POST', b'{}', {'Content-Type': 'application/json'})
            for method in ('GET', 'PATCH', 'DELETE'):
                req(f'{records}/{row}', 403, token, method)
            files = f'/api/files/candidate_disc_versions/{row}/{filename}'
            req(files, 404)
            raw, _ = req('/api/files/token', 200, token, 'POST')
            req(files + '?token=' + json.loads(raw)['token'], 404)
            print('PASS closed collection and file API; actor and byte count assigned server-side; invalid uploads leave no rows/files')

            with sqlite3.connect(db_path) as db:
                db.execute('UPDATE system_parameters SET restringir_acesso_fora_pmais=1')
            req(ROUTE, 403, token, headers=PREVIEW_HEADERS)
            upload(token, 403, headers=PREVIEW_HEADERS)
            req(target, 403, token, 'POST', headers=PREVIEW_HEADERS)
            with sqlite3.connect(db_path) as db:
                db.execute('UPDATE users SET permitir_acesso_fora_pmais=1 WHERE id=?', (actor,))
            upload(token, 403, headers=PREVIEW_HEADERS)  # permission without a token-bound session is insufficient
            with sqlite3.connect(db_path) as db:
                now = int(time.time())
                digest = hmac.digest(REMOTE_TEST_KEY.encode(), token.encode(), hashlib.sha256).hex()
                db.execute('INSERT INTO remote_access_sessions (id,user,token_digest,issued_at,expires_at) VALUES (?,?,?,?,?)',
                           ('s' * 15, actor, digest, now, now + 60))
            req(ROUTE, 200, token, headers=PREVIEW_HEADERS)
            with ThreadPoolExecutor(max_workers=2) as pool:
                versions = list(pool.map(lambda _: json.loads(upload(token)[0])['version'], range(2)))
            assert sorted(versions) == [2, 3]
            with sqlite3.connect(db_path) as db:
                db.execute('UPDATE remote_access_sessions SET revoked=1')
            upload(token, 403, headers=PREVIEW_HEADERS)
            req(target, 403, token, 'POST', headers=PREVIEW_HEADERS)
            with sqlite3.connect(db_path) as db:
                db.execute('UPDATE system_parameters SET restringir_acesso_fora_pmais=0')
            print('PASS existing conditional-access middleware: no session denied, valid session admitted, revoked session denied')

            before = snapshot()
            req(target, 204, token, 'POST', headers=PREVIEW_HEADERS)
            req(target, 404, token, 'POST')
            assert snapshot()[1] == before[1]
            with sqlite3.connect(db_path) as db:
                assert db.execute('SELECT version,removed FROM candidate_disc_versions ORDER BY version').fetchall() == [(1, 1), (2, 0), (3, 0)]
            raw, _ = req(ROUTE, 200, token)
            assert [v['version'] for v in json.loads(raw)['versions']] == [3, 2]
            raw, _ = req(ROUTE + '?before=3', 200, token)
            assert [v['version'] for v in json.loads(raw)['versions']] == [2]
            req(ROUTE + '?version=1', 404, token)
            assert req(ROUTE + '?version=2', 200, token)[0] == PDF
            req(ROUTE + '/versions/3/remove', 204, token, 'POST')
            raw, _ = req(ROUTE, 200, token)
            assert json.loads(raw)['latest']['version'] == 2
            assert json.loads(upload(token)[0])['version'] == 4

            before = snapshot()
            with sqlite3.connect(db_path) as db:
                db.execute('UPDATE users SET ativo = 0 WHERE id=?', (actor,))
            upload(token, 403)
            with sqlite3.connect(db_path) as db:
                db.execute('UPDATE users SET ativo = 1 WHERE id=?', (actor,))
                db.execute('UPDATE candidates SET vacancy_id=? WHERE id=?', (W, A))
            upload(token, 404)
            assert snapshot() == before
            print('PASS per-version logical removal, retained bytes, monotonic versions and live actor/pair checks')

            admin, _ = login('admin')
            superadmin, _ = login('superadmin')
            failures = []
            for state in HISTORY_STATES:
                for entity in DELETE_CASES:
                    candidate, vacancy = deletion_ids(entity, state)
                    path = f'/backend/v1/candidates/{candidate}/vacancies/{vacancy}/disc'
                    candidate_api = f'/api/collections/candidates/records/{candidate}'
                    vacancy_api = f'/api/collections/vacancies/records/{vacancy}'
                    uploader, uploader_id = login('actor-' + state) if entity == 'actor' else (token, actor)
                    user_api = f'/api/collections/users/records/{uploader_id}'
                    if state != 'none':
                        assert json.loads(upload(uploader, route=path)[0])['version'] == 1
                        assert req(path + '?version=1', 200, uploader)[0] == PDF
                        if state == 'removed':
                            req(path + '/versions/1/remove', 204, uploader, 'POST')
                            req(path + '?version=1', 404, uploader)
                    before = snapshot()
                    with sqlite3.connect(db_path) as db:
                        assert db.execute(
                            'SELECT candidate_id,vacancy_id,actor_id,version,removed FROM candidate_disc_versions '
                            'WHERE candidate_id=?', (candidate,),
                        ).fetchall() == (
                            [] if state == 'none' else [(candidate, vacancy, uploader_id, 1, int(state == 'removed'))]
                        )

                    if entity == 'vacancy':
                        req(vacancy_api, 404, admin, 'DELETE')  # app admin is not app superadmin
                        delete_api, deleter = vacancy_api, superadmin
                    elif entity == 'actor':
                        req(user_api, 404, uploader, 'DELETE')  # operator cannot delete users, even self
                        delete_api, deleter = user_api, admin
                    else:
                        delete_api, deleter = candidate_api, token

                    req(delete_api, 200, deleter)
                    try:
                        req(delete_api, 204, deleter, 'DELETE')
                    except AssertionError as exc:
                        if state == 'none':
                            raise  # If the no-DISC legacy baseline fails, the comparison proves nothing.
                        _, _, actual, _, body = exc.args[0]
                        failures.append((entity, state, actual, json.loads(body)['message']))
                        continue

                    req(delete_api, 404, deleter)
                    if entity == 'vacancy':
                        req(candidate_api, 404, token)  # legacy vacancy → candidate cascade still runs
                    if entity == 'candidate':
                        req(vacancy_api, 200, token)
                    denied = 401 if entity == 'actor' else 404
                    req(path, denied, uploader)
                    req(path + '?version=1', denied, uploader)
                    upload(uploader, denied, path)
                    req(path + '/versions/1/remove', denied, uploader, 'POST')
                    if entity == 'actor':
                        # The uploader's disappearance doesn't revoke another live RH user's scope.
                        req(path + '?version=1', 200 if state == 'active' else 404, token)
                    assert snapshot() == before, 'legacy deletion or denied DISC actions changed custody rows or bytes'
                    print(f'PASS legacy {entity} DELETE 204 ({state} DISC); subsequent DISC actions {denied}')
            assert not failures, failures

        before = snapshot()
        for setting in (None, 'false', '1'):
            with serve(setting):
                token, _ = login('rh')
                req(ROUTE, 404, token)
                req(ROUTE + '?version=2', 404, token)
                upload(token, 404)
                req(ROUTE + '/versions/2/remove', 404, token, 'POST')
                assert snapshot() == before
        print('PASS default-off/invalid flags: all DISC routes off and custody unchanged')


FIXTURE = '''migrate(app => {
  const users = app.findCollectionByNameOrId('users')
  const dep = new Collection({name:'departamentos',type:'base',fields:[{name:'nome',type:'text'}]})
  app.save(dep)
  users.fields.getByName('profile').values = ['admin','superadmin','operator','viewer']
  users.fields.add(new BoolField({name:'ativo'}), new RelationField({name:'departamento',collectionId:dep.id,maxSelect:1}))
  // Match src/lib/pocketbase/schema.json and migrations 0010/0016;
  // 0001 already supplies the candidate rule and vacancy-to-candidate cascade.
  users.deleteRule = "@request.auth.profile = 'admin' || @request.auth.profile = 'superadmin'"
  users.viewRule = users.deleteRule + ' || id = @request.auth.id'
  app.save(users)
  const parameters = new Collection({name:'system_parameters',type:'base',fields:[
    {name:'created',type:'autodate',onCreate:true,onUpdate:false},
  ]})
  app.save(parameters)
  app.save(new Record(parameters))
  const rh = new Record(dep, {nome:' RH '}); app.save(rh)
  for (const role of ['rh','admin','superadmin','viewer','operator','actor-none','actor-active','actor-removed']) {
    const user = new Record(users, {email:role+'@example.invalid', verified:true, ativo:true,
      profile:['admin','superadmin','viewer'].includes(role) ? role : 'operator',
      departamento:role==='operator' ? '' : rh.id})
    user.setPassword('fixture-password'); app.save(user)
  }
  for (const [c,v] of [['a','v'],['b','w']]) {
    const vacancy = new Record(app.findCollectionByNameOrId('vacancies'), {id:v.repeat(15),cliente:'Synthetic',cargo:'Synthetic'}); app.save(vacancy)
    app.save(new Record(app.findCollectionByNameOrId('candidates'), {id:c.repeat(15),vacancy_id:vacancy.id,nome:'Synthetic'}))
  }
  const vacancies = app.findCollectionByNameOrId('vacancies')
  vacancies.deleteRule = "@request.auth.profile = 'superadmin'"
  vacancies.viewRule = '@request.auth.id != "" && (id != "wwwwwwwwwwwwwww" || @request.auth.profile = "admin")'
  app.save(vacancies)
  for (const target of ['c','v','a']) {
    for (const state of ['n','a','r']) {
      const suffix = target + state + '0'.repeat(12)
      const vacancy = new Record(vacancies, {id:'v'+suffix,cliente:'Synthetic',cargo:'Synthetic'}); app.save(vacancy)
      app.save(new Record(app.findCollectionByNameOrId('candidates'), {id:'c'+suffix,vacancy_id:vacancy.id,nome:'Synthetic'}))
    }
  }
})'''

if __name__ == '__main__':
    main()
