#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /opt/cana-browser
[[ $(id -u) = 0 ]]
test -s signing.key
test -s seccomp.json
docker inspect cana-browser-worker >/dev/null
if docker inspect cana-browser-worker-disabled >/dev/null 2>&1; then echo "Previous upgrade detected; stopping without changes."; exit 1; fi
if docker network inspect cana-login-net >/dev/null 2>&1; then echo "Login network already exists; stopping without changes."; exit 1; fi
iptables -nL DOCKER-USER >/dev/null
if iptables -nL CANA_LOGIN_OUT >/dev/null 2>&1; then echo "Login firewall already exists; stopping without changes."; exit 1; fi
build=$(mktemp -d /opt/cana-browser/login.XXXXXXXX)
network=0; chain=0; forward=0; input=0; renamed=0; success=0
subnet='172.30.230.0/28'
cleanup(){
  local code=$?
  if [[ $success = 0 ]]; then
    if [[ $renamed = 1 ]]; then
      docker rm -f cana-browser-worker >/dev/null 2>&1 || true
      docker rename cana-browser-worker-disabled cana-browser-worker
      docker start cana-browser-worker >/dev/null
    fi
    if [[ $forward = 1 ]]; then iptables -D DOCKER-USER -s "$subnet" -j CANA_LOGIN_OUT || true; fi
    if [[ $input = 1 ]]; then iptables -D INPUT -s "$subnet" -m conntrack --ctstate NEW -j DROP || true; fi
    if [[ $chain = 1 ]]; then iptables -F CANA_LOGIN_OUT; iptables -X CANA_LOGIN_OUT; fi
    if [[ $network = 1 ]]; then docker network rm cana-login-net >/dev/null || true; fi
  fi
  rm -rf "$build"
  return "$code"
}
trap cleanup EXIT
src='https://raw.githubusercontent.com/Iconmed12/caretenders-website/27ce2fb306f38485e3866f62c0a308dbcb57d815/portal-assist/browser-service'
for f in auth.js sessions.js chromium.js server.js client.js service.test.js; do
  curl --proto '=https' --tlsv1.2 -fsSLo "$build/$f" "$src/$f"
