// Runs inline before anything else loads, so it also catches a crash while the app starts.
// Plain ES5 on purpose: it has to work in the very browser that failed to run the app.
//
// It must never print the error itself. Error text can contain data typed by a client, and an
// earlier version that wrote it with innerHTML let that data run as code in the admin's session.
// Details are in the browser console.
export const ERROR_NOTICE_SCRIPT = `(function () {
  var dismissed = false;

  // Noise from the browser, extensions and the network that leaves the app working
  function isHarmless(text) {
    return /resizeobserver|aborterror|context ?lost|script error|(database|connection) is clos|client is offline/i.test(text);
  }

  // Part of the app is missing, usually because a new version was published while it was open
  function isMissingCode(text) {
    return /chunkloaderror|failed to load chunk|loading (css )?chunk|dynamically imported module|importing a module script/i.test(text);
  }

  function button(label, css, onClick) {
    var el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.style.cssText = 'min-height:42px;padding:8px 14px;border-radius:12px;font:600 13px Manrope,system-ui,sans-serif;cursor:pointer;' + css;
    el.onclick = onClick;
    return el;
  }

  function showNotice(message) {
    if (dismissed || document.getElementById('pv-error-notice')) return;
    var box = document.createElement('div');
    box.id = 'pv-error-notice';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(88px + env(safe-area-inset-bottom, 0px));z-index:1200;max-width:420px;margin:0 auto;padding:14px 16px;border:1px solid #e4e4e7;border-radius:16px;background:#fff;color:#18181b;box-shadow:0 4px 12px rgba(0,0,0,.1),0 24px 60px -10px rgba(0,0,0,.2);font:500 13px/1.5 Manrope,system-ui,sans-serif;';
    var text = document.createElement('p');
    text.style.margin = '0 0 10px';
    text.textContent = message;
    box.appendChild(text);
    var row = document.createElement('div');
    row.style.cssText = 'display:flex;justify-content:flex-end;';
    row.appendChild(button('Not now', 'margin-right:8px;border:1px solid #e4e4e7;background:#fff;color:#18181b;', function () {
      dismissed = true;
      box.parentNode.removeChild(box);
    }));
    row.appendChild(button('Reload', 'border:0;background:#0b3860;color:#fff;', function () { location.reload(); }));
    box.appendChild(row);
    document.documentElement.appendChild(box);
  }

  // No capture flag: a picture that fails to load is not a crash and does not reach this
  window.addEventListener('error', function (e) {
    var text = String((e.error && (e.error.name + ' ' + e.error.message)) || e.message || '');
    var ours = e.error || (e.filename && e.filename.indexOf(location.origin) === 0);
    if (!ours || isHarmless(text) || /extension:/.test(e.filename || '')) return;
    showNotice('Something on this page stopped working. Please reload it. Anything you already saved is still there.');
  });

  // Most rejections are one failed request, which the screen itself reports
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    if (r && isMissingCode(String(r.name + ' ' + r.message))) {
      showNotice('Part of the app could not be loaded. Check your connection, then reload the page.');
    }
  });
})();`;
