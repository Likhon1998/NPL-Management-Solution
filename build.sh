#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")"

echo "==> Pulling latest code"
git pull --ff-only

echo "==> Building image"
sudo DOCKER_BUILDKIT=1 docker compose build

echo "==> Starting containers"
sudo docker compose up -d --remove-orphans

echo "==> Status"
sudo docker compose ps

echo
echo "App should be available at http://$(hostname -I 2>/dev/null | awk '{print $1}'):${APP_PORT:-80}/"
echo "Demo login: admin / pass123"