done
(cd "$build"; sha256sum -c <<'CHECKSUMS'
1028b981a3240ac40050bc68839c6f24e43c22938d514cf3185da16843e063ae  auth.js
cef1540d729505ddb33d7c79b1da22b70f0f3d80c452836282f328061443da99  sessions.js
a8052f1d0004f9dbcefd4d2e3343e9234b9107175a98224ddd4c0e6ae68c3f89  chromium.js
6edcf6d3e9caa08ec0e57af3f9262be13e9b69bee9296616414dc6cb4a18c223  server.js
491a2745222c714963937aef939e948e69bdbda27480522aa0547daf4e132ac7  client.js
250d92392430850c16e821cc804e6a6956aa59dfebce29f901e6f8b5828a4556  service.test.js
CHECKSUMS
)
chmod 0644 "$build"/*.js
cat > "$build/Dockerfile" <<'DOCKERFILE'
FROM cana-browser:worker
WORKDIR /app
COPY auth.js sessions.js chromium.js server.js client.js service.test.js ./
USER node
CMD ["node","server.js"]
DOCKERFILE
docker build --network none -t cana-browser:login "$build"
# Playwright's stock profile allows chroot only when the container keeps
# CAP_SYS_CHROOT. Chromium needs this syscall inside its own user namespace
# even with all container capabilities dropped. Preserve the original profile
# and grant only the syscall (not the container capability).
python3 - <<'PYTHON'
import json,pathlib,os
p=pathlib.Path('/opt/cana-browser/seccomp.json')
profile=json.loads(p.read_text())
assert profile.get('defaultAction')=='SCMP_ACT_ERRNO', 'Unexpected source seccomp policy'
assert any('chroot' in r.get('names',[]) and r.get('action')=='SCMP_ACT_ALLOW' and 'CAP_SYS_CHROOT' in r.get('includes',{}).get('caps',[]) for r in profile['syscalls']), 'Expected stock chroot rule not present'
profile['syscalls'].append({'names':['chroot'],'action':'SCMP_ACT_ALLOW','args':[],'includes':{},'excludes':{}})
target=pathlib.Path('/opt/cana-browser/seccomp-login.json')
target.write_text(json.dumps(profile))
os.chmod(target,0o600)
PYTHON
opts=(--security-opt seccomp=/opt/cana-browser/seccomp-login.json --security-opt no-new-privileges --cap-drop ALL --memory 1g --pids-limit 256 --read-only --tmpfs /tmp:rw,nosuid,nodev,size=512m --shm-size=128m -e HOME=/tmp -e XDG_CACHE_HOME=/tmp -e XDG_CONFIG_HOME=/tmp)
docker run --rm --network none "${opts[@]}" cana-browser:login node --test service.test.js
docker run --rm --network none "${opts[@]}" cana-browser:login node -e 'const {chromium}=require("playwright");(async()=>{const b=await chromium.launch({chromiumSandbox:true});try{const p=await b.newPage();await p.setContent("<input id=q>");await p.fill("#q","Cana Bids");if(await p.inputValue("#q")!=="Cana Bids")throw Error("Input test failed");console.log("SANDBOXED BROWSER READY");}finally{await b.close();}})().catch(e=>{console.error(e.message);process.exitCode=1;})'
# Dedicated IPv4 network: only public HTTPS and DNS may originate from the
# browser service, and it cannot start connections to the host or private IPs.
docker network create --driver bridge --subnet "$subnet" cana-login-net >/dev/null
network=1
[[ $(docker network inspect --format '{{.EnableIPv6}}' cana-login-net) = false ]]
iptables -N CANA_LOGIN_OUT; chain=1
iptables -A CANA_LOGIN_OUT -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
for range in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 224.0.0.0/4 240.0.0.0/4; do iptables -A CANA_LOGIN_OUT -d "$range" -j DROP; done
for dns in 1.1.1.1 1.0.0.1; do
  iptables -A CANA_LOGIN_OUT -d "$dns" -p udp --dport 53 -j RETURN
  iptables -A CANA_LOGIN_OUT -d "$dns" -p tcp --dport 53 -j RETURN
done
iptables -A CANA_LOGIN_OUT -p tcp --dport 443 -j RETURN
iptables -A CANA_LOGIN_OUT -j DROP
iptables -I DOCKER-USER 1 -s "$subnet" -j CANA_LOGIN_OUT; forward=1
iptables -I INPUT 1 -s "$subnet" -m conntrack --ctstate NEW -j DROP; input=1
key=$(cat signing.key)
[[ "$key" =~ ^[0-9a-fA-F]{64}$ ]]
printf 'CANA_BROWSER_SIGNING_KEY=%s\nPORTAL_ASSIST_USER_LOGIN_ENABLED=true\nPORT=8080\nBIND_HOST=0.0.0.0\n' "$key" > "$build/worker.env"
unset key
docker stop cana-browser-worker >/dev/null
docker rename cana-browser-worker cana-browser-worker-disabled
renamed=1
# Do not automatically restart after a host reboot until the dedicated firewall
# is managed persistently. Caddy and the prior disabled container are unchanged.
docker run -d --name cana-browser-worker --restart no --network cana-login-net \
  --dns 1.1.1.1 --dns 1.0.0.1 --env-file "$build/worker.env" -p 127.0.0.1:8080:8080 \
  "${opts[@]}" cana-browser:login >/dev/null
for i in {1..15}; do
  if curl -fsS http://127.0.0.1:8080/health > "$build/health"; then break; fi
  sleep 1
done
grep -qx '{"ok":true}' "$build/health"
# Check the real public login page through the signed worker API, without
# entering any user details. Close the test session as soon as verified.
python3 - <<'PYTHON'
import hashlib,hmac,json,pathlib,secrets,time,urllib.request
base='https://portal-worker.getcana.co.uk'
actor={'userId':'00000000-0000-4000-8000-000000000001','orgId':'00000000-0000-4000-8000-000000000002'}
key=bytes.fromhex(pathlib.Path('/opt/cana-browser/signing.key').read_text().strip())
def call(path, **extra):
    body=json.dumps({**actor,**extra},separators=(',',':')).encode()
    now=str(int(time.time()*1000)); nonce=secrets.token_hex(24)
    data='\n'.join(['POST',path,now,nonce,hashlib.sha256(body).hexdigest()]).encode()
    signature=hmac.new(key,data,hashlib.sha256).hexdigest()
    req=urllib.request.Request(base+path,data=body,headers={'Content-Type':'application/json','X-Cana-Time':now,'X-Cana-Nonce':nonce,'X-Cana-Signature':signature})
    with urllib.request.urlopen(req,timeout=35) as r: return json.load(r)
assert call('/ready')=={'available':True,'session':None},'Login readiness check failed'
session=None
try:
    data=call('/sessions'); session=data['sessionId']
    assert data['status']=='awaiting_login'
    frame=call('/frame',sessionId=session)
    assert frame['status']=='awaiting_login' and frame.get('image'), 'ProContract login page was not recognised'
finally:
    if session: call('/disconnect',sessionId=session)
PYTHON
success=1
echo 'CANA USER LOGIN ENABLED - REAL PROCONTRACT SIGN-IN PAGE VERIFIED'
