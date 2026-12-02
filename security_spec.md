# Security Specification — GDPS PLM Aircraft Cleaning Report Bot

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document under `/users/{userId}/...` belongs exclusively to `userId == request.auth.uid` with `data.ownerId == request.auth.uid` and `request.auth.token.email_verified == true`.
2. **Master Gate Relational Sync**: An `AircraftEntry` under `/users/{userId}/dailyReports/{reportId}/entries/{entryId}` cannot be created, updated, or deleted unless the parent `DailyReport` document exists, is owned by `request.auth.uid`, and is not in the terminal `archived` state.
3. **Terminal State Locking**: Once a `DailyReport` reaches `status == 'archived'`, neither the report nor its entries may be mutated.
4. **Temporal & Immutability Integrity**: `createdAt` must equal `request.time` on create and remain unchanged on update; `updatedAt` must equal `request.time` on every write; `ownerId`, `dateStr`, and `reportId` are immutable after create.
5. **Bounded Payload & Schema Strictness**: Every string has explicit `.size()` bounds; `hasAll` and `hasOnly` forbid shadow fields; `affectedKeys().hasOnly(...)` governs every update action.

## 2. The Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-User Read**: User B attempts `get` on `/users/userA/dailyReports/2026-12-01`.
2. **Identity Spoofing on Create**: User A sets `ownerId: "userB"` inside `/users/userA/dailyReports/2026-12-01`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to write a `DailyReport`.
4. **Shadow Field Injection**: User A includes `"isAdmin": true` in a `DailyReport` create or update payload.
5. **Orphaned Entry Create**: User A attempts to create `/users/userA/dailyReports/2099-01-01/entries/e1` when parent report `2099-01-01` does not exist.
6. **Terminal Archive Tampering**: User A attempts to update a `DailyReport` whose existing `status` is `'archived'`.
7. **Client Timestamp Forgery**: User A creates an `AircraftEntry` with a backdated `createdAt` (`!= request.time`).
8. **Immutable Field Mutation**: User A attempts to change `dateStr` or `ownerId` during a `DailyReport` update.
9. **Resource Poisoning via Oversized ID**: User A attempts to write to `/users/userA/dailyReports/2026-12-01/entries/<200-char-id>`.
10. **Oversized String Value Poisoning**: User A writes a 500-character string into `acReg` (limit 20).
11. **Invalid Enum Injection**: User A sets `airline: "InvalidAirline"` or `status: "HACKED"` on `AircraftEntry`.
12. **Unscoped List Scraping**: User B attempts `list` on `/users/userA/dailyReports` or `/users/userA/dailyReports/2026-12-01/entries`.
