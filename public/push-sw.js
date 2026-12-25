/* global self */
// Imported by the generated service worker. Shows pushes and opens their URL on tap.
self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {};
  const options = { data: { url: data.url || '/' } };
  if (data.body) options.body = data.body;
  if (data.tag) options.tag = data.tag;
  event.waitUntil(self.registration.showNotification(data.title || 'Penciled', options));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data.url;
  // Reuse an open Penciled window so the tap lands on the item popup instead of a second copy of the app.
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (windows) => {
    const client = windows[0];
    if (!client) return self.clients.openWindow(url);
    await client.focus();
    // navigate() resolves null (not rejects) when it can't take the window there.
    return client.navigate(url).then((c) => c || self.clients.openWindow(url), () => self.clients.openWindow(url));
  }));
});
