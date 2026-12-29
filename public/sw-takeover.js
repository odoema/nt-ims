/* Runs inside the service worker. A new version takes over at once.
   Pages that know how to announce it are told, so nobody loses a half-filled form.
   Older pages cannot answer: they are reloaded, or they would show the old app until every tab was closed. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const pages = await self.clients.matchAll({ type: 'window' });
    // Not awaited by activation: a page cannot reload while the worker is still activating.
    pages.forEach((page) => {
      const line = new MessageChannel();
      const timer = setTimeout(() => {
        // The address must differ, or a link such as /#/orders would only move within the old page.
        const to = new URL(page.url); to.searchParams.set('fresh', Date.now().toString(36));
        page.navigate(to.href).catch((e) => console.warn('Could not open the new version', e));
      }, 1500);
      line.port1.onmessage = () => clearTimeout(timer);
      page.postMessage({ type: 'NT_NEW_VERSION' }, [line.port2]);
    });
  })());
});
