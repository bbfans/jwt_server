#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:9901}"
ASSERTION_TYPE='urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
VERIFIER='jwt-learning-pkce-verifier-0123456789abcdefghijklmnopqrstuvwxyz'

json_field() {
  node -e 'const value=JSON.parse(process.argv[1])[process.argv[2]]; if (value !== undefined) process.stdout.write(String(value))' "$1" "$2"
}

decode_payload() {
  node -e 'console.log(JSON.stringify(JSON.parse(Buffer.from(process.argv[1].split(".")[1], "base64url")), null, 2))' "$1"
}

create_assertion() {
  if [[ -n "${CLIENT_PRIVATE_KEY_PATH:-}" || -f data/assertion-client-private.pem ]]; then
    ISSUER="$BASE_URL" node scripts/create-client-assertion.mjs
    return
  fi

  docker compose exec -T -e ISSUER="$BASE_URL" jwt-learning \
    node scripts/create-client-assertion.mjs
}

echo '1/7 health check'
curl -fsS "$BASE_URL/health"
echo

echo '2/7 authorization_code: login + PKCE -> code'
CHALLENGE="$(node -e 'console.log(require("node:crypto").createHash("sha256").update(process.argv[1]).digest("base64url"))' "$VERIFIER")"
HEADERS="$(mktemp)"
trap 'rm -f "$HEADERS"' EXIT
curl -fsS -D "$HEADERS" -o /dev/null -X POST "$BASE_URL/authorize" \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'response_type=code' \
  --data-urlencode 'client_id=learning-web' \
  --data-urlencode "redirect_uri=$BASE_URL/callback" \
  --data-urlencode 'username=alice' \
  --data-urlencode 'password=password123' \
  --data-urlencode 'scope=openid profile messages:read messages:write offline_access' \
  --data-urlencode "code_challenge=$CHALLENGE" \
  --data-urlencode 'code_challenge_method=S256' \
  --data-urlencode 'state=demo-state'
LOCATION="$(awk 'tolower($1) == "location:" {print $2}' "$HEADERS" | tr -d '\r')"
CODE="$(node -e 'process.stdout.write(new URL(process.argv[1]).searchParams.get("code"))' "$LOCATION")"
echo "redirect: $LOCATION"

echo '3/7 authorization_code: code -> access_token + refresh_token'
AUTH_RESPONSE="$(curl -fsS -X POST "$BASE_URL/token" \
  -u 'learning-web:web-secret' \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=authorization_code' \
  --data-urlencode "code=$CODE" \
  --data-urlencode "code_verifier=$VERIFIER" \
  --data-urlencode "redirect_uri=$BASE_URL/callback")"
ACCESS_TOKEN="$(json_field "$AUTH_RESPONSE" access_token)"
REFRESH_TOKEN="$(json_field "$AUTH_RESPONSE" refresh_token)"
decode_payload "$ACCESS_TOKEN"

echo '4/7 protected API: scope + iss/aud/signature validation'
curl -fsS "$BASE_URL/api/messages" -H "authorization: Bearer $ACCESS_TOKEN"
echo

echo '5/7 refresh_token: rotate persisted grant'
REFRESH_RESPONSE="$(curl -fsS -X POST "$BASE_URL/token" \
  -u 'learning-web:web-secret' \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=refresh_token' \
  --data-urlencode "refresh_token=$REFRESH_TOKEN" \
  --data-urlencode 'scope=messages:read')"
decode_payload "$(json_field "$REFRESH_RESPONSE" access_token)"

echo '6/7 client_credentials + client_secret'
SECRET_RESPONSE="$(curl -fsS -X POST "$BASE_URL/token" \
  -u 'service-secret:service-secret' \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=client_credentials' \
  --data-urlencode 'scope=messages:read messages:write')"
decode_payload "$(json_field "$SECRET_RESPONSE" access_token)"

echo '7/7 client_credentials + private_key_jwt client_assertion'
ASSERTION="$(create_assertion)"
ASSERTION_RESPONSE="$(curl -fsS -X POST "$BASE_URL/token" \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=client_credentials' \
  --data-urlencode 'client_id=service-assertion' \
  --data-urlencode "client_assertion_type=$ASSERTION_TYPE" \
  --data-urlencode "client_assertion=$ASSERTION" \
  --data-urlencode 'scope=messages:read')"
decode_payload "$(json_field "$ASSERTION_RESPONSE" access_token)"

echo 'demo complete'
