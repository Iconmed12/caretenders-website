// Client routing is only a convenience; every private API and DB policy independently enforces membership.
window.canaMemberGuard = async function(session) {
  try {
    const r = await fetch('/.netlify/functions/check-membership', {headers:{Authorization:'Bearer '+session.access_token}});
    if (r.status === 401) { location.replace('/login.html?redirect='+encodeURIComponent(location.pathname)); return false; }
    if (!r.ok) throw Error('Membership check unavailable');
    if (!(await r.json()).member) { location.replace('/become-member.html'); return false; }
    return true;
  } catch(e) {
    document.body.textContent = 'We could not verify your membership. Please refresh to try again.';
    return false;
  }
};
