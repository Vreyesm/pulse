#!/usr/bin/python3
"""Privileged, fixed-purpose Docker reader. Installed root-owned, outside the web app."""
import json
import os
from pathlib import Path
import subprocess
import time

DEST=Path('/run/pulse-docker/containers.json')
ENV={'PATH':'/usr/bin:/bin','HOME':'/nonexistent','DOCKER_HOST':'unix:///var/run/docker.sock','LANG':'C.UTF-8'}

def query(*args):
    result=subprocess.run(['/usr/bin/docker',*args],env=ENV,cwd='/',capture_output=True,text=True,check=True,timeout=10)
    return [json.loads(line) for line in result.stdout.splitlines() if line.strip()]

def snapshot():
    containers=query('ps','-a','--no-trunc','--format','{{json .}}')
    stats={s['ID']:s for s in query('stats','--no-stream','--no-trunc','--format','{{json .}}')} if any(c['State']=='running' for c in containers) else {}
    rows=[]
    for c in containers:
        s=stats.get(c['ID'])
        rows.append(dict(id=c['ID'][:12],name=c['Names'],image=c['Image'],state=c['State'],detail=c['Status'],
            cpu=float(s['CPUPerc'].rstrip('%')) if s else None,memory=s['MemUsage'] if s else None,
            memory_percent=float(s['MemPerc'].rstrip('%')) if s else None))
    return dict(status='ok',timestamp=time.time(),containers=rows)

def main():
    while True:
        try:
            result=snapshot()
        except (OSError,ValueError,KeyError,subprocess.SubprocessError):
            result=dict(status='unavailable',timestamp=time.time(),containers=[],message='El recolector no pudo consultar Docker.')
        temp=DEST.with_suffix('.tmp')
        temp.write_text(json.dumps(result,allow_nan=False))
        os.chmod(temp,0o644)
        os.replace(temp,DEST)
        time.sleep(5)

if __name__=='__main__':
    main()
