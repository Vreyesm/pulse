"""Read-only integrations. Never return command arguments or conversation contents."""
from collections import deque
import re
import json
import os
from pathlib import Path
import sqlite3
import threading
import time


def docker_snapshot():
    path=Path('/run/pulse-docker/containers.json')
    try:
        value=json.loads(path.read_text())
        if time.time()-value.get('timestamp',0)>30:
            return dict(status='unavailable',containers=[],message='El recolector Docker dejó de actualizarse hace más de 30 segundos.')
        return value
    except FileNotFoundError:
        return dict(status='setup',containers=[],message='Falta instalar el recolector de Docker. La web no tiene acceso al socket: ejecuta el instalador local indicado en el README con sudo.')
    except (OSError,ValueError,TypeError):
        return dict(status='unavailable',containers=[],message='No se pudieron leer las métricas del recolector Docker.')

def docker_memory_bytes(value):
    """Docker CLI reports binary units; retain actual usage, not percentage of limit."""
    if not value:
        return None
    match=re.fullmatch(r'\s*([0-9]+(?:\.[0-9]+)?)\s*(B|[KMGTPE]i?B)\s*',value.split('/')[0],re.IGNORECASE)
    if not match:
        return None
    unit=match[2].upper()
    power=0 if unit=='B' else 'KMGTPE'.index(unit[0])+1
    return float(match[1])*(1024 if 'I' in unit else 1000)**power


class DockerMonitor:
    def __init__(self):
        self.lock=threading.Lock()
        self.value=dict(status='loading', message='Consultando Docker…', containers=[])
        self.stop=threading.Event()
        self.history={}
        self.last_timestamp=None
    def run(self):
        while not self.stop.is_set():
            result=docker_snapshot()
            self.record(result)
            self.stop.wait(5)
    def record(self,result):
        with self.lock:
            # A collector sample is recorded once, even if read repeatedly.
            timestamp=result.get('timestamp')
            if result['status']=='ok' and timestamp and timestamp!=self.last_timestamp:
                for c in result['containers']:
                    points=self.history.setdefault(c['id'],deque(maxlen=900))
                    points.append(dict(timestamp=timestamp,cpu=c.get('cpu'),
                        memory=docker_memory_bytes(c.get('memory'))))
                self.last_timestamp=timestamp
            cutoff=time.time()-1800
            for identity in list(self.history):
                points=self.history[identity]
                while points and points[0]['timestamp']<cutoff:
                    points.popleft()
                if not points:
                    del self.history[identity]
            self.value=result

    def snapshot(self):
        with self.lock:
            return dict(self.value,history={identity:list(points) for identity,points in self.history.items()})


def agent_kind(name, exe, args):
    """Match executable/script identities, never arbitrary prompt arguments or cwd."""
    if name in ('hermes', 'codex', 'codex-code-mode-host'):
        return 'Hermes' if name=='hermes' else 'Codex'
    executable=Path(exe or '').name
    if executable in ('codex', 'codex-code-mode-host', 'hermes'):
        return 'Hermes' if executable=='hermes' else 'Codex'
    if executable.startswith(('python', 'node')):
        for arg in ([args[2]] if len(args)>2 and args[1]=='-m' else args[1:2]):
            if Path(arg).name in ('hermes', 'hermes_cli.py', 'hermes_cli', 'codex', 'codex.js'):
                return 'Hermes' if 'hermes' in Path(arg).name else 'Codex'
    return None


def hermes_snapshot(home=None):
    home=Path(home or os.environ.get('HERMES_HOME', str(Path.home()/'.hermes')))
    result=dict(status='unavailable', message='No hay una base de estado de Hermes disponible.', sessions=[], active_turns=None, heartbeat_age=None)
    heartbeat=home/'state/gateway.heartbeat'
    try:
        result['heartbeat_age']=max(0,time.time()-heartbeat.stat().st_mtime)
    except OSError:
        pass
    db=home/'state.db'
    if not db.is_file():
        return result
    try:
        with sqlite3.connect(db.as_uri()+'?mode=ro',uri=True,timeout=.2) as con:
            con.execute('PRAGMA query_only=ON')
            con.row_factory=sqlite3.Row
            now=time.time()
            summary=con.execute('''SELECT COUNT(*) total,
                SUM(CASE WHEN last_activity_at >= ? THEN 1 ELSE 0 END) recent,
                SUM(COALESCE(input_tokens,0)) input_tokens, SUM(COALESCE(output_tokens,0)) output_tokens,
                SUM(COALESCE(tool_call_count,0)) tool_calls FROM sessions''',(now-86400,)).fetchone()
            result.update(dict(summary))
            rows=con.execute('''SELECT model,started_at,last_activity_at,ended_at,message_count,tool_call_count,
                input_tokens,output_tokens FROM sessions ORDER BY COALESCE(last_activity_at,started_at) DESC LIMIT 6''').fetchall()
            result['sessions']=[dict(r) for r in rows]
            try:
                result['active_turns']=con.execute('SELECT COUNT(*) FROM session_turn_leases WHERE expires_at > ?',(now,)).fetchone()[0]
            except sqlite3.Error:
                pass
            result.update(status='ok',message=None)
    except (sqlite3.Error,OSError,ValueError):
        result.update(status='unavailable',message='No se pudo leer el estado de Hermes; base ocupada o esquema incompatible.')
    return result
