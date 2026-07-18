#!/usr/bin/env bash
set -euo pipefail

detect_lan_ip() {
  local ip_address=""

  if command -v route >/dev/null 2>&1 && command -v ipconfig >/dev/null 2>&1; then
    local interface
    interface="$(route -n get default 2>/dev/null | awk '/interface:/{print $2; exit}')"
    if [[ -n "$interface" ]]; then
      ip_address="$(ipconfig getifaddr "$interface" 2>/dev/null || true)"
    fi
  elif command -v ip >/dev/null 2>&1; then
    ip_address="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") {print $(i+1); exit}}')"
  elif command -v hostname >/dev/null 2>&1; then
    ip_address="$(hostname -I 2>/dev/null | awk '{print $1}')"
  fi

  printf '%s' "$ip_address"
}

LAN_IP="${PUBLIC_HOST:-${1:-}}"
if [[ -z "$LAN_IP" ]]; then
  LAN_IP="$(detect_lan_ip)"
fi

case "$LAN_IP" in
  ""|127.*|169.254.*)
    echo "无法识别有效的内网 IPv4，请显式传入，例如：./scripts/start-lan.sh 192.168.1.20" >&2
    exit 1
    ;;
esac

if [[ ! "$LAN_IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
  echo "无效的 IPv4 地址：$LAN_IP" >&2
  exit 1
fi

echo "使用内网 IP：$LAN_IP"
PUBLIC_HOST="$LAN_IP" BIND_ADDRESS="0.0.0.0" docker compose up --build -d

echo
echo "中文学习控制台：http://$LAN_IP:9901"
echo "Mock Debugger：http://$LAN_IP:9902/default/debugger"
echo "同一局域网设备可直接打开以上地址。"
