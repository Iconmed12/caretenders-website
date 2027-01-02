#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /opt/cana-browser
[[ $(id -u) = 0 ]]
test -s signing.key
test -s seccomp-login.json
docker inspect cana-browser-worker >/dev/null
if docker inspect cana-browser-worker-before-persistent-connections >/dev/null 2>&1; then echo "Persistent connections upgrade has already been attempted; stopping without changes."; exit 1; fi
docker network inspect cana-login-net >/dev/null
iptables -C DOCKER-USER -s 172.30.230.0/28 -j CANA_LOGIN_OUT
iptables -C INPUT -s 172.30.230.0/28 -m conntrack --ctstate NEW -j DROP
build=$(mktemp -d /opt/cana-browser/persistent-login.XXXXXXXX)
stopped=0;renamed=0;success=0
cleanup(){
  local code=$?
  if [[ $success = 0 ]]; then
    if [[ $renamed = 1 ]]; then
      docker rm -f cana-browser-worker >/dev/null 2>&1 || true
      docker rename cana-browser-worker-before-persistent-connections cana-browser-worker
      docker start cana-browser-worker >/dev/null
    elif [[ $stopped = 1 ]]; then docker start cana-browser-worker >/dev/null; fi
  fi
  rm -rf "$build"
  return "$code"
}
trap cleanup EXIT
src='https://raw.githubusercontent.com/Iconmed12/caretenders-website/6a172df650ee15a34feca06bd72d60bb7dccdcd2/portal-assist/browser-service'
for f in auth.js sessions.js chromium.js server.js client.js service.test.js connection-store.js; do
  curl --proto '=https' --tlsv1.2 -fsSLo "$build/$f" "$src/$f"
done
(cd "$build"; sha256sum -c <<'CHECKSUMS'
1028b981a3240ac40050bc68839c6f24e43c22938d514cf3185da16843e063ae  auth.js
eb1e05f89bbf2d820137dff3510160139b4801efa91eb59f172168452ec8bf58  sessions.js
f4b44954087cddaba0fe225fe3e8c4182b6da174290b753fd1390e2125b17179  chromium.js
aa73b7e0573071f111102aeb15d0c280a092228323b0626973ff1db08e9d3836  server.js
5522d8910ecacf1b9323dd9960968bef1ac7da792ad771f666f08b563aefc2c9  client.js
c098092624240d07e60baed48f4c0b47d60507637db9db3049e9dfd5c03ffc59  service.test.js
5a8cc6340bad66c6e355bd4cac24192f6aa0a44d20a22f7f6444ff2427cb3a3e  connection-store.js
CHECKSUMS
)
chmod 0644 "$build"/*.js
cat > "$build/Dockerfile" <<'DOCKERFILE'
FROM cana-browser:verify-login
WORKDIR /app
COPY auth.js sessions.js chromium.js server.js client.js service.test.js connection-store.js ./
USER node
CMD ["node","server.js"]
DOCKERFILE
docker build --network none -t cana-browser:persistent-login "$build"
opts=(--security-opt seccomp=/opt/cana-browser/seccomp-login.json --security-opt no-new-privileges --cap-drop ALL --memory 1g --pids-limit 256 --read-only --tmpfs /tmp:rw,nosuid,nodev,size=512m --shm-size=128m -e HOME=/tmp -e XDG_CACHE_HOME=/tmp -e XDG_CONFIG_HOME=/tmp)
docker run --rm --network none "${opts[@]}" cana-browser:persistent-login node --test service.test.js
key=$(cat signing.key)
[[ "$key" =~ ^[0-9a-fA-F]{64}$ ]]
printf 'CANA_BROWSER_SIGNING_KEY=%s\nPORTAL_ASSIST_USER_LOGIN_ENABLED=true\nPORT=8080\nBIND_HOST=0.0.0.0\n' "$key" > "$build/worker.env"
# Keep the encryption key separate from the network signing key.
if [[ ! -f /opt/cana-browser/connections.key ]]; then
  openssl rand -hex 32 > /opt/cana-browser/connections.key
fi
chmod 600 /opt/cana-browser/connections.key
connection_key=$(cat /opt/cana-browser/connections.key)
[[ "$connection_key" =~ ^[0-9a-fA-F]{64}$ ]]
install -d -m 0700 -o 1000 -g 1000 /opt/cana-browser/connections
printf 'CANA_CONNECTION_KEY=%s\nCANA_CONNECTION_DIR=/connections\n' "$connection_key" >> "$build/worker.env"
unset key connection_key
docker stop cana-browser-worker >/dev/null
stopped=1
docker rename cana-browser-worker cana-browser-worker-before-persistent-connections
renamed=1
docker run -d --name cana-browser-worker --restart no --network cana-login-net \
  --mount type=bind,src=/opt/cana-browser/connections,dst=/connections --dns 1.1.1.1 --dns 1.0.0.1 --env-file "$build/worker.env" -p 127.0.0.1:8080:8080 \
  "${opts[@]}" cana-browser:persistent-login >/dev/null
for i in {1..15}; do
  if curl -fsS http://127.0.0.1:8080/health > "$build/health"; then break; fi
  sleep 1
done
grep -qx '{"ok":true}' "$build/health"
python3 - <<'PYTHON'
import hashlib,hmac,json,pathlib,secrets,time,urllib.request
base='https://portal-worker.getcana.co.uk'
actor={'userId':'00000000-0000-4000-8000-000000000001','orgId':'00000000-0000-4000-8000-000000000002'}
key=bytes.fromhex(pathlib.Path('/opt/cana-browser/signing.key').read_text().strip())
def call(path, **extra):
    body=json.dumps({**actor,**extra},separators=(',',':')).encode()
    now=str(int(time.time()*1000)); nonce=secrets.token_hex(24)
    data='\n'.join(['POST',path,now,nonce,hashlib.sha256(body).hexdigest()]).encode()
    sig=hmac.new(key,data,hashlib.sha256).hexdigest()
    req=urllib.request.Request(base+path,data=body,headers={'Content-Type':'application/json','X-Cana-Time':now,'X-Cana-Nonce':nonce,'X-Cana-Signature':sig})
    with urllib.request.urlopen(req,timeout=35) as r: return json.load(r)
assert call('/ready')=={'available':True,'session':None,'persistentSupported':True},'Persistent connection readiness failed'
session=None
try:
    data=call('/sessions');session=data['sessionId']
    frame=call('/frame',sessionId=session)
    assert frame['status']=='awaiting_login' and frame.get('image'), 'Login page unavailable'
    form=frame.get('loginForm',{})
    assert set(form)=={'username','password','submit'}, 'Actual ProContract login fields not recognised'
finally:
    if session: call('/disconnect',sessionId=session)
PYTHON
success=1
echo 'CANA PERSISTENT CONNECTIONS READY - SIGNED WORKER AND LOGIN VERIFIED'
