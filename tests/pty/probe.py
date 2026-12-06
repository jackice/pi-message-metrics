#!/usr/bin/env python3
"""F2 H0: real Pi in isolated tmux PTYs; no credentials or remote providers."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile
import time

HERE = Path(__file__).resolve().parent
TYPE = 'jackice.message-metrics.v1'


def records(path):
    return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []


def wait(predicate):
    deadline = time.monotonic() + 7
    while time.monotonic() < deadline:
        result = predicate()
        if result:
            return result
        time.sleep(.04)
    raise AssertionError('Timed out waiting for PTY state')


def canonical(obj):
    if isinstance(obj, dict):
        return {k: ('faux:<registration>' if k == 'api' and isinstance(v, str) and v.startswith('faux:') else canonical(v))
                for k, v in obj.items() if k not in {'timestamp', 'durationMs', 'responseId'}}
    if isinstance(obj, list):
        return [canonical(v) for v in obj]
    return obj


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--install', type=Path, default=Path.home() / '.local/share/pi-h0/pi-1.8.0')
    ap.add_argument('--out', type=Path, required=True)
    ap.add_argument('--candidate', type=Path, nargs='?', const=Path('/dev/null'),
                    help='检验已安装的候选入口；省略路径运行未安装对照')
    ap.add_argument('--long', action='store_true', help='对同一候选运行 100/500/1000 条历史的 F2-LONG')
    ap.add_argument('--resume-perf', action='store_true', help='用 1000 条历史和 500 条统计测重启恢复')
    args = ap.parse_args()
    if args.long and args.candidate in (None, Path('/dev/null')):
        ap.error('--long 需要已安装的 --candidate 入口')
    if args.resume_perf and not args.long:
        ap.error('--resume-perf 需要 --long 的历史夹具')
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    install = args.install.resolve()
    node_modules = install / 'node_modules'
    package = node_modules / '@earendil-works/pi-coding-agent'
    pi = node_modules / '.bin/pi'
    version = subprocess.check_output([pi, '--version'], text=True).strip()
    assert version == '1.8.0', version
    report = {}
    with tempfile.TemporaryDirectory(prefix='f2-pty-') as tmp:
        root = Path(tmp)
        cwd = root / 'work'
        cwd.mkdir()
        (root / 'node_modules').symlink_to(node_modules, target_is_directory=True)
        for ext in [*HERE.glob('*.ts'), HERE / 'fail-append.cjs']:
            shutil.copy(ext, root)
        env = {k: os.environ[k] for k in ('PATH', 'USER', 'LOGNAME', 'LANG') if k in os.environ}
        env.update(HOME=str(root), TMPDIR=str(root), TERM='xterm-256color')
        socket = str(root / 'tmux.sock')

        def tmux(*argv):
            return subprocess.check_output(['tmux', '-S', socket, *argv], text=True, env=env)

        def run(name, mode, order, *, state='enabled', width=80, resume=None, tree=False, retain=True):
            case = root / name
            case.mkdir()
            agent = case / 'agent'
            agent.mkdir()
            (agent / 'settings.json').write_text(json.dumps({'compaction': {'enabled': False, 'keepRecentTokens': 0}, 'retry': {'enabled': False},
                'quietStartup': True, 'theme': 'dark', 'treeFilterMode': 'all', 'branchSummary': {'skipPrompt': True}}))
            log = case / 'events.jsonl'
            session = case / 'session.jsonl'
            if resume:
                shutil.copy(resume, session)
            raw, done, go = (case / k for k in ('raw', 'exit', 'go'))
            cmd = [pi, '--agent-dir', agent, '--session', session, '--offline', '--no-mcp', '--no-extensions', '--no-skills',
                   '--no-themes', '--no-context-files', '--model', 'f2-pty-local/local',
                   '-e', root / 'provider.ts']
            for ext in order:
                if ext == 'candidate':
                    if args.candidate != Path('/dev/null'):
                        cmd += ['-e', args.candidate.resolve()]
                    continue
                cmd += ['-e', root / (ext + '.ts')]
            if state == 'disabled':
                (agent / 'pi-message-metrics.json').write_text('{"enabled":false}')
            child_env = ['env', '-u', 'TMUX', '-u', 'TMUX_PANE', f'F2_LOG={log}', f'F2_CASE={mode}', f'F2_METRICS={state}']
            if mode == 'disk-fail':
                child_env += [f'F2_SESSION={session}', f'NODE_OPTIONS=--require={root / "fail-append.cjs"}']
            command = (f'while [ ! -f {shlex.quote(str(go))} ]; do sleep .03; done; '
                       + shlex.join([*child_env, *map(str, cmd)])
                       + f'; echo $? > {shlex.quote(str(done))}; sleep 9')
            tmux('-f', '/dev/null', 'new-session', '-d', '-s', name, '-x', str(width), '-y', '38', '-c', str(cwd), command)
            if retain:
                tmux('pipe-pane', '-t', name, 'cat > ' + shlex.quote(str(raw)))
            started = time.monotonic()
            go.touch()
            screen = lambda: tmux('capture-pane', '-p', '-t', name)
            keys = lambda *v: tmux('send-keys', '-t', name, *v)
            try:
                if not resume:
                    wait(lambda: 'f2-pty' in screen() or '────' in screen())
                    keys('probe', 'Enter')
                    if mode == 'abort':
                        wait(lambda: any(e['event'] == 'request' for e in records(log)))
                        keys('Escape')
                    if mode == 'disk-fail':
                        wait(lambda: raw.exists() and b'EISDIR' in raw.read_bytes())
                        keys('retry', 'Enter')
                        wait(lambda: sum(e['event'] == 'request' for e in records(log)) == 2)
                    wait(lambda: any(e['event'] == 'settled' for e in records(log)))
                    wait(lambda: '────' in screen())
                else:
                    if mode == 'resume-perf':
                        def startup_event():
                            if '────' in screen():
                                return next((event for event in records(log) if event['event'] == 'startup'), None)
                            return None
                        startup = wait(startup_event)
                        startup_ms = (time.monotonic() - started) * 1000
                        rss_kib = int(subprocess.check_output(['ps', '-o', 'rss=', '-p', str(startup['pid'])], text=True).strip())
                    else:
                        wait(lambda: '────' in screen())
                    if mode == 'long':
                        for turn in range(1, 32):
                            keys('bench', 'Enter')
                            wait(lambda: sum(e['event'] == 'settled' for e in records(log)) >= turn)
                    elif mode == 'compact':
                        keys('/compact', 'Enter')
                        wait(lambda: any(e['event'] == 'compacted' for e in records(log)))
                        keys('after compact', 'Enter')
                        wait(lambda: any(e['event'] == 'settled' for e in records(log)))
                if mode != 'resume-perf':
                    time.sleep(.15)
                frames = {'main': screen()}
                if tree:
                    keys('/tree', 'Enter')
                    wait(lambda: 'jackice.message-metrics.v1' in screen())
                    frames['selector'] = screen()
                    keys('Up', 'Up', 'Up', 'Enter')
                    wait(lambda: any(e['event'] == 'tree' for e in records(log)))
                    time.sleep(.12)
                    frames['ancestor'] = screen()
                    keys('/tree', 'Enter')
                    wait(lambda: 'jackice.message-metrics.v1' in screen())
                    keys('Down', 'Down', 'Down', 'Enter')
                    wait(lambda: sum(e['event'] == 'tree' for e in records(log)) == 2)
                    time.sleep(.12)
                    frames['returned'] = screen()
                keys('C-d')
                wait(done.exists)
                code = int(done.read_text())
                assert code == 0, (name, code)
                report[name] = {'exit': code, 'width': width}
                if mode == 'resume-perf':
                    report[name].update(startup_ms=startup_ms, rss_kib=rss_kib)
                return records(session), records(log), frames
            finally:
                if retain:
                    target = out / name
                    target.mkdir(exist_ok=True)
                    frames_to_save = frames if 'frames' in locals() else {'partial': screen()}
                    for key, value in frames_to_save.items():
                        (target / (key + '.screen')).write_text(value.replace(str(root.resolve()), '<probe>')
                            .replace(tmp, '<probe>').replace(str(install), '<pi-install>').replace(str(Path.home()), '<home>'))
                    for src, filename in [(raw, 'raw.ansi'), (log, 'events.jsonl'), (session, 'session.jsonl'), (done, 'exit.txt')]:
                        if src.exists():
                            (target / filename).write_bytes(src.read_bytes().replace(str(root.resolve()).encode(), b'<probe>')
                                .replace(tmp.encode(), b'<probe>').replace(str(install).encode(), b'<pi-install>')
                                .replace(str(Path.home()).encode(), b'<home>'))
                tmux('kill-session', '-t', name)

        def select(events, kind):
            return [e for e in events if e['event'] == kind]

        def metrics(entries):
            return [e for e in entries if e.get('customType') == TYPE and e.get('data', {}).get('output') == 123]

        def order_check(entries, events, saved=None):
            lookup = {e.get('id'): (i, e) for i, e in enumerate(entries)}
            boundaries = select(events, 'boundary')
            for i, (b, row) in enumerate(zip(boundaries, metrics(entries) if saved is None else saved, strict=True)):
                anchor, metric = b['assistant'], row['id']
                assert b['mode'] == 'tui' and b['anchorRole'] == 'message' and b['sameObject'], b
                assert row['data']['messageEntryId'] == anchor
                assert lookup[anchor][1]['message']['role'] == 'assistant'
                before = anchor
                for tool in b['tools']:
                    assert lookup[tool][1]['message']['role'] == 'toolResult'
                    assert lookup[before][0] < lookup[tool][0]
                    before = tool
                assert lookup[before][0] < lookup[metric][0]
                end = lookup[boundaries[i + 1]['assistant']][0] if i + 1 < len(boundaries) else len(entries)
                between = entries[lookup[before][0] + 1:end]
                assert [e['customType'] for e in between if e.get('customType', '').startswith('f2.other.')] == ['f2.other.a', 'f2.other.b']
                assert all(e['parentId'] == prev['id'] for prev, e in zip([lookup[before][1], *between], between))

        try:
            base, base_log, _ = run('base', 'main', ['other'])
            assert len(select(base_log, 'request')) == 3 and not metrics(base)

            def check_disk_failure(ext, select_metrics):
                entries, events, _ = run('disk-failure', 'disk-fail', [ext])
                first, synthetic_error, retried = select(events, 'boundary')
                assert [b['stop'] for b in (first, synthetic_error, retried)] == ['stop', 'error', 'stop']
                assert len(select(events, 'inject-eisdir')) == 1 and len(select(events, 'request')) == 2
                assert [e['data']['messageEntryId'] for e in select_metrics(entries)] == [synthetic_error['assistant'], retried['assistant']]
                assert len({first['assistant'], synthetic_error['assistant'], retried['assistant']}) == 3
                assert all(e['parentId'] == p['id'] for p, e in zip(entries[1:], entries[2:]))
                report['disk-failure'].update(lost_original_metrics=True, same_anchor_redelivery=False, new_turn_recovery=True)

            if args.candidate is not None:
                def saved_metrics(entries):
                    return [entry for entry in entries if entry.get('customType') == TYPE and
                            entry.get('data', {}).get('version') == 1 and entry.get('data', {}).get('output', -1) >= 0]

                for name, order in [('candidate-after', ['other', 'candidate']), ('candidate-before', ['candidate', 'other'])]:
                    entries, events, frames = run(name, 'main', [*order, 'audit'])
                    assistants = [entry for entry in entries if entry.get('message', {}).get('role') == 'assistant']
                    saved = saved_metrics(entries)
                    assert len(saved) == len(assistants) == 3, (name, len(saved), len(assistants))
                    assert [row['data']['messageEntryId'] for row in saved] == [a['id'] for a in assistants]
                    for row, assistant in zip(saved, assistants, strict=True):
                        assert row['data']['output'] == assistant['message']['usage']['output'], (row, assistant)
                    order_check(entries, events, saved)
                    assert canonical(select(base_log, 'request')) == canonical(select(events, 'request')), name
                    assert [e['continue'] for e in select(events, 'audit')] == [False, True, False]
                    assert frames['main'].count('⇤') == 3
                entries, events, _ = run('candidate-duplicate', 'duplicate', ['other', 'candidate', 'audit'])
                saved = saved_metrics(entries)
                order_check(entries, events, saved)
                assert [row['data']['output'] for row in saved] == [123, 123, 123]
                assert [e['drafts'].count(TYPE) for e in select(events, 'audit')] == [1, 1, 1]
                rows, _, _ = run('candidate-rows-seed', 'rows', ['candidate', 'other'])
                valid, = saved_metrics(rows)
                assert sum(entry.get('customType') == TYPE for entry in rows) == 3
                valid['data'] = {'version': 1, 'messageEntryId': valid['data']['messageEntryId'], 'requestStartedAt': 0}
                seed = root / 'candidate-rows.jsonl'
                seed.write_text(''.join(json.dumps(entry) + '\n' for entry in rows))
                for width, extra in [(80, 2), (8, 1)]:
                    measured = {}
                    for name, order, state in [('enabled', ['candidate'], 'enabled'), ('disabled', ['candidate'], 'disabled'),
                                               ('uninstalled', [], 'enabled')]:
                        entries, events, frames = run(f'candidate-rows-{width}-{name}', 'rows', order,
                                                      state=state, width=width, resume=seed)
                        assert entries == rows and not select(events, 'request')
                        lines = frames['main'].splitlines()
                        anchor = next(i for i, line in enumerate(lines) if 'ROWANS' in line)
                        tail = next(i for i, line in enumerate(lines[anchor:], anchor) if 'TAIL' in line)
                        measured[name] = tail - anchor
                    assert measured['enabled'] - measured['disabled'] == extra, measured
                    assert measured['disabled'] == measured['uninstalled'], measured
                    report[f'candidate-rows-{width}'] = measured
                seed = root / 'candidate-after/session.jsonl'
                entries, events, frames = run('candidate-tree', 'main', ['candidate'], resume=seed, tree=True)
                assert entries == records(seed) and not select(events, 'request')
                assert frames['ancestor'].count('⇤') + 1 == frames['returned'].count('⇤') == 3
                final_metric = saved_metrics(entries)[-1]
                assert [e['to'] for e in select(events, 'tree')] == [final_metric['data']['messageEntryId'], final_metric['id']]
                for status, stop in [('error', 'error'), ('abort', 'aborted')]:
                    entries, events, _ = run(f'candidate-{status}', status, ['candidate'])
                    boundary, = select(events, 'boundary')
                    assert boundary['stop'] == stop
                    assert [row['data']['messageEntryId'] for row in saved_metrics(entries)] == [boundary['assistant']]
                    assert select(events, 'settled')[0]['aborted'] == (status == 'abort')
                compact_base, compact_base_events, _ = run('candidate-compaction-off', 'compact', ['candidate'], state='disabled', resume=seed)
                compact_on, compact_on_events, _ = run('candidate-compaction-on', 'compact', ['candidate'], resume=seed)
                assert select(compact_on_events, 'compacted') == select(compact_base_events, 'compacted') == [
                    {'event': 'compacted', 'fromExtension': True}]
                assert canonical(select(compact_on_events, 'request')) == canonical(select(compact_base_events, 'request'))
                assert len(saved_metrics(compact_on)) == len(saved_metrics(compact_base)) + 1
                assert saved_metrics(compact_on)[-1]['data']['messageEntryId'] == select(compact_on_events, 'boundary')[0]['assistant']
                check_disk_failure('candidate', saved_metrics)
                if args.long:
                    history_source = records(root / 'candidate-after/session.jsonl')
                    selection = next(item for item in history_source if item.get('type') == 'thinking_level_change')
                    initial = [history_source[0], {**selection, 'parentId': None}]
                    user = next(item for item in history_source if item.get('message', {}).get('role') == 'user')
                    assistant = next(item for item in history_source if item.get('message', {}).get('stopReason') == 'stop')
                    for length in (100, 500, 1000):
                        history = list(initial)
                        parent = selection['id']
                        for n in range(length):
                            entry = user if n % 2 == 0 else assistant
                            entry_id = f'fixture-{n}'
                            history.append({**entry, 'id': entry_id, 'parentId': parent})
                            parent = entry_id
                            if n % 2:
                                metric_id = f'{entry_id}-metrics'
                                history.append({'id': metric_id, 'parentId': parent, 'type': 'custom', 'customType': TYPE,
                                                'timestamp': entry['timestamp'], 'data': {'version': 1, 'messageEntryId': entry_id, 'output': 10}})
                                parent = metric_id
                        seed = root / f'long-{length}.jsonl'
                        seed.write_text(''.join(json.dumps(item) + '\n' for item in history))
                        results = {}
                        for state in ('disabled', 'enabled'):
                            entries, events, _ = run(f'long-{length}-{state}', 'long', ['candidate'], state=state, resume=seed)
                            starts, ends = select(events, 'boundary'), select(events, 'settled')
                            assert len(starts) == len(ends) == len(select(events, 'request')) == 31
                            saved = saved_metrics(entries[len(history):])
                            assert [e['data']['messageEntryId'] for e in saved] == (
                                [e['assistant'] for e in starts] if state == 'enabled' else [])
                            durations = [end['at'] - start['at'] for start, end in zip(starts, ends, strict=True)]
                            results[state] = {'first_ms': durations[0], 'p95_ms': sorted(durations[1:])[28], 'samples_ms': durations[1:]}
                        off = results['disabled']['p95_ms']
                        assert results['enabled']['p95_ms'] - off <= max(5, .1 * off), (length, results)
                        report[f'long-{length}'] = results
                        if length == 1000 and args.resume_perf:
                            samples = {'enabled': [], 'disabled': []}
                            for i in range(35):
                                order = ('disabled', 'enabled') if i % 2 == 0 else ('enabled', 'disabled')
                                for state in order:
                                    name = f'resume-{state}-{i}'
                                    entries, events, _ = run(name, 'resume-perf', ['candidate'], state=state, resume=seed, retain=False)
                                    assert entries == history and not select(events, 'request'), (
                                        state, len(entries), len(history), select(events, 'request'),
                                        next(((j, actual, expected) for j, (actual, expected) in enumerate(zip(entries, history))
                                              if actual != expected), None), entries[len(history):])
                                    if i >= 5:
                                        samples[state].append(report[name])
                            p95 = {state: sorted(s['startup_ms'] for s in data)[28] for state, data in samples.items()}
                            assert p95['enabled'] - p95['disabled'] <= max(100, .1 * p95['disabled']), p95
                            report['resume-1000'] = {'p95_ms': p95,
                                'median_rss_kib': {state: sorted(s['rss_kib'] for s in data)[14] for state, data in samples.items()}}
                report['candidate_assertions_passed'] = True
                print('F2 候选的普通写入、视图、分支及真实落盘失败规则已验证')
                return
            for name, mode, order in [('other-first', 'main', ['other', 'metrics']),
                                      ('metrics-first', 'main', ['metrics', 'other']),
                                      ('duplicate', 'duplicate', ['other', 'metrics']),
                                      ('repeat', 'repeat', ['other', 'metrics'])]:
                entries, events, frames = run(name, mode, [*order, 'audit'])
                assert len(metrics(entries)) == 3
                assert metrics(entries)[-1]['id'] in select(events, 'settled')[0]['metrics']
                order_check(entries, events)
                assert canonical(select(base_log, 'request')) == canonical(select(events, 'request')), name
                observed = select(events, 'metrics-in' if order[0] == 'other' else 'other-in')
                assert any(e['continue'] for e in observed) == (order[0] == 'other'), observed
                final = select(events, 'audit')
                assert [e['continue'] for e in final] == [False, True, False]
                assert all(e['drafts'].count(TYPE) == 1 for e in final)
                assert all('bash' in e['activeTools'] and any(m.get('toolsAdded') for m in e['context']['messages'])
                    for e in select(events, 'request'))
                if name == 'repeat':
                    assert [e['assistant'] for e in observed] == [e['assistant'] for e in final for _ in range(2)]
                if name == 'metrics-first':
                    assert all(e['drafts'] == ['custom'] for e in observed), observed
                screen = frames['main']
                markers = ('TOOLPROBE', 'METRIC123', 'FIRSTANSWER', 'METRIC123', 'FINALANSWER', 'METRIC123')
                cursor = 0
                for marker in markers:
                    cursor = screen.index(marker, cursor) + len(marker)
                assert screen.count('METRIC123') == 3

            entries, events, _ = run('replacement-control', 'replace', ['metrics', 'other', 'audit'])
            assert not metrics(entries) and len(select(events, 'request')) == 3
            assert canonical(select(events, 'request')) == canonical(select(base_log, 'request'))
            assert [e['continue'] for e in select(events, 'audit')] == [False, True, False]
            entries, events, _ = run('invalid-preview', 'invalid', ['metrics', 'other'])
            first, second = select(events, 'boundary')
            assert first['tools'] and b'Invalid boundary entries' in (out / 'invalid-preview/raw.ansi').read_bytes()
            assert [e['data']['messageEntryId'] for e in metrics(entries)] == [second['assistant']]
            assert not any(e.get('type') == 'context_edit' for e in entries)
            entries, events, _ = run('repair', 'repair', ['metrics', 'other', 'audit'])
            assert b'Invalid boundary entries' in (out / 'repair/raw.ansi').read_bytes()
            order_check(entries, events)
            attempted = [e['assistant'] for e in select(events, 'metrics-in')]
            assert attempted[0] == attempted[1] == metrics(entries)[0]['data']['messageEntryId']

            for status in ('error', 'abort'):
                entries, events, _ = run(status, status, ['metrics'])
                assistant = [e for e in entries if e.get('message', {}).get('role') == 'assistant']
                ends = [e for e in select(events, 'message_end') if e['role'] == 'assistant']
                boundaries = select(events, 'boundary')
                assert len(assistant) == len(ends) == 1 and assistant[0]['message']['stopReason'] == {'error': 'error', 'abort': 'aborted'}[status]
                assert len(metrics(entries)) == len(boundaries)
                assert ends[0]['leaf'] != assistant[0]['id']
                if boundaries:
                    assert events.index(ends[0]) < events.index(boundaries[0]) < events.index(select(events, 'settled')[0])
                    assert boundaries[0]['assistant'] == assistant[0]['id']
                assert select(events, 'settled')[0]['aborted'] == (status == 'abort')
                report[status]['boundary_count'] = len(boundaries)

            rows, _, _ = run('rows-seed', 'rows', ['metrics', 'other'])
            assert len(metrics(rows)) == 1 and sum(e.get('customType') == TYPE for e in rows) == 3
            seed = root / 'rows-seed/session.jsonl'
            for width in (80, 8):
                measured = {}
                for name, order, state in [('enabled', ['metrics'], 'read-only'), ('disabled', ['metrics'], 'disabled'),
                                           ('uninstalled', [], 'read-only')]:
                    case = f'rows-{width}-{name}'
                    entries, events, frames = run(case, 'rows', order, state=state, width=width, resume=seed)
                    assert entries == rows and not select(events, 'request')
                    lines = frames['main'].splitlines()
                    anchor = next(i for i, line in enumerate(lines) if 'ROWANS' in line)
                    tail = next(i for i, line in enumerate(lines[anchor:], anchor) if 'TAIL' in line)
                    measured[name] = tail - anchor
                    if name == 'enabled':
                        renders = select(events, 'render')
                        assert {e['id'] for e in renders} == {metrics(rows)[0]['id']}
                        assert {e['width'] for e in renders} == {0, width}
                        assert all(e['rows'] == (e['width'] >= 9) for e in renders)
                        if width < 9:
                            assert 'METRIC' not in frames['main']
                    else:
                        assert not select(events, 'render') and 'METRIC' not in frames['main']
                    if width >= 9 and name == 'enabled':
                        assert lines[anchor + 1:anchor + 3] == ['', 'METRIC123']
                assert measured['enabled'] - measured['disabled'] == (2 if width >= 9 else 1), measured
                assert measured['disabled'] == measured['uninstalled'], measured
                report[f'rows-{width}'] = {'answer_to_tail_rows': measured}

            seed = root / 'other-first/session.jsonl'
            entries, events, frames = run('tree', 'main', ['metrics'], state='read-only', resume=seed, tree=True)
            assert entries == records(seed) and not select(events, 'request')
            assert frames['ancestor'].count('METRIC123') + 1 == frames['returned'].count('METRIC123') == 3
            assert 'FINALANSWER' in frames['ancestor'] and 'FINALANSWER' in frames['returned']
            final_metric = metrics(entries)[-1]
            assert [e['to'] for e in select(events, 'tree')] == [final_metric['data']['messageEntryId'], final_metric['id']]

            check_disk_failure('metrics', metrics)
            report['matrix_assertions_passed'] = True
        finally:
            subprocess.run(['tmux', '-S', socket, 'kill-server'], env=env, stderr=subprocess.DEVNULL)
            lock = install / 'package-lock.json'
            (out / 'report.json').write_text(json.dumps({'pi': version, 'node': subprocess.check_output(['node', '-v'], text=True).strip(),
                'tree': 'npm installation; no Git tree', 'pi_cli_sha256': digest(pi),
                'runtime_sha256': digest(package / 'dist/bundle/cli-runtime.js'), 'lock_sha256': digest(lock),
                'same_anchor_disk_retry_gate': 'BLOCKED' if args.candidate is None else 'OMISSION_ALLOWED', 'runs': report}, indent=2) + '\n')
    print('F2 PTY observations verified; same-anchor disk retry gate BLOCKED')


if __name__ == '__main__':
    main()
