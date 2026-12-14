#!/usr/bin/env python3
"""VPS-only controlled restoration. Never prints credentials, SQL rows or raw errors."""
import argparse
import collections
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys

STATE = Path('/root/coinrex-migration/phase3')
SOURCE = Path('/home/coinrex/.local/state/coinrex-migration/phase3/source.sql')
EXPECTED_HASH = 'be3996b7ed42748ffef081e567e3ba02b42426cad74739f8ca7137f74542efe0'


def identifier(value):
    if not re.fullmatch(r'[A-Za-z0-9_]+', value):
        raise RuntimeError('Unexpected SQL identifier')
    return '`' + value + '`'


def master_credentials():
    p = subprocess.run(['clpctl', 'db:show:master-credentials'], capture_output=True, text=True)
    values = {}
    for line in p.stdout.splitlines():
        m = re.match(r'^\|\s*(Host|User Name|Password|Port)\s*\| (.*?)\s*\|$', line)
        if m:
            values[m[1]] = m[2]
    if p.returncode or len(values) != 4:
        raise RuntimeError('Managed authentication lookup failed; output withheld')
    return values


class Database:
    def __init__(self):
        self.auth = master_credentials()

    def command(self, sql=None, database=None, user=None, password=None, source=None, program='mariadb', extra=None, as_site_user=False):
        env = os.environ.copy()
        env['MYSQL_PWD'] = password if password is not None else self.auth['Password']
        cmd = [program, '--host=127.0.0.1', '--port=' + self.auth['Port'], '--user=' + (user or self.auth['User Name'])]
        if program == 'mariadb':
            cmd += ['--batch', '--raw', '--skip-column-names', '--default-character-set=utf8mb4']
        cmd += extra or []
        if database:
            identifier(database)
            cmd += [database]
        if as_site_user:
            cmd = ['runuser', '-u', 'coinrex', '--'] + cmd
        if source:
            with open(source, 'rb') as data:
                p = subprocess.run(cmd, stdin=data, capture_output=True, env=env)
        else:
            p = subprocess.run(cmd, input=(sql or '').encode(), capture_output=True, env=env)
        if p.returncode:
            diagnostic = p.stderr.decode('utf8', 'replace')
            (STATE / 'last-database-error.log').write_text(diagnostic)
            os.chmod(STATE / 'last-database-error.log', 0o600)
            codes = re.findall(r'ERROR \d+ \([A-Z0-9]+\)(?: at line \d+)?', diagnostic)
            raise RuntimeError('Database operation failed: ' + ', '.join(codes or ['diagnostics withheld']))
        return p.stdout.decode('utf8')

    def sql(self, statement, database=None):
        return self.command(sql=statement, database=database)

    def create_empty(self, name):
        # No IF NOT EXISTS: an occupied target must fail rather than be overwritten.
        self.sql('CREATE DATABASE ' + identifier(name) + ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;')

    def import_scoped(self, name, source):
        username = 'cr_import_' + secrets.token_hex(5)
        password = secrets.token_hex(32)
        self.sql("CREATE USER '" + username + "'@'127.0.0.1' IDENTIFIED BY '" + password + "'; GRANT ALL PRIVILEGES ON " + identifier(name) + ".* TO '" + username + "'@'127.0.0.1';")
        try:
            self.command(database=name, user=username, password=password, source=source, as_site_user=True)
        finally:
            # Remove only the uniquely generated temporary importer, never a database.
            self.sql("DROP USER '" + username + "'@'127.0.0.1';")


def statements(text):
    """Split dump statements while respecting strings, identifiers and comments."""
    start = 0
    i = 0
    quote = None
    comment = None
    out = []
    while i < len(text):
        c = text[i]
        nxt = text[i + 1] if i + 1 < len(text) else ''
        if comment == 'line':
            if c == '\n':
                comment = None
                out.append(' ')
        elif comment == 'block':
            if c == '*' and nxt == '/':
                comment = None
                i += 1
                out.append(' ')
        elif quote:
            out.append(c)
            if c == '\\':
                if nxt:
                    out.append(nxt)
                    i += 1
            elif c == quote:
                if nxt == quote:
                    out.append(nxt)
                    i += 1
                else:
                    quote = None
        elif c in "'\"`":
            quote = c
            out.append(c)
        elif c == '/' and nxt == '*':
            comment = 'block'
            i += 1
        elif c == '#' or (c == '-' and nxt == '-' and (i + 2 == len(text) or text[i + 2].isspace())):
            comment = 'line'
            if c == '-':
                i += 1
        elif c == ';':
            value = ''.join(out).strip()
            if value:
                yield value
            out = []
        else:
            out.append(c)
        i += 1
    if quote or comment == 'block':
        raise RuntimeError('Unterminated dump string/comment')
    value = ''.join(out).strip()
    if value:
        yield value


def expected_inventory():
    data = SOURCE.read_bytes()
    if hashlib.sha256(data).hexdigest() != EXPECTED_HASH:
        raise RuntimeError('Source SHA-256 mismatch')
    tables = {}
    views = set()
    triggers = set()
    for sql in statements(data.decode('utf-8-sig')):
        create = re.match(r'CREATE TABLE(?: IF NOT EXISTS)?\s+`([A-Za-z0-9_]+)`', sql, re.I)
        if create:
            tables.setdefault(create[1], 0)
        insert = re.match(r'INSERT(?: IGNORE)? INTO\s+`([A-Za-z0-9_]+)`\s*(?:\([^)]*\))?\s*VALUES\s*', sql, re.I | re.S)
        if insert:
            name = insert[1]
            if name not in tables:
                raise RuntimeError('INSERT precedes recognized table schema')
            quote = None
            depth = 0
            count = 0
            i = insert.end()
            while i < len(sql):
                c = sql[i]
                nxt = sql[i + 1] if i + 1 < len(sql) else ''
                if quote:
                    if c == '\\':
                        i += 1
                    elif c == quote:
                        if nxt == quote:
                            i += 1
                        else:
                            quote = None
                elif c in "'\"`":
                    quote = c
                elif c == '(':
                    if depth == 0:
                        count += 1
                    depth += 1
                elif c == ')':
                    depth -= 1
                i += 1
            if quote or depth:
                raise RuntimeError('Unbalanced INSERT values')
            tables[name] += count
        elif re.match(r'(INSERT|REPLACE)\b', sql, re.I):
            raise RuntimeError('Unsupported row statement; manual review required')
        elif re.match(r'(USE|CREATE DATABASE|DROP DATABASE|TRUNCATE)\b', sql, re.I):
            raise RuntimeError('Cross-database or destructive statement rejected')
        view = re.match(r'CREATE\s+(?:OR REPLACE\s+)?VIEW\s+`([A-Za-z0-9_]+)`', sql, re.I)
        if view:
            views.add(view[1])
    return {'source_sha256': EXPECTED_HASH, 'tables': tables, 'views': sorted(views), 'triggers': sorted(triggers)}


def inventory(db, name):
    rows = db.sql("SELECT TABLE_NAME,TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_SCHEMA='" + name + "' ORDER BY TABLE_NAME;").splitlines()
    counts = {}
    views = []
    checks = []
    for line in rows:
        table, kind = line.split('\t')
        if kind == 'VIEW':
            views.append(table)
        else:
            counts[table] = int(db.sql('SELECT COUNT(*) FROM ' + identifier(table) + ';', name).strip())
        check = db.sql('CHECK TABLE ' + identifier(table) + ';', name)
        if not any(x.endswith('\tstatus\tOK') for x in check.splitlines()):
            checks.append(table)
    indexes = int(db.sql("SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='" + name + "';").strip())
    foreign_keys = db.sql("SELECT CONSTRAINT_NAME,TABLE_NAME,COLUMN_NAME,REFERENCED_TABLE_NAME,REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA='" + name + "' AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY CONSTRAINT_NAME,ORDINAL_POSITION;")
    grouped = collections.defaultdict(list)
    for line in foreign_keys.splitlines():
        constraint, child, col, parent, ref = line.split('\t')
        grouped[(constraint, child, parent)].append((col, ref))
    orphan_counts = {}
    for (constraint, child, parent), cols in grouped.items():
        joins = ' AND '.join('c.' + identifier(c) + '=p.' + identifier(r) for c, r in cols)
        present = ' AND '.join('c.' + identifier(c) + ' IS NOT NULL' for c, r in cols)
        query = 'SELECT COUNT(*) FROM ' + identifier(child) + ' c LEFT JOIN ' + identifier(parent) + ' p ON ' + joins + ' WHERE ' + present + ' AND p.' + identifier(cols[0][1]) + ' IS NULL;'
        orphan_counts[constraint] = int(db.sql(query, name).strip())
    trigger_names = db.sql("SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA='" + name + "' ORDER BY TRIGGER_NAME;").splitlines()
    json_probe = db.sql("SELECT JSON_VALID('{\"ok\":true}'),JSON_UNQUOTE(JSON_EXTRACT('{\"n\":7}', '$.n')),JSON_CONTAINS('[1,2]','2');", name).strip()
    return {'database': name, 'tables': counts, 'views': views, 'triggers': trigger_names, 'index_entries': indexes, 'foreign_keys': len(grouped), 'orphan_counts': orphan_counts, 'failed_table_checks': checks, 'json_probe_pass': json_probe == '1\t7\t1'}


def verify(expected, actual):
    if expected['tables'] != actual['tables']:
        mismatches = sorted(k for k in set(expected['tables']) | set(actual['tables']) if expected['tables'].get(k) != actual['tables'].get(k))
        raise RuntimeError('Table/row count mismatch: ' + ','.join(mismatches))
    if actual['failed_table_checks'] or any(actual['orphan_counts'].values()) or not actual['json_probe_pass']:
        raise RuntimeError('Table, foreign-key or JSON verification failed')


def main():
    os.umask(0o077)
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['rehearse', 'restore-production', 'inventory'])
    args = parser.parse_args()
    db = Database()
    if args.action == 'inventory':
        print(db.sql("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA ORDER BY SCHEMA_NAME;"))
        return
    expected = expected_inventory()
    (STATE / 'expected-inventory.json').write_text(json.dumps(expected, indent=2))
    target = 'coinrex_rehearsal_20261213' if args.action == 'rehearse' else 'coinrex_prod'
    if args.action == 'restore-production':
        previous = json.loads((STATE / 'rehearsal-success.json').read_text())
        if previous['source_sha256'] != EXPECTED_HASH:
            raise RuntimeError('Verified rehearsal is required')
    db.create_empty(target)
    db.import_scoped(target, SOURCE)
    actual = inventory(db, target)
    verify(expected, actual)
    actual['source_sha256'] = EXPECTED_HASH
    report = 'rehearsal-success.json' if args.action == 'rehearse' else 'production-success.json'
    (STATE / report).write_text(json.dumps(actual, indent=2))
    print(json.dumps({'status': 'PASS', 'database': target, 'tables': len(actual['tables']), 'rows': sum(actual['tables'].values()), 'views': len(actual['views']), 'triggers': len(actual['triggers']), 'index_entries': actual['index_entries'], 'foreign_keys': actual['foreign_keys'], 'row_counts_match': True, 'json_probe_pass': actual['json_probe_pass']}), flush=True)


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('FAIL: ' + str(exc), file=sys.stderr)
        sys.exit(1)
