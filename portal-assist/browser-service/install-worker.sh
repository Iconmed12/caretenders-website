#!/usr/bin/env bash
set -euo pipefail
umask 077
if [[ "$(id -u)" != 0 ]]; then echo "Run as root in the existing DigitalOcean console."; exit 1; fi
cd /opt/cana-browser
test -s signing.key
test -s seccomp.json
docker image inspect cana-browser:initial >/dev/null
if docker container inspect cana-browser-worker >/dev/null 2>&1; then echo "Existing worker found; no change made."; exit 1; fi
# Only replace the exact placeholder installed for this dedicated worker domain.
expected='portal-worker.getcana.co.uk{respond/health"TLSready"200respond503}'
if [[ "$(tr -d '[:space:]' </etc/caddy/Caddyfile)" != "$expected" ]]; then
  echo "Caddy configuration has changed; stopping without changing it."
  exit 1
fi
build=$(mktemp -d /opt/cana-browser/install.XXXXXXXX)
created=0
changed=0
success=0
cleanup(){
  local code=$?
  if [[ $success = 0 ]]; then
    if [[ $changed = 1 ]]; then cp "$build/Caddyfile.original" /etc/caddy/Caddyfile; systemctl reload caddy || true; fi
    if [[ $created = 1 ]]; then docker rm -f cana-browser-worker >/dev/null || true; fi
  fi
  rm -rf "$build"
  return "$code"
}
trap cleanup EXIT
src='https://raw.githubusercontent.com/Iconmed12/caretenders-website/01c88614f3918968db03d7f955ea3554b9c3e1dd/portal-assist/browser-service'
for f in auth.js sessions.js chromium.js server.js client.js service.test.js; do
  curl --proto '=https' --tlsv1.2 -fsSLo "$build/$f" "$src/$f"
done
(cd "$build"; sha256sum -c <<'CHECKSUMS'
1028b981a3240ac40050bc68839c6f24e43c22938d514cf3185da16843e063ae  auth.js
cef1540d729505ddb33d7c79b1da22b70f0f3d80c452836282f328061443da99  sessions.js
d129cf3488d01b66dfa339bd407a03a16cd401f8156fa9edfa4d154b2730258c  chromium.js
ee01e544ee9489f158cfabfc7b76dad4da66c951a9790b53e14c1d45a4230f5e  server.js
491a2745222c714963937aef939e948e69bdbda27480522aa0547daf4e132ac7  client.js
db978f93d50cfe727166d35f872a3ccdf81e08b1530b213a8cfd090353b0ac09  service.test.js
CHECKSUMS
)
chmod 0644 "$build"/*.js
cat > "$build/Dockerfile" <<'DOCKERFILE'
FROM cana-browser:initial
WORKDIR /app
COPY auth.js sessions.js chromium.js server.js client.js service.test.js ./
USER node
CMD ["node","server.js"]
DOCKERFILE
docker build --network none -t cana-browser:worker "$build"
docker run --rm --network none --security-opt seccomp=/opt/cana-browser/seccomp.json cana-browser:worker node --test service.test.js
# Keep the signing key out of the command line/output. The root-only temporary
# env file is deleted automatically when the script exits.
key=$(cat signing.key)
[[ "$key" =~ ^[0-9a-fA-F]{64}$ ]] || { echo 'Invalid signing key format'; exit 1; }
printf 'CANA_BROWSER_SIGNING_KEY=%s\nPORTAL_ASSIST_PROVIDER_AUTHORISED=false\nPORT=8080\nBIND_HOST=0.0.0.0\n' "$key" > "$build/worker.env"
unset key
created=1
docker run -d --name cana-browser-worker --restart unless-stopped \
  --env-file "$build/worker.env" -p 127.0.0.1:8080:8080 \
  --security-opt seccomp=/opt/cana-browser/seccomp.json --security-opt no-new-privileges \
  --cap-drop ALL --memory 1g --pids-limit 256 --read-only \
  --tmpfs /tmp:rw,nosuid,nodev,size=256m --shm-size=128m cana-browser:worker >/dev/null
for i in {1..15}; do
  if curl -fsS http://127.0.0.1:8080/health > "$build/health.json"; then break; fi
  sleep 1
done
grep -qx '{"ok":true}' "$build/health.json"
cp /etc/caddy/Caddyfile "$build/Caddyfile.original"
cat > "$build/Caddyfile" <<'CADDY'
portal-worker.getcana.co.uk {
  @worker {
    path /health /ready /sessions /status /frame /input /disconnect
  }
  handle @worker {
    reverse_proxy 127.0.0.1:8080
  }
  handle {
    respond 404
  }
}
CADDY
caddy validate --config "$build/Caddyfile" --adapter caddyfile
changed=1
cp "$build/Caddyfile" /etc/caddy/Caddyfile
systemctl reload caddy
# Require a signed request over the actual public HTTPS route. Do not open a
# browser or send any real account information. Also reject unsigned requests.
python3 - <<'PYTHON'
import hashlib,hmac,json,pathlib,secrets,time,urllib.request,urllib.error
base='https://portal-worker.getcana.co.uk'
path='/ready'
body=json.dumps({'userId':'00000000-0000-4000-8000-000000000001','orgId':'00000000-0000-4000-8000-000000000002'},separators=(',',':')).encode()
with urllib.request.urlopen(base+'/health',timeout=10) as r:
    assert json.load(r)=={'ok':True},'Worker health check failed'
try:
    urllib.request.urlopen(urllib.request.Request(base+path,data=body,headers={'Content-Type':'application/json'}),timeout=10)
except urllib.error.HTTPError as e:
    assert e.code==401,'Unsigned request not rejected'
else:
    raise RuntimeError('Unsigned request unexpectedly accepted')
key=bytes.fromhex(pathlib.Path('/opt/cana-browser/signing.key').read_text().strip())
now=str(int(time.time()*1000)); nonce=secrets.token_hex(24)
canonical='\n'.join(['POST',path,now,nonce,hashlib.sha256(body).hexdigest()]).encode()
signature=hmac.new(key,canonical,hashlib.sha256).hexdigest()
req=urllib.request.Request(base+path,data=body,headers={'Content-Type':'application/json','X-Cana-Time':now,'X-Cana-Nonce':nonce,'X-Cana-Signature':signature})
with urllib.request.urlopen(req,timeout=10) as r:
    assert json.load(r)=={'available':False,'session':None},'Worker is not in safe disabled mode'
PYTHON
success=1
echo 'CANA WORKER INSTALLED - HTTPS AND SIGNATURE VERIFIED - EXTERNAL ACCESS OFF'
