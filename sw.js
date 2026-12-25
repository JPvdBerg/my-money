// A service worker: a small program the browser keeps for this app. It holds a copy of the
// app's files, so the app opens at once and also without a signal. Your payments are not in
// here. Those are in Firestore, which keeps its own copy.
//
// VERSION is a fingerprint of all the files below. "npm run stamp" works it out. When it
// changes, phones fetch everything again and switch over in one go, so they never run half
// of the old app and half of the new one.

const VERSION = '93a0a81942';
const CACHE = 'my-money-' + VERSION;

const FILES = [
    './', 'index.html', 'manifest.webmanifest', 'css/style.css',
    'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
    'js/app.js', 'js/bank.js', 'js/blocks.js', 'js/book.js', 'js/card.js', 'js/changes.js', 'js/charts.js', 'js/cloud.js',
    'js/dates.js', 'js/drawers.js', 'js/effects.js', 'js/engine.js', 'js/faces.js', 'js/feel.js', 'js/firebase-config.js', 'js/forms.js',
    'js/html.js', 'js/money.js', 'js/pages.js', 'js/paydays.js', 'js/plan.js', 'js/regular.js', 'js/rules.js', 'js/savings.js',
    'js/savings-screens.js', 'js/start.js', 'js/store.js', 'js/theme.js', 'js/together.js', 'js/voice.js', 'js/warnings.js',
];
// Google's part of the app: signing in and the database. It is big and it hardly ever changes, so it has
// a cache of its own that stays when the app gets a new version. The number is the one in js/cloud.js.
const FIREBASE = 'https://www.gstatic.com/firebasejs/13.4.0/';
const FIREBASE_CACHE = 'my-money-firebase-13.4.0';
const FIREBASE_FILES = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(file => FIREBASE + file);

// A statement you share with Vasbyt from another app. It waits here until app.js picks it up, a moment
// later. The name does not start with ours, so that a new version does not throw it away.
const SHARED = 'vasbyt-shared';

self.addEventListener('install', event => {
    self.skipWaiting();
    // "reload" skips the browser's own cache, which could still hold the files from before.
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(file => new Request(file, {cache: 'reload'})))));
    // Without a promise to wait for: if Google does not answer now, answer() below tries again when it is needed.
    caches.open(FIREBASE_CACHE).then(async cache => (await cache.keys()).length < FIREBASE_FILES.length && cache.addAll(FIREBASE_FILES)).catch(() => {});
});

self.addEventListener('activate', event => {
    // Remove our own older copies. Other apps on the same address have caches too, so only
    // touch names that start with ours.
    event.waitUntil(caches.keys()
        .then(names => Promise.all(names.filter(name => name.startsWith('my-money-') && ![CACHE, FIREBASE_CACHE].includes(name)).map(name => caches.delete(name))))
        .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
    const {request} = event;
    const ours = request.url.startsWith(self.registration.scope);
    if (request.method === 'POST' && request.url === self.registration.scope + 'share') return event.respondWith(takeIn(request));
    if (request.method !== 'GET' || (!ours && !request.url.startsWith(FIREBASE))) return; // the browser handles it
    event.respondWith(answer(request, ours));
});

/** Your phone sends the file the way a form does. We keep it, and open the app. */
async function takeIn(request) {
    const file = (await request.formData()).get('file');
    if (file?.name) await (await caches.open(SHARED)).put('file', new Response(file, {headers: {name: encodeURIComponent(file.name)}}));
    return Response.redirect(self.registration.scope + '?shared', 303);
}

async function answer(request, ours) {
    const cache = await caches.open(ours ? CACHE : FIREBASE_CACHE);
    const kept = await cache.match(request, {ignoreSearch: ours});
    if (kept) return kept;
    const response = await fetch(request);
    // Firebase's files have their version in the address, so a copy never goes out of date.
    if (!ours && response.ok) await cache.put(request, response.clone());
    return response;
}
