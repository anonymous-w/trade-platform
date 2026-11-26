#!/usr/bin/env bash
# One-time preparation of a fresh Ubuntu 24.04 VPS (XServer VPS 2 GB). Run as root:
#   bash vps-setup.sh platform.example.com
# Installs Docker Engine, adds 2 GB swap, sets the time zone to Japan, enables automatic security updates
# (without automatic reboots), opens only SSH/HTTP/HTTPS, creates the deploy user and the daily backup job.
# Safe to run again. See docs/VPS-DEPLOYMENT.md.
set -euo pipefail

DOMAIN="${1:-}"
APP_DIR=/opt/trade-platform
DEPLOY_USER=deploy
[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
[ -n "$DOMAIN" ] || { echo "Usage: bash $0 platform.example.com" >&2; exit 1; }
. /etc/os-release
[ "$ID" = ubuntu ] || { echo "This script supports Ubuntu only (found $ID)." >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "== System updates and time zone"
apt-get update -q
apt-get upgrade -yq
apt-get install -yq ca-certificates curl ufw unattended-upgrades cron
timedatectl set-timezone Asia/Tokyo

echo "== Automatic security updates (no automatic reboot)"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
cat > /etc/apt/apt.conf.d/51trade-platform <<'EOF'
Unattended-Upgrade::Automatic-Reboot "false";
EOF

echo "== Swap (2 GB) as a safety margin for the 2 GB plan"
if ! swapon --show=NAME --noheadings | grep -q '^/swapfile$'; then
  [ -f /swapfile ] || { fallocate -l 2G /swapfile; chmod 600 /swapfile; mkswap /swapfile > /dev/null; }
  if swapon /swapfile; then
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  else
    echo "WARNING: swap could not be enabled on this file system; continuing without it." >&2
    rm -f /swapfile
  fi
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/90-trade-platform.conf
sysctl -q -p /etc/sysctl.d/90-trade-platform.conf

echo "== Docker Engine (official repository)"
if ! command -v docker > /dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -yq docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
systemctl enable --now docker > /dev/null

echo "== Firewall: SSH, HTTP, HTTPS only"
ufw allow OpenSSH > /dev/null
ufw allow 80/tcp > /dev/null
ufw allow 443/tcp > /dev/null
ufw --force enable > /dev/null

echo "== Deploy user '$DEPLOY_USER' (same SSH key as root)"
id "$DEPLOY_USER" > /dev/null 2>&1 || useradd -m -s /bin/bash "$DEPLOY_USER"
usermod -aG docker "$DEPLOY_USER"
if [ -s /root/.ssh/authorized_keys ]; then
  install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
  install -m 600 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /root/.ssh/authorized_keys "/home/$DEPLOY_USER/.ssh/authorized_keys"
  # Key login only. Root keeps key login so the server panel's console and recovery still work.
  cat > /etc/ssh/sshd_config.d/90-trade-platform.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
  sshd -t && systemctl reload ssh
else
  echo "WARNING: /root/.ssh/authorized_keys is empty, so password login stays enabled." >&2
  echo "         Register an SSH key in the XServer panel, then run this script again." >&2
fi

echo "== Application folder $APP_DIR"
install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR" "$APP_DIR/backups" "$APP_DIR/incoming"
if [ ! -f "$APP_DIR/.env.vps" ]; then
  rnd() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
  printf 'SITE_DOMAIN=%s\nDB_PASSWORD=%s\nADMIN_USER=admin\nADMIN_PASSWORD=%s\nIMAGE_TAG=\nPREVIOUS_TAG=\n' \
    "${DOMAIN,,}" "$(rnd)" "$(rnd)" > "$APP_DIR/.env.vps"
  chown "$DEPLOY_USER:$DEPLOY_USER" "$APP_DIR/.env.vps"; chmod 600 "$APP_DIR/.env.vps"
fi

echo "== Daily backup 12:30 (Japan time)"
cat > /etc/cron.d/trade-platform <<EOF
# Daily database backup; scripts/vps.sh keeps 30 days + the first backup of 12 months.
30 12 * * * $DEPLOY_USER [ -x $APP_DIR/vps.sh ] && $APP_DIR/vps.sh backup > /dev/null 2>&1
EOF
chmod 644 /etc/cron.d/trade-platform
systemctl enable --now cron unattended-upgrades > /dev/null 2>&1

echo
printf '%s\n' "Done. Next, on the office PC: scripts\\vps-remote.ps1 -Action release -Server $DEPLOY_USER@<this server IP>"
docker --version; docker compose version; free -h | sed -n '1,3p'
