#!/usr/bin/env bash
set -euo pipefail

MOCK_URL="${MOCK_URL:-http://localhost:9902/default}"
API_URL="${API_URL:-http://localhost:9901/api/mock-messages}"
APP_URL="${APP_URL:-${API_URL%/api/mock-messages}}"

json_field() {
  node -e 'const value=JSON.parse(process.argv[1])[process.argv[2]]; if (value !== undefined) process.stdout.write(String(value))' "$1" "$2"
}

show_token() {
  node -e 'console.log(JSON.stringify(JSON.parse(Buffer.from(process.argv[1].split(".")[1], "base64url")), null, 2))' "$1"
}

call_api() {
  curl -fsS "$API_URL" -H "authorization: Bearer $1"
  echo
}

echo '1/3 mock client_credentials'
CLIENT_RESPONSE="$(curl -fsS -X POST "$MOCK_URL/token" \
  -u 'mock-service:demo-secret' \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=client_credentials' \
  --data-urlencode 'scope=messages:read')"
CLIENT_TOKEN="$(json_field "$CLIENT_RESPONSE" access_token)"
show_token "$CLIENT_TOKEN"
call_api "$CLIENT_TOKEN"

echo '2/3 mock authorization_code'
AUTH_HEADERS="$(mktemp)"
trap 'rm -f "$AUTH_HEADERS"' EXIT
curl -fsS -D "$AUTH_HEADERS" -o /dev/null -X POST \
  "$MOCK_URL/authorize?response_type=code&client_id=mock-web&redirect_uri=$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$APP_URL/callback")&scope=openid%20messages%3Aread%20offline_access&state=mock-state&nonce=mock-nonce" \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'username=mock-user' \
  --data-urlencode 'claims={}'
AUTH_LOCATION="$(awk 'tolower($1) == "location:" {print $2}' "$AUTH_HEADERS" | tr -d '\r')"
AUTH_CODE="$(node -e 'process.stdout.write(new URL(process.argv[1]).searchParams.get("code"))' "$AUTH_LOCATION")"
echo "redirect: $AUTH_LOCATION"
CODE_RESPONSE="$(curl -fsS -X POST "$MOCK_URL/token" \
  -u 'mock-web:demo-secret' \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=authorization_code' \
  --data-urlencode "code=$AUTH_CODE" \
  --data-urlencode "redirect_uri=$APP_URL/callback")"
CODE_TOKEN="$(json_field "$CODE_RESPONSE" access_token)"
REFRESH_TOKEN="$(json_field "$CODE_RESPONSE" refresh_token)"
show_token "$CODE_TOKEN"
call_api "$CODE_TOKEN"

echo '3/3 mock refresh_token'
REFRESH_RESPONSE="$(curl -fsS -X POST "$MOCK_URL/token" \
  -u 'mock-web:demo-secret' \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=refresh_token' \
  --data-urlencode "refresh_token=$REFRESH_TOKEN")"
REFRESH_ACCESS_TOKEN="$(json_field "$REFRESH_RESPONSE" access_token)"
show_token "$REFRESH_ACCESS_TOKEN"
call_api "$REFRESH_ACCESS_TOKEN"

echo 'mock-oauth2-server demo complete'
