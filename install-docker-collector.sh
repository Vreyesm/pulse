#!/bin/sh
# Run once with sudo after inspecting the collector and unit.
set -eu
if [ "$(id -u)" != 0 ]; then
    echo 'Ejecuta este instalador con sudo.' >&2
    exit 1
fi
PROJECT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
command -v docker >/dev/null
install -d -o root -g root -m 0755 /opt/pulse-docker
install -o root -g root -m 0644 "$PROJECT_DIR/docker-collector.py" /opt/pulse-docker/collector.py
install -o root -g root -m 0644 "$PROJECT_DIR/pulse-docker.service" /etc/systemd/system/pulse-docker.service
systemctl daemon-reload
systemctl enable --now pulse-docker.service
echo 'Recolector instalado. Pulse leerá las métricas automáticamente.'
