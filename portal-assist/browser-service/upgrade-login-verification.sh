#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /opt/cana-browser
[[ $(id -u) = 0 ]]
test -s signing.key
test -s seccomp-login.json
docker inspect cana-browser-worker >/dev/null
if docker inspect cana-browser-worker-before-login-verification >/dev/null 2>&1; then echo "Sign-in verification upgrade has already been attempted; stopping without changes."; exit 1; fi
docker network inspect cana-login-net >/dev/null
iptables -C DOCKER-USER -s 172.30.230.0/28 -j CANA_LOGIN_OUT
iptables -C INPUT -s 172.30.230.0/28 -m conntrack --ctstate NEW -j DROP
build=$(mktemp -d /opt/cana-browser/verify-login.XXXXXXXX)
stopped=0;renamed=0;success=0
cleanup(){
  local code=$?
  if [[ $success = 0 ]]; then
    if [[ $renamed = 1 ]]; then
      docker rm -f cana-browser-worker >/dev/null 2>&1 || true
      docker rename cana-browser-worker-before-login-verification cana-browser-worker
      docker start cana-browser-worker >/dev/null
    elif [[ $stopped = 1 ]]; then docker start cana-browser-worker >/dev/null; fi
  fi
  rm -rf "$build"
  return "$code"
}
trap cleanup EXIT
src='https://raw.githubusercontent.com/Iconmed12/caretenders-website/4598a54adb184ca46a45e3aaa2b0f8ac5ac6ecd6/portal-assist/browser-service'
for f in auth.js sessions.js chromium.js server.js client.js service.test.js; do
  curl --proto '=https' --tlsv1.2 -fsSLo "$build/$f" "$src/$f"
done
(cd "$build"; sha256sum -c <<'CHECKSUMS'
1028b981a3240ac40050bc68839c6f24e43c22938d514cf3185da16843e063ae  auth.js
165b6f7040573dbef5af881fb39a1c1e3b984c5f5764c0e68da586d21a60ddf5  sessions.js
b2ee82a179bf0f4797cb83f24d823bb2e7abd6e3e2c7f86214afeb63c14108a8  chromium.js
32e865c9e824714d61d6af2b92dc1f66a482e78ef7a9fc4f6e8237685c7ad4b1  server.js
491a2745222c714963937aef939e948e69bdbda27480522aa0547daf4e132ac7  client.js
3c43f44906be406d25df7907ee942c08c4b0563369ec2fc6b8bf7b4ae306a80a  service.test.js
CHECKSUMS
)
chmod 0644 "$build"/*.js
cat > "$build/Dockerfile" <<'DOCKERFILE'
FROM cana-browser:fast-login
WORKDIR /app
COPY auth.js sessions.js chromium.js server.js client.js service.test.js ./
USER node
CMD ["node","server.js"]
DOCKERFILE
docker build --network none -t cana-browser:verify-login "$build"
opts=(--security-opt seccomp=/opt/cana-browser/seccomp-login.json --security-opt no-new-privileges --cap-drop ALL --memory 1g --pids-limit 256 --read-only --tmpfs /tmp:rw,nosuid,nodev,size=512m --shm-size=128m -e HOME=/tmp -e XDG_CACHE_HOME=/tmp -e XDG_CONFIG_HOME=/tmp)
docker run --rm --network none "${opts[@]}" cana-browser:verify-login node --test service.test.js
key=$(cat signing.key)
[[ "$key" =~ ^[0-9a-fA-F]{64}$ ]]
printf 'CANA_BROWSER_SIGNING_KEY=%s\nPORTAL_ASSIST_USER_LOGIN_ENABLED=true\nPORT=8080\nBIND_HOST=0.0.0.0\n' "$key" > "$build/worker.env"
unset key
docker stop cana-browser-worker >/dev/null
stopped=1
docker rename cana-browser-worker cana-browser-worker-before-login-verification
renamed=1
docker run -d --name cana-browser-worker --restart no --network cana-login-net \
  --dns 1.1.1.1 --dns 1.0.0.1 --env-file "$build/worker.env" -p 127.0.0.1:8080:8080 \
  "${opts[@]}" cana-browser:verify-login >/dev/null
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
assert call('/ready')=={'available':True,'session':None},'Login readiness failed'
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
echo 'CANA LOGIN VERIFICATION READY - ACTUAL LOGIN FIELDS VERIFIED'
