# Pulse

Pulse is a read-only web dashboard for a Linux machine. It samples the host every two seconds and keeps up to 30 minutes of history in memory. Use it to investigate a CPU spike, find a memory-hungry process, or compare resource usage across Docker containers.

The server runs on Python with one runtime dependency, [psutil](https://github.com/giampaolo/psutil). The dashboard is in Spanish. Pulse serves the HTML, CSS, and JavaScript locally, with no build step, CDN, or external fonts.

[Quick start](#quick-start) · [Remote access](#remote-access) · [Dashboard](#dashboard) · [systemd](#systemd) · [Docker](#docker) · [Hermes and Codex](#hermes-and-codex) · [Development](#development)

## Quick start

You'll need Linux, Git, and Python 3 with `venv` and `pip`. On Debian or Ubuntu, install virtual environment support with `sudo apt install python3-venv` if needed.

```bash
git clone https://github.com/Vreyesm/pulse.git
cd pulse
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python server.py
```

Open [127.0.0.1:8765](http://127.0.0.1:8765) in your browser. Network and disk rates appear after the second sample. Press **Ctrl+C** to stop the server. You can use the host dashboard without Docker, Hermes, or Codex.

> [!WARNING]
> Pulse has no built-in authentication or TLS. Anyone who can reach the dashboard or `/api/metrics` can see the hostname, IP addresses, usernames, processes, mount points, and available integration metadata. Keep the default loopback binding. Remove sensitive details from screenshots and API responses before sharing them.

## Remote access

To monitor a remote machine, start Pulse on that machine and run the following command on your computer. Replace `user@server` with your SSH destination.

```bash
ssh -N -L 127.0.0.1:9876:127.0.0.1:8765 user@server
```

Open [127.0.0.1:9876](http://127.0.0.1:9876) on your computer while the tunnel is open. The dashboard port can stay closed to incoming network traffic on the server.

If you change the Pulse port with `--port`, replace `8765` in the tunnel command. Supplying `--host` overrides the default loopback address. Repeat it to listen on multiple addresses.

## Dashboard

The table uses the Spanish labels you'll see in the sidebar.

| View | What to look for |
| --- | --- |
| Vista general | Current CPU, memory, storage, and uptime at a glance. |
| Recursos | CPU and memory trends, load averages, and usage per logical CPU. |
| Red y discos | Traffic by network interface, filesystem capacity, aggregate disk read and write rates, and swap usage. |
| Procesos | Search by name, PID, or user. Sort by CPU, RAM, or PID. The table shows up to 100 rows. |
| Docker | Compare CPU and memory usage by container over 1, 5, 15, or 30 minutes. |
| Agentes IA | Inspect Hermes and Codex processes and recent activity recorded by Hermes. |

**Investigating a spike?** Select a time range and pause the dashboard to inspect the readings. Pausing freezes your browser view while the server keeps collecting samples. All browsers share the same history. Reloading the page preserves it, and restarting Pulse clears it. Theme and sidebar preferences stay in your browser.

A few details help explain the numbers you see.

- **CPU** — For a process or container, 100% means one logical CPU. Multithreaded workloads can exceed 100%.
- **Memory** — Pulse calculates used RAM as total minus available memory. Adding up resident memory across processes can count shared pages more than once.
- **Network and disk** — VPN traffic can appear on both the tunnel and the physical interface. Layered storage devices can also count the same I/O more than once.

## systemd

The [user service template](machine-monitor.service.example) assumes you cloned Pulse into `~/pulse`. Stop any manually started instance using the same port, then install the template.

```bash
mkdir -p ~/.config/systemd/user
cp -i machine-monitor.service.example ~/.config/systemd/user/pulse.service
```

If you cloned the project elsewhere, edit `WorkingDirectory` and `ExecStart` in the installed copy before starting the service.

```bash
systemctl --user daemon-reload
systemctl --user enable --now pulse.service
systemctl --user status pulse.service
```

The service starts with your user session. Read recent logs with `journalctl --user -u pulse.service -n 50`. To stop the service and disable automatic startup, run `systemctl --user disable --now pulse.service`.

## Docker

The web server reads a local JSON file. A separate collector runs `docker ps -a` and, when containers are running, `docker stats --no-stream`. The web server user needs no access to the Docker socket.

**The collector has privileged access to the Docker engine.** Review the [collector](docker-collector.py), [systemd unit](pulse-docker.service), and [installer](install-docker-collector.sh) before running the installer. The collector expects the Docker CLI at `/usr/bin/docker` and the socket at `/var/run/docker.sock`.

```bash
sudo ./install-docker-collector.sh
sudo systemctl status pulse-docker.service
```

The installer copies the collector to `/opt/pulse-docker/collector.py` and enables a system service. Local users can read `/run/pulse-docker/containers.json`, which contains short container IDs, names, images, states, and resource usage.

The collector waits five seconds between snapshots. Pulse marks data older than 30 seconds as stale. Gaps in the charts indicate missing readings or interruptions. Recreating a container gives it a new ID and starts a fresh history.

## Hermes and Codex

Pulse identifies agent processes by executable or script and omits command-line arguments from API responses. A running process can be idle.

Pulse opens the Hermes state database in read-only mode at `~/.hermes/state.db` or `$HERMES_HOME/state.db`. It displays session, token, and tool call counts, plus model and activity metadata for the six most recent sessions. It also checks the age of `state/gateway.heartbeat`. It does not query conversation titles or messages.

If the database is missing or its schema is incompatible, the rest of the dashboard continues to work.

## Development

Run the test suite from the project root after completing the quick start.

```bash
.venv/bin/python -m unittest discover -s tests -v
```

The tests use simulated data and temporary databases. They run without a Docker engine or a Hermes installation.

- [server.py](server.py) samples the host and serves the dashboard and metrics API.
- [integrations.py](integrations.py) tracks Docker history, identifies agent processes, and reads Hermes metadata.
- [static/](static/) contains the HTML, CSS, and JavaScript for the dashboard.

When reporting a bug, include reproduction steps and your Python and Linux versions. Use synthetic examples and review logs for sensitive data before sharing them.

## License

[MIT](LICENSE) © 2026 Vreyesm
