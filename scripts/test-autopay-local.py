"""End-to-end AutoPay checks, synthetic data only. No existing DB, mail, Wallet or remote service.

Requires python3, PostgreSQL (initdb, pg_ctl, psql), Java 21 and an already built backend bootJar.
"""
import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parent.parent
HOST = '127.0.0.1'


def port():
    with socket.socket() as listener:
        listener.bind((HOST, 0))
        return listener.getsockname()[1]


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def check(condition, label):
    if not condition:
        raise AssertionError(label)


class Isolated:
    """Start a fresh password-protected loopback cluster in a private temp directory."""

    def __init__(self, work, jar):
        self.work, self.jar = work, jar
        self.pg = work / 'pg'
        self.server = None
        self.database_port = str(port())
        self.user = 'et_autopay_test'
        self.password = secrets.token_urlsafe(32)
        self.env = {'PATH': os.environ['PATH'], 'HOME': str(work), 'LANG': 'C', 'LC_ALL': 'C'}
        self.secret_values = [self.password]
        self.http = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def run(self, *args, data=None):
        return subprocess.run(args, cwd=self.work, env=self.env, check=True, text=True,
                              input=data, capture_output=True).stdout.strip()

    def sql(self, query):
        return self.run('psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', str(self.work),
                        '-p', self.database_port, '-U', self.user, '-d', 'postgres', data=query)

    def create(self):
        passwd = self.work / 'test-bootstrap'
        passwd.write_text(self.password + '\n')
        self.run('initdb', '-D', str(self.pg), '-U', self.user, '--locale=C', '-E', 'UTF8',
                 '--auth-local=trust', '--auth-host=scram-sha-256', '--pwfile', str(passwd))
        passwd.unlink()
        self.run('pg_ctl', '-D', str(self.pg), '-l', str(self.work / 'postgres.log'), '-o',
                 f'-h {HOST} -p {self.database_port} -k {self.work} -c shared_buffers=24MB', '-w', 'start')

    def start(self, enabled=True):
        self.stop()
        self.base = f'http://{HOST}:{port()}/api'
        env = dict(self.env, DB_USER=self.user, DB_PASSWORD=self.password,
                   DB_URL=f'jdbc:postgresql://{HOST}:{self.database_port}/postgres',
                   SERVER_ADDRESS=HOST, PORT=self.base.split(':')[2].split('/')[0],
                   DB_POOL_SIZE='5', AUTOPAY_ENABLED=str(enabled).lower())
        with (self.work / 'app.log').open('a') as log:
            self.server = subprocess.Popen(['java', '-Xmx256m', '-jar', str(self.jar)],
                                           cwd=self.work, env=env, stdout=log, stderr=log)
        for _ in range(300):
            if self.server.poll() is not None:
                raise RuntimeError('Test fixture did not boot. Check migrations and JVM version.')
            try:
                with self.http.open(self.base + '/health', timeout=2) as response:
                    if response.status == 200:
                        return
            except (OSError, urllib.error.URLError):
                time.sleep(0.2)
        raise TimeoutError('Test server startup')

    def stop(self):
        if self.server and self.server.poll() is None:
            self.server.terminate()
            self.server.wait(timeout=20)

    def account(self, verified=True):
        # Session fixtures exercise the app token filter without registering users or sending email.
        who, token = str(uuid.uuid4()), secrets.token_urlsafe(32)
        self.secret_values.append(token)
        owner = self.sql(f"""
            INSERT INTO user_info(user_id, password_hash, email, email_normalized, email_verified_at)
            VALUES ('{who}', 'disabled', '{who}@example.invalid', '{who}@example.invalid',
                {'now()' if verified else 'null'}) RETURNING seq;
        """)
        self.sql(f"""
            INSERT INTO auth_session(token_hash, user_seq, expires_at)
            VALUES ('{digest(token)}', {int(owner)}, now() + interval '1 hour');
        """)
        return int(owner), token

    def call(self, path, token=None, body=None, method=None, expect=200):
        headers = {'Content-Type': 'application/json'}
        if token:
            headers['Authorization'] = 'Bearer ' + token
        req = urllib.request.Request(self.base + path, method=method, headers=headers,
                                     data=None if body is None else json.dumps(body).encode())
        try:
            result = self.http.open(req, timeout=20)
        except urllib.error.HTTPError as err:
            result = err
        with result:
            raw = result.read()
            status = result.status
            if '/autopay/' in path and status == 200:
                check('no-store' in result.headers.get('Cache-Control', ''), 'AutoPay data must not be cached')
        if expect is None:
            return status, json.loads(raw) if raw else None
        check(status == expect, f'{path.split("?")[0]} expected {expect}, got {status}')
        return json.loads(raw) if raw else None


