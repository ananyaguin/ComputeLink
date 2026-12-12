# Offline synchronization

When the browser loses the network it stops claiming new tasks. A result that fails because the coordinator cannot be reached is stored in IndexedDB (`computelink-offline`). When the page is online again, those results are posted to the same result endpoint.

A completed task no longer has an open lease, so a second submit returns 409 and does not replace the accepted value. The local queue deletes that item. A network failure keeps it.

The page says when it is offline. Closing the browser stops computation. Offline devices do not receive new tasks.

A service worker is registered only in a production build. It does not cache `/api` or `/ws`. Development on Vite does not register it.

Authentication tokens stay in the existing localStorage and sessionStorage. The offline queue stores the worker token with the result so the replay can authenticate. That is the same credential the page already keeps for the session.
