// A service worker: a small program the browser keeps for this app. It holds a copy of the
// app's files, so the app opens at once and also without a signal. Your payments are not in
// here. Those are in Firestore, which keeps its own copy.
//
// VERSION is a fingerprint of all the files below. "npm run stamp" works it out. When it
// changes, phones fetch everything again and switch over in one go, so they never run half
// of the old app and half of the new one.

const VERSION = 'f6c3018c6e';
const CACHE = 'my-money-' + VERSION;

const FILES = [
    './', 'index.html', 'manifest.webmanifest', 'css/style.css',
    'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
    'js/app.js', 'js/bank.js', 'js/blocks.js', 'js/book.js', 'js/card.js', 'js/changes.js', 'js/charts.js', 'js/cloud.js',
    'js/dates.js', 'js/drawers.js', 'js/effects.js', 'js/engine.js', 'js/feel.js', 'js/firebase-config.js', 'js/forms.js',
    'js/html.js', 'js/money.js', 'js/pages.js', 'js/paydays.js', 'js/plan.js', 'js/rules.js', 'js/savings.js',
    'js/savings-screens.js', 'js/store.js', 'js/theme.js', 'js/together.js', 'js/voice.js', 'js/warnings.js',
];
const FIREBASE = 'https://www.gstatic.com/firebasejs/';

self.addEventListener('install', event => {
    self.skipWaiting();
    // "reload" skips the browser's own cache, which could still hold the files from before.
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(file => new Request(file, {cache: 'reload'})))));
});

self.addEventListener('activate', event => {
    // Remove our own older copies. Other apps on the same address have caches too, so only
    // touch names that start with ours.
    event.waitUntil(caches.keys()
        .then(names => Promise.all(names.filter(name => name.startsWith('my-money-') && name !== CACHE).map(name => caches.delete(name))))
        .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
    const {request} = event;
    const ours = request.url.startsWith(self.registration.scope);
    if (request.method !== 'GET' || (!ours && !request.url.startsWith(FIREBASE))) return; // the browser handles it
    event.respondWith(answer(request, ours));
});

async function answer(request, ours) {
    const cache = await caches.open(CACHE);
    const kept = await cache.match(request, {ignoreSearch: ours});
    if (kept) return kept;
    const response = await fetch(request);
    // Firebase's files have their version in the address, so a copy never goes out of date.
    if (!ours && response.ok) await cache.put(request, response.clone());
    return response;
}
