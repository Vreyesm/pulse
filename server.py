#!/usr/bin/env python3
"""Read-only host monitor."""
import argparse
from collections import deque
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import platform
import signal
import threading
import time
import psutil
from integrations import DockerMonitor, agent_kind, hermes_snapshot
ROOT = Path(__file__).parent

class Sampler:
    def __init__(self):
        self.lock = threading.Lock()
        self.docker = DockerMonitor()
        self.history = deque(maxlen=900)
        self.latest = None
        self.error = False
        self.stop = threading.Event()
        self.previous = {}
        self.previous_disk = None
        self.previous_time = None
        self.cpu_model = platform.processor()
        try:
            for line in Path('/proc/cpuinfo').read_text().splitlines():
                if line.startswith('model name'):
                    self.cpu_model = line.split(':', 1)[1].strip()
                    break
        except OSError:
            pass

    def sample(self):
        now = time.monotonic()
        elapsed = now-self.previous_time if self.previous_time is not None else None
        cpu = psutil.cpu_percent(percpu=True)
        memory = psutil.virtual_memory()
        swap = psutil.swap_memory()
        net = psutil.net_io_counters(pernic=True)
        stats = psutil.net_if_stats()
        addresses = psutil.net_if_addrs()
        interfaces = []
        for name, counters in net.items():
            if name == 'lo' or name.startswith(('veth', 'docker', 'br-')):
                continue
            previous = self.previous.get(name)
            interfaces.append(dict(name=name, up=bool(stats.get(name) and stats[name].isup),
                addresses=[a.address for a in addresses.get(name, []) if a.family == 2],
                rx=max(0, counters.bytes_recv-previous.bytes_recv)/elapsed if elapsed and previous else None,
                tx=max(0, counters.bytes_sent-previous.bytes_sent)/elapsed if elapsed and previous else None,
                received=counters.bytes_recv, sent=counters.bytes_sent))
        disks = []
        seen = set()
        for part in psutil.disk_partitions():
            if part.device in seen or part.fstype in ('squashfs', 'tmpfs', 'overlay'):
                continue
            try:
                usage = psutil.disk_usage(part.mountpoint)
                disks.append(dict(device=part.device, mount=part.mountpoint, fs=part.fstype,
                    total=usage.total, used=usage.used, free=usage.free, percent=usage.percent))
                seen.add(part.device)
            except (OSError, PermissionError):
                continue
        io = psutil.disk_io_counters()
        read = write = None
        if io and self.previous_disk and elapsed:
            read = max(0, io.read_bytes-self.previous_disk.read_bytes)/elapsed
            write = max(0, io.write_bytes-self.previous_disk.write_bytes)/elapsed
        processes = []
        for process in psutil.process_iter(['pid', 'name', 'username', 'cpu_percent', 'memory_info', 'status', 'exe', 'cmdline', 'ppid', 'create_time']):
            try:
                info = process.info
                processes.append(dict(pid=info['pid'], name=info['name'] or '?', user=info['username'] or '?',
                    cpu=info['cpu_percent'] or 0, memory=info['memory_info'].rss if info['memory_info'] else 0,
                    status=info['status'], ppid=info['ppid'], started_at=info['create_time'],
                    agent=agent_kind(info['name'],info['exe'],info['cmdline'] or [])))
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                continue
        temperatures = []
        try:
            for chip, entries in psutil.sensors_temperatures().items():
                for entry in entries:
                    temperatures.append(dict(name=entry.label or chip, value=entry.current, high=entry.high))
        except (AttributeError, OSError):
            pass
        sample = dict(timestamp=time.time(), hostname=platform.node(), os=f'{platform.system()} {platform.release()}',
            cpu_model=self.cpu_model, cores=psutil.cpu_count(logical=False), threads=len(cpu),
            uptime=time.time()-psutil.boot_time(), cpu=sum(cpu)/len(cpu) if cpu else 0, per_cpu=cpu,
            load=list(os.getloadavg()), memory=dict(total=memory.total, used=memory.total-memory.available,
            available=memory.available, percent=memory.percent, cached=getattr(memory, 'cached', 0)),
            swap=dict(total=swap.total, used=swap.used, percent=swap.percent), disks=disks,
            disk_io=dict(read=read, write=write), interfaces=interfaces, temperatures=temperatures,
            docker=self.docker.snapshot(), agents=dict(processes=[p for p in processes if p['agent']], hermes=hermes_snapshot()),
            processes=processes, process_count=len(processes), warming_up=self.previous_time is None)
        point = dict(timestamp=sample['timestamp'], cpu=sample['cpu'], memory=memory.percent,
            rx=sum(x['rx'] or 0 for x in interfaces), tx=sum(x['tx'] or 0 for x in interfaces), read=read, write=write)
        self.previous, self.previous_disk, self.previous_time = net, io, now
        with self.lock:
            self.latest = sample
            self.history.append(point)
            self.error = False

    def run(self):
        while not self.stop.is_set():
            start = time.monotonic()
            try:
                self.sample()
            except Exception:
                import logging
                logging.exception('Sampling failed')
                with self.lock:
                    self.error = True
            self.stop.wait(max(.1, 2-(time.monotonic()-start)))

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, sampler, **kwargs):
        self.sampler = sampler
        super().__init__(*args, directory=str(ROOT/'static'), **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'")
        super().end_headers()

    def do_GET(self):
        if self.path.split('?')[0] == '/api/metrics':
            with self.sampler.lock:
                payload = dict(current=self.sampler.latest, history=list(self.sampler.history), error=self.sampler.error, interval=2)
            body = json.dumps(payload, allow_nan=False).encode()
            self.send_response(200 if payload['current'] and not payload['error'] else 503)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif self.path.split('?')[0] in ('/', '/index.html', '/app.js', '/style.css', '/preferences.js'):
            super().do_GET()
        else:
            self.send_error(404)

    def log_message(self, fmt, *args):
        if len(args) > 1 and str(args[1]) != '200':
            super().log_message(fmt, *args)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', action='append', help='Repeat for multiple addresses; default localhost')
    parser.add_argument('--port', type=int, default=8765)
    args = parser.parse_args()
    sampler = Sampler()
    servers = [ThreadingHTTPServer((host, args.port), partial(Handler, sampler=sampler)) for host in (args.host or ['127.0.0.1'])]
    threading.Thread(target=sampler.docker.run, daemon=True).start()
    threading.Thread(target=sampler.run, daemon=True).start()
    for server in servers:
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        print(f'Monitor: http://{server.server_address[0]}:{args.port}', flush=True)
    done = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: done.set())
    done.wait()
    sampler.stop.set()
    sampler.docker.stop.set()
    for server in servers:
        server.shutdown()
        server.server_close()

if __name__ == '__main__':
    main()
