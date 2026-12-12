# Two-device check

Automated coverage uses two worker identities in one process. `TwoWorkerResultTest` joins Ada and Bev, claims two sum-of-squares ranges, and stores both results. `ClaimRaceTest` checks that two claims cannot take the same task.

A live run on this machine, still one computer, created session workers `6c0a78a7` and `949b8da5`. They received tasks `a158640f` and `9c492fa2`. Java accepted the first result. That is not two physical devices. Browser profiles that share localStorage cannot be two accounts.

## What you run on two devices

1. Start Java on 8080, the frontend with `npm run dev`, and MySQL. Leave Python on 8001 optional.
2. On device A, open the frontend, register, create a session, and start it.
3. Copy the invitation link. Do not send the master token.
4. On device B, open that link in a browser that is not signed in as the owner. Register a second account, consent, and join.
5. On device C, repeat with a third account.
6. On device A, create a sum-of-squares job with at least two chunks, for example 8 units and chunk size 4.
7. Watch the owner task list. The two task ids must differ, and the assigned worker ids must differ.
8. After both browsers finish, both tasks should be completed and a second submit of either result should be rejected.

Expected: two worker ids, two task ids, both results valid. If both browsers share one account, the second join is rejected as already a participant.
