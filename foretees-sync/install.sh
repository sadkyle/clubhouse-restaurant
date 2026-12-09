#!/usr/bin/env bash
# One-time setup on the Pi. Run from this folder:  bash install.sh
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
ME="$(id -un)"
echo "Installing Chromium, a virtual screen and Node..."
sudo apt-get update -qq
sudo apt-get install -y chromium xvfb nodejs npm >/dev/null 2>&1 || sudo apt-get install -y chromium-browser xvfb nodejs npm
cd "$DIR"
npm install --omit=dev --no-audit --no-fund
if [ ! -f .env ]; then cp .env.example .env; fi
if ! grep -q '^FT_USER=.\+' .env; then
  read -rp "ForeTees pro shop username: " U
  read -rsp "ForeTees pro shop password: " P; echo
  grep -v '^FT_USER=\|^FT_PASS=' .env > .env.tmp || true
  { printf 'FT_USER=%s\n' "$U"; printf 'FT_PASS=%s\n' "$P"; cat .env.tmp; } > .env
  rm -f .env.tmp
fi
if ! grep -q '^DINING_USER=.\+' .env; then
  read -rp "ForeTees dining username: " U
  read -rsp "ForeTees dining password: " P; echo
  grep -v '^DINING_USER=\|^DINING_PASS=' .env > .env.tmp || true
  { printf 'DINING_USER=%s\n' "$U"; printf 'DINING_PASS=%s\n' "$P"; cat .env.tmp; } > .env
  rm -f .env.tmp
fi
chmod 600 .env
sed "s|__USER__|$ME|; s|__DIR__|$DIR|g" foretees-sync.service | sudo tee /etc/systemd/system/foretees-sync.service >/dev/null
sudo cp foretees-sync.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now foretees-sync.timer
echo
echo "Running a test pull now..."
xvfb-run -a node sync.mjs --check && echo "Test pull worked. It runs on its own every hour from 6am to 10pm." || echo "Test pull failed. Screenshots and the error are in $DIR/logs"
