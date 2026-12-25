// Inline script for the landing page. Runs before the page is drawn, so people who are signed
// in, or who opened the home-screen icon, go to the app without seeing the landing page first.
// (Icons added before the app moved to /app still open "/".)
//
// It only looks for the sign-in that Firebase keeps in localStorage; /app checks if it is valid.
// Links with a hash, such as /#contact, always open the landing page.
export const OPEN_APP_SCRIPT = `(function () {
  try {
    if (location.hash) return;
    var installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    var signedIn = false;
    for (var i = 0; !signedIn && i < localStorage.length; i++) {
      signedIn = localStorage.key(i).indexOf('firebase:authUser:') === 0;
    }
    if (!installed && !signedIn) return;
    document.documentElement.style.visibility = 'hidden';
    location.replace('/app');
  } catch (e) {}
})();`;
