# Offline execution

A connected contributor can receive a lease. If the browser later reports offline, the claim loop stops asking for new tasks. A sum-of-squares or hash-chain task already in hand can keep running. The finished result is stored in IndexedDB and sent again when the page is online. Java still checks the lease. A 409 or 401 drops the queued item. A network failure keeps it. Closing the browser stops the computation. A reload can still send a result that was already written to IndexedDB.

`shouldDropQueuedResult` is covered by `frontend/src/offline.test.ts`. A real network unplug was not performed.

## Manual unplug

1. Join an active session and wait until a task is shown.
2. Turn off Wi-Fi, or set the browser offline in the network panel.
3. Confirm the page says it will not ask for new tasks, and that the in-progress task still moves if it is sum of squares or hash chain.
4. Let it finish. In the browser application storage, database `computelink-offline` should contain the result if the coordinator could not be reached.
5. Turn the network back on. The page should send the queued result. If Java already accepted it, the queue entry is removed and the stored result is unchanged.
