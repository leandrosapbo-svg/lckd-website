// LCKD Track service worker: keeps the app's own files so it opens at once, even with a weak signal in the studio.
// It never touches /api/ (logins and logs always go to the network). Change VERSION to make phones fetch fresh files.
var VERSION = 'you-v3';
var FILES = ['/you/', '/you/you.css', '/you/you.js', '/you/manifest.webmanifest', '/you/icon-192.png', '/you/icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.indexOf('/you/') !== 0) return;
  // the page: newest from the network, the saved copy when there is no signal
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(function (res) {
      var copy = res.clone();
      caches.open(VERSION).then(function (c) { c.put('/you/', copy); });
      return res;
    }).catch(function () { return caches.match('/you/'); }));
    return;
  }
  // the app's files: the saved copy at once, refreshed in the background
  e.respondWith(caches.match(req).then(function (hit) {
    var net = fetch(req).then(function (res) {
      if (res && res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
      return res;
    }).catch(function () { return hit; });
    return hit || net;
  }));
});