def exercise(app):
    call, sql = app.call, app.sql
    uid, user = app.account()
    _, other = app.account()
    _, unverified = app.account(False)
    issue, pair, status = '/autopay/pairing-codes', '/autopay/pair', '/autopay/status'
    test, events, inbox = '/autopay/test', '/autopay/events', '/autopay/inbox'
    call(issue, unverified, {}, expect=403)
    call('/quick-entry-token', unverified, {}, expect=403)
    call('/quick-entry/pair', unverified, {}, expect=403)
    call(issue, body={}, expect=401)
    stale = call(issue, user, {})
    sql(f"UPDATE autopay_pairing SET expires_at = now() - interval '1 second' WHERE user_seq = {uid};")
    call(pair, body={'code': stale['code']}, expect=400)
    created = call(issue, user, {'label': 'Demo phone'})
    app.secret_values.extend([created['code'], stale['code']])
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        attempts = list(pool.map(lambda _: call(pair, body={'code': created['code']}, expect=None), range(3)))
    check(sorted(code for code, _ in attempts) == [200, 400, 400], 'single-use exchange')
    device = next(data for code, data in attempts if code == 200)
    key, did = device['token'], device['deviceId']
    app.secret_values.append(key)
    endpoint = '/autopay/devices/' + did
    check(sql(f"SELECT token_hash FROM autopay_device WHERE user_seq = {uid};") == digest(key), 'hash at rest')
    for path in (inbox, status, '/expenses', '/auth/me', '/financial-entries'):
        call(path, key, expect=401)
    call(endpoint, other, method='DELETE', expect=404)
    call(issue, other, {'replacesId': did}, expect=404)
    call(test, user, {}, expect=401)
    call(test, key, {'amountMinor': 10}, expect=400)
    event = {'source': 'APPLE_WALLET', 'eventId': str(uuid.uuid4()),
             'amountMinor': 1250, 'merchant': 'Synthetic Cafe', 'currency': 'AUD',
             'occurredAt': '2026-12-13T13:30:00Z'}
    call(events, key, event, expect=403)
    call(test, key, {})
    check(call('/expenses', user) == [] and call(inbox, user)['pendingCount'] == 0, 'tests outside ledger')
    summary = call(status, user)
    check(summary['devices'][0]['testedAt'] and not summary['devices'][0]['firstEventAt'], 'test is not first tap')
    check(all(secret not in json.dumps(summary) for secret in app.secret_values), 'no secret in status')
    print('PASS verified-only issuance, expiry, concurrent exchange, scope, test isolation')

    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        receipts = list(pool.map(lambda _: call(events, key, event), range(6)))
    receipt = receipts[0]
    check(receipt['result'] == 'PENDING' and all(item == receipt for item in receipts), 'stable replay receipt')
    call(events, key, dict(event, amountMinor=1251), expect=409)
    call(events, key, dict(event, card='reject'), expect=400)
    call(events, key, {'eventId': str(uuid.uuid4()), 'source': 'APPLE_WALLET'}, expect=422)
    pending = call(inbox, user)
    check(len(pending['items']) == 1 and pending['items'][0]['date'] == '2026-12-14', 'Sydney date')
    check(pending['items'][0]['category'] == 'COFFEE' and not call('/expenses', user), 'pending budget exclusion')
    check(not call(inbox, other)['items'], 'private inbox')
    path = events + '/' + receipt['receipt']
    review = {'date': '2026-12-14', 'merchant': event['merchant'], 'currency': 'AUD',
              'amountMinor': 1300, 'category': 'GROCERIES', 'refund': False, 'remember': True}
    call(path + '/confirm', other, review, expect=404)
    call(path + '/dismiss', other, {}, expect=404)
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda _: call(path + '/confirm', user, review, expect=204), range(4)))
    paid = call('/expenses', user)
    check(len(paid) == 1 and paid[0]['payments'][0]['amountCents'] == 1300, 'confirmation booked exactly once')
    check(call(events, key, event) == receipt, 'replay after confirmation')
    call(path + '/undo', other, {}, expect=404)
    call(path + '/undo', user, {}, expect=204)
    call(path + '/undo', user, {}, expect=204)
    check(call(events, key, event) == receipt and not call('/expenses', user), 'undo tombstone')
    print('PASS concurrent taps and confirmations, idempotency, ownership, local date, undo')

    call(endpoint, user, {'directBook': True}, method='PATCH', expect=204)
    sql(f"INSERT INTO user_preferences(user_seq,time_zone) VALUES ({uid},'Australia/Perth') "
        "ON CONFLICT(user_seq) DO UPDATE SET time_zone='Australia/Perth';")
    tap = dict(event, eventId=str(uuid.uuid4()))
    booking = call(events, key, tap)
    check(booking['result'] == 'BOOKED', 'explicit direct-book opt-in')
    charge = call('/expenses', user)[0]
    check(charge['date'] == '2026-12-13' and charge['category'] == 'GROCERIES', 'Perth date and merchant memory')
    call(events, key, dict(tap, eventId=str(uuid.uuid4())))
    near = call(inbox, user)['items'][0]
    check(near['reason'] == 'DUPLICATE', 'similar separate tap flagged')
    call(events + '/' + near['id'] + '/confirm', user, review, expect=204)
    check(len(call('/expenses', user)) == 2, 'allowed intentional second payment')
    charge['title'] = 'User correction'
    call('/expenses/' + charge['id'], user, charge, 'PUT')
    call(events + '/' + booking['receipt'] + '/undo', user, {}, expect=409)
    for missing in ('amountMinor', 'currency', 'merchant', 'occurredAt'):
        partial = dict(event, eventId=str(uuid.uuid4()))
        del partial[missing]
        receipt = call(events, key, partial)
        check(receipt['result'] == 'PENDING', 'missing field ' + missing)
        call(events + '/' + receipt['receipt'] + '/dismiss', user, {}, expect=204)
    for cents, currency in ((-150, 'AUD'), (2000, 'USD')):
        detail = dict(event, eventId=str(uuid.uuid4()), amountMinor=cents, currency=currency)
        receipt = call(events, key, detail)
        check(receipt['result'] == 'PENDING', 'foreign/refund')
        call(events + '/' + receipt['receipt'] + '/confirm', user,
             dict(review, currency=currency, amountMinor=abs(cents), refund=cents < 0, remember=False), expect=204)
    rows = call('/financial-entries', user)
    check(any(row['classification'] == 'REFUND' for row in rows), 'refund classification')
    check(any(row['currency'] == 'USD' and row['convertedAudCents'] is None for row in rows), 'no false FX')
    print('PASS opt-in booking, duplicates, merchant rules, DST zones, edited records, FX, refund')

    rotated = call(issue, user, {'replacesId': did})
    newer = call(pair, body={'code': rotated['code']})
    app.secret_values.extend([rotated['code'], newer['token']])
    call(test, key, {})
    call(test, newer['token'], {})
    call(test, key, {}, expect=401)
    call(events, newer['token'], dict(event, eventId=str(uuid.uuid4())))
    new_endpoint = '/autopay/devices/' + newer['deviceId']
    sql(f"UPDATE user_info SET account_status='DISABLED' WHERE seq={uid};")
    call(test, newer['token'], {}, expect=401)
    sql(f"UPDATE user_info SET account_status='ACTIVE' WHERE seq={uid};")
    for _ in range(10):
        outcome, _ = call(pair, body={'code': 'bad'}, expect=None)
        if outcome == 429:
            break
    check(outcome == 429, 'bounded bad pairing attempts')
    app.start(False)
    call(test, newer['token'], {}, expect=503)
    call(issue, user, {}, expect=503)
    check(call(inbox, user)['pendingCount'] == 1, 'paused preserves inbox')
    call(new_endpoint, user, method='DELETE', expect=204)
    app.start()
    call(test, newer['token'], {}, expect=401)
    check(sql(f"SELECT count(*) FROM autopay_device WHERE user_seq={uid} AND revoked_at IS NULL;") == '0', 'revoked')
    app.stop()
    logs = (app.work / 'app.log').read_text()
    check(all(value not in logs for value in app.secret_values + ['Synthetic Cafe']), 'no credentials or merchant in log')
    print('PASS staged rotation, disabled account, throttling, pause, revoke, server log privacy')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--jar', type=Path)
    args = parser.parse_args()
    jar = args.jar or next(p for p in (ROOT / 'backend/build/libs').glob('*.jar') if 'plain' not in p.name)
    with tempfile.TemporaryDirectory(prefix='et-autopay-') as temp:
        app = Isolated(Path(temp), jar.resolve(strict=True))
        app.create()
        try:
            app.start()
            exercise(app)
        finally:
            app.stop()
            app.run('pg_ctl', '-D', str(app.pg), '-m', 'fast', '-w', 'stop')


if __name__ == '__main__':
    main()
