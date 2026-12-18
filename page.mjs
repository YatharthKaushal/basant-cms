// The spike's single screen, in the Basant palette (yellow #fcc200 only for the one primary action, black bar,
// white work area, light grey cards). Every response is read as the standard envelope; each state has its own message.
export const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Basant CMS</title>
<style>
  :root { --yellow:#fcc200; --black:#111; --graphite:#333; --steel:#6b6b6b; --light:#f2f2f2; --line:#e4e4e4; --ok:#1a7f37; --bad:#b42318; --info:#175cd3; }
  * { box-sizing: border-box; }
  body { margin:0; font-family:'Open Sans','Segoe UI',system-ui,-apple-system,Arial,sans-serif; color:var(--black); background:#fff; line-height:1.5; }
  header { display:flex; align-items:center; justify-content:space-between; gap:16px; padding:14px clamp(16px,4vw,40px); background:var(--black); color:#fff; }
  header strong { font-family:Montserrat,'Segoe UI',system-ui,Arial,sans-serif; letter-spacing:.04em; }
  header span { font-size:12px; color:#bbb; }
  main { max-width:720px; margin:0 auto; padding:clamp(24px,5vw,56px) clamp(16px,4vw,40px); }
  h1 { font-family:Montserrat,'Segoe UI',system-ui,Arial,sans-serif; font-size:clamp(22px,2.4vw,30px); line-height:1.2; margin:0 0 8px; }
  p { margin:0 0 16px; color:var(--graphite); }
  .card { background:var(--light); padding:clamp(18px,3vw,28px); margin-top:24px; }
  button { font:inherit; font-weight:700; border:0; padding:14px 24px; background:var(--yellow); color:var(--black); cursor:pointer; min-height:48px; width:100%; }
  button:hover:not(:disabled) { background:#e0ac00; }
  button:focus-visible { outline:3px solid var(--black); outline-offset:2px; }
  button:disabled { opacity:.6; cursor:not-allowed; }
  @media (min-width:600px) { button { width:auto; } }
  #status { margin-top:16px; padding:12px 14px; border-left:4px solid var(--steel); background:#fff; min-height:48px; }
  #status[data-tone="info"] { border-color:var(--info); }
  #status[data-tone="success"] { border-color:var(--ok); }
  #status[data-tone="error"] { border-color:var(--bad); }
  #status strong { display:block; }
  #status small { display:block; color:var(--steel); margin-top:4px; word-break:break-all; }
  dl { display:grid; grid-template-columns:max-content 1fr; gap:6px 16px; margin:0; font-size:14px; }
  dt { color:var(--steel); } dd { margin:0; }
  .sr { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); }
</style>
</head>
<body>
<header><strong>BASANT CMS</strong><span>Deploy test</span></header>
<main>
  <h1>Rebuild the website</h1>
  <p>This test checks that publishing from the CMS can start a new build of the website on synq. The build uses the code that is already live, so the site does not change.</p>
  <div class="card">
    <button id="go" type="button">Trigger website build</button>
    <div id="status" role="status" aria-live="polite" data-tone="info"><strong>Ready.</strong>Nothing has been sent yet.</div>
  </div>
  <div class="card">
    <dl id="health"><dt>Deploy webhook</dt><dd>checking...</dd><dt>Read token</dt><dd>checking...</dd></dl>
  </div>
</main>
<script>
(function () {
  var go = document.getElementById('go');
  var status = document.getElementById('status');
  var health = document.getElementById('health');
  var tick = null;

  function say(tone, title, detail, requestId) {
    status.dataset.tone = tone;
    status.textContent = '';
    var strong = document.createElement('strong');
    strong.textContent = title;
    status.appendChild(strong);
    if (detail) status.appendChild(document.createTextNode(detail));
    if (requestId) { var small = document.createElement('small'); small.textContent = 'Reference ' + requestId; status.appendChild(small); }
  }

  var MESSAGES = {
    SERVICE_UNAVAILABLE: 'The server is missing a setting, so it cannot start a build. ',
    UNAUTHENTICATED: 'You are signed out. Reload the page and sign in again. ',
    FORBIDDEN: 'This request was refused because it came from another site. ',
    RATE_LIMITED: 'A build was triggered a moment ago. ',
    UPSTREAM_FAILED: 'The deploy service did not accept the request. ',
    METHOD_NOT_ALLOWED: 'The server did not accept this request. ',
    INTERNAL: 'Something went wrong on the server. '
  };

  /** Always resolves to the standard envelope, even when the network or the reply is broken. */
  function call(method, path) {
    return fetch(path, { method: method, headers: { accept: 'application/json' }, credentials: 'same-origin' }).then(function (res) {
      var type = res.headers.get('content-type') || '';
      if (type.indexOf('application/json') === -1) return { ok: false, error: { code: 'BAD_RESPONSE', message: 'The server sent something unexpected (HTTP ' + res.status + ').' } };
      return res.json().catch(function () { return { ok: false, error: { code: 'BAD_RESPONSE', message: 'The server reply could not be read.' } }; });
    }, function () { return { ok: false, error: { code: 'NETWORK', message: 'No connection to the server. Check your internet connection and try again.' } }; });
  }

  function countdown(seconds) {
    clearInterval(tick);
    var left = seconds;
    go.disabled = true;
    go.textContent = 'Wait ' + left + 's';
    tick = setInterval(function () {
      left -= 1;
      if (left <= 0) { clearInterval(tick); go.disabled = false; go.textContent = 'Trigger website build'; return; }
      go.textContent = 'Wait ' + left + 's';
    }, 1000);
  }

  go.addEventListener('click', function () {
    go.disabled = true;
    go.textContent = 'Sending...';
    say('info', 'Sending.', 'Asking synq to start a build...');
    call('POST', '/api/v1/deploy').then(function (body) {
      if (body.ok) {
        var d = body.data;
        say('success', 'Build triggered.', 'Synq accepted the request (HTTP ' + d.upstreamStatus + ') at ' + new Date(d.triggeredAt).toLocaleTimeString() + '. The site updates in about two minutes.' + (d.deploymentId ? ' Deployment ' + d.deploymentId + '.' : ''), body.requestId);
        countdown(d.cooldownSeconds);
        return;
      }
      var e = body.error || {};
      var wait = e.code === 'RATE_LIMITED' && e.details && e.details.retryAfterSeconds;
      say('error', e.code === 'NETWORK' || e.code === 'BAD_RESPONSE' ? 'Could not send.' : 'Not triggered.', (MESSAGES[e.code] || '') + (e.message || ''), body.requestId);
      if (wait) countdown(wait); else { go.disabled = false; go.textContent = 'Trigger website build'; }
    });
  });

  call('GET', '/api/v1/health').then(function (body) {
    health.textContent = '';
    var rows = body.ok ? [['Deploy webhook', body.data.deployHook], ['Read token', body.data.readToken]] : [['Server', body.error.message]];
    rows.forEach(function (r) {
      var dt = document.createElement('dt'); dt.textContent = r[0];
      var dd = document.createElement('dd'); dd.textContent = r[1];
      health.appendChild(dt); health.appendChild(dd);
    });
  });
})();
</script>
</body>
</html>
`;
