# Manual Bank Transfer (no SePay) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a store take VietQR bank transfers without SePay: the owner (or staff the owner authorises) confirms "Đã nhận tiền" by hand before the order reaches the kitchen.

**Architecture:** Reuse `BANK_QR` orders, `payment_attempts` and per-order QR. `findBankQrReceiver` gains a `verification: 'AUTO' | 'MANUAL'` mode (AUTO = active SePay, MANUAL = QR-checked account + `stores.manual_transfer_enabled`). A new owner/authorised-staff endpoint confirms pending manual orders through the existing `confirmOrderPayment`. The mode is derived at read time; nothing is snapshotted on the order.

**Tech Stack:** Nuxt 4 / Nitro, Drizzle ORM + drizzle-kit (Postgres on Neon), zod 4, Nuxt UI via `Z*` primitives, vitest projects `unit` / `integration` / `api` / `nuxt`, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-10-manual-bank-transfer-design.md](../specs/2026-12-10-manual-bank-transfer-design.md)

## Global Constraints

- Exactly one additive migration `drizzle/0011_manual_bank_transfer.sql`; columns: `stores.manual_transfer_enabled boolean not null default false`, `store_members.can_confirm_transfers boolean not null default false`, `orders.transfer_reported_at timestamptz null`.
- Overdue threshold is fixed at **15 minutes**.
- Customer report endpoint shares the rate-limit key `repay:${orderId}` with `REPAY_RATE_LIMIT` (`{ limit: 10, windowSec: 600 }`).
- Manual confirmation writes `order_payments.method = 'BANK_MANUAL'`, `order_events.event_type = 'TRANSFER_CONFIRMED'`, note `null`.
- AUTO (live + ACTIVE SePay linked to a verified account) always wins over MANUAL.
- Never auto-cancel manual orders (no change to `cancelOrderIfStillUnpaid`).
- No new dependencies. UI copy is Vietnamese, exactly as written in the tasks.
- Every new API route sets `cache-control: no-store` and uses an existing guard.
- Run commands: unit/nuxt `npx vitest run --project <unit|nuxt> <file>`; integration `npm run test:integration -- <file>`; API `npm run test:api -- <file>`.

## Review Focus

1. Owner turns the manual toggle **off** while orders are still pending → those orders must still be confirmable (Task 5 test "toggle off").
2. Store activates SePay while a manual order is pending → manual confirm is refused with `STATUS_CONFLICT`, the order is left for the webhook (Task 5 test "AUTO store").
3. Staff with `can_confirm_transfers = true` but `status = 'DISABLED'` → no access at all (Task 5 API matrix row "disabled staff").
4. Staff **without** permission must not receive the "chờ xác nhận chuyển khoản" push (Task 6 test "recipients").
5. Customer presses "Tôi đã chuyển khoản" on a paid, cancelled or AUTO-mode order → `STATUS_CONFLICT`, nothing written (Task 7 test).

---

## File Structure

| File | Responsibility |
|---|---|
| `server/db/schema/identity.ts`, `server/db/schema/ordering.ts` | New columns |
| `drizzle/0011_manual_bank_transfer.sql` (+ meta) | Migration |
| `server/services/payments/attempts.ts` | `findBankQrReceiver` with `verification`, `storeTransferMode` |
| `server/services/payments/accounts.ts` | `confirmAccountQr` turns manual on |
| `server/services/store/settings.ts`, `shared/schemas/identity.ts`, `shared/types/identity.ts` | `manualTransferEnabled` toggle |
| `server/api/stores/[storeId]/payment-accounts/index.get.ts` | returns `manualTransferEnabled` |
| `server/services/identity/team.ts`, `shared/schemas/team.ts`, `shared/types/team.ts`, `server/api/stores/[storeId]/team/[userId].patch.ts` | per-staff permission |
| `server/services/payments/transfer-permission.ts` (new) | `canConfirmTransfer(db, ctx)` |
| `server/services/payments/confirm-transfer.ts` (new) | manual confirmation |
| `server/api/stores/[storeId]/orders/[orderId]/confirm-transfer.post.ts` (new) | route |
| `server/services/push/notify.ts`, `server/services/push/subscriptions.ts` | pending-transfer push to permitted users |
| `server/services/ordering/create-order.ts` | push on MANUAL order |
| `server/services/payments/report-transfer.ts` (new), `server/api/public/orders/[token]/transfer-reported.post.ts` (new) | customer report |
| `server/services/ordering/public-view.ts`, `shared/types/order.ts` | `manualConfirm`, `transferReportedAt` |
| `server/services/ordering/board.ts`, `shared/types/orders.ts` | `transfer` on board orders, `canConfirmTransfers` |
| `server/utils/log-path.ts` | new fixed segments |
| `app/components/settings/PaymentAccountCard.vue`, `PaymentTab.vue`, `SepayCard.vue`, `app/composables/usePaymentSetup.ts` | settings UI |
| `app/components/team/MemberList.vue`, `TeamPanel.vue` | permission toggle |
| `app/utils/order-board.ts`, `app/components/app/OrderCard.vue`, `app/composables/useOrderBoard.ts`, `app/pages/app/orders.vue`, `app/utils/order-view.ts` | board UI |
| `app/components/order/PaymentPanel.vue`, `app/pages/o/[token].vue` | customer UI |

---

### Task 1: Schema and migration

**Files:**
- Modify: `server/db/schema/identity.ts` (stores, storeMembers), `server/db/schema/ordering.ts` (orders)
- Create: `drizzle/0011_manual_bank_transfer.sql` (generated) + `drizzle/meta/*`
- Test: `tests/integration/manual-transfer-schema.test.ts`

**Interfaces:**
- Produces: `stores.manualTransferEnabled: boolean`, `storeMembers.canConfirmTransfers: boolean`, `orders.transferReportedAt: Date | null`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/integration/manual-transfer-schema.test.ts
import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { orders, storeMembers, stores } from '../../server/db/schema'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

it('defaults manual transfer off, staff permission off and no customer report', async () => {
  const t = await createTenant('mts')
  const staff = await addStaff(t.store)
  const order = await createOrderRow(t.store)
  const [store] = await getDb().select().from(stores).where(eq(stores.id, t.store.id))
  const [member] = await getDb().select().from(storeMembers).where(eq(storeMembers.userId, staff.userId))
  const [row] = await getDb().select().from(orders).where(eq(orders.id, order.id))
  expect(store!.manualTransferEnabled).toBe(false)
  expect(member!.canConfirmTransfers).toBe(false)
  expect(row!.transferReportedAt).toBeNull()
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:integration -- tests/integration/manual-transfer-schema.test.ts`
Expected: FAIL (TypeScript/property `manualTransferEnabled` undefined).

- [ ] **Step 3: Add the columns**

In `server/db/schema/identity.ts`, `stores`, after `pausedUntil`:

```ts
  // Owner takes bank transfers and confirms them by hand when no SePay integration is active.
  manualTransferEnabled: boolean('manual_transfer_enabled').notNull().default(false),
```

In `storeMembers`, after `status`:

```ts
  canConfirmTransfers: boolean('can_confirm_transfers').notNull().default(false),
```

In `server/db/schema/ordering.ts`, `orders`, after `latePayment`:

```ts
  transferReportedAt: timestamp('transfer_reported_at', { withTimezone: true }),
```

(`timestamp` is already imported in `ordering.ts`; `boolean` is already imported in `identity.ts`.)

- [ ] **Step 4: Generate the migration**

Run: `ENV_FILE=.env.test npx drizzle-kit generate --name manual_bank_transfer`
Expected: creates `drizzle/0011_manual_bank_transfer.sql` containing exactly three `ALTER TABLE ... ADD COLUMN` statements:

```sql
ALTER TABLE "orders" ADD COLUMN "transfer_reported_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "store_members" ADD COLUMN "can_confirm_transfers" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "manual_transfer_enabled" boolean DEFAULT false NOT NULL;
```

If anything else appears, stop and investigate (schema drift).

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm run test:integration -- tests/integration/manual-transfer-schema.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add server/db/schema drizzle tests/integration/manual-transfer-schema.test.ts
git commit -m "feat(db): manual bank transfer columns"
```

---

### Task 2: Transfer mode in `findBankQrReceiver`

**Files:**
- Modify: `server/services/payments/attempts.ts:12-95`
- Test: `tests/integration/transfer-mode.test.ts`

**Interfaces:**
- Consumes: Task 1 columns.
- Produces:
  - `export type TransferVerification = 'AUTO' | 'MANUAL'`
  - `BankQrReceiver` gains `verification: TransferVerification`
  - `export async function storeTransferMode(db: DbOrTx, scope: StoreScope): Promise<TransferVerification | null>`

- [ ] **Step 1: Write the failing test**

```ts
// tests/integration/transfer-mode.test.ts
import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { stores } from '../../server/db/schema'
import { findBankQrReceiver, storeTransferMode } from '../../server/services/payments/attempts'
import { resetDb } from '../support/db'
import { createTenant } from '../support/fixtures'
import { createPaymentAccount, setupBankQr } from '../support/payment-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

const scopeOf = (t: Awaited<ReturnType<typeof createTenant>>) => ({ orgId: t.org.id, storeId: t.store.id })
const enableManual = (storeId: string, on = true) => getDb().update(stores).set({ manualTransferEnabled: on }).where(eq(stores.id, storeId))

describe('storeTransferMode', () => {
  it('is null without a QR-checked account', async () => {
    const t = await createTenant('tm1')
    await createPaymentAccount(t.store)
    await enableManual(t.store.id)
    expect(await storeTransferMode(getDb(), scopeOf(t))).toBeNull()
  })

  it('is null for a QR-checked account while manual transfer is off', async () => {
    const t = await createTenant('tm2')
    await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
    expect(await storeTransferMode(getDb(), scopeOf(t))).toBeNull()
  })

  it('is MANUAL for a QR-checked account with manual transfer on', async () => {
    const t = await createTenant('tm3')
    const account = await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
    await enableManual(t.store.id)
    expect(await storeTransferMode(getDb(), scopeOf(t))).toBe('MANUAL')
    expect(await findBankQrReceiver(getDb(), scopeOf(t))).toMatchObject({ accountId: account.id, verification: 'MANUAL' })
  })

  it('prefers AUTO when a live ACTIVE SePay integration is linked, even with manual on', async () => {
    const t = await createTenant('tm4')
    await setupBankQr(t.store)
    await enableManual(t.store.id)
    expect(await storeTransferMode(getDb(), scopeOf(t))).toBe('AUTO')
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:integration -- tests/integration/transfer-mode.test.ts`
Expected: FAIL — `storeTransferMode` is not exported.

- [ ] **Step 3: Implement**

In `server/services/payments/attempts.ts`:

```ts
export type TransferVerification = 'AUTO' | 'MANUAL'
export interface BankQrReceiver {
  accountId: string
  bankCode: string
  accountNumber: string
  vaNumber: string | null
  accountHolder: string
  verification: TransferVerification
}
```

Replace `findBankQrReceiver` with:

```ts
export async function findBankQrReceiver(db: DbOrTx, scope: StoreScope): Promise<BankQrReceiver | null> {
  const liveSepay = exists(
    db
      .select({ one: sql`1` })
      .from(integrationAccounts)
      .innerJoin(sepayIntegrations, and(
        eq(sepayIntegrations.orgId, integrationAccounts.orgId),
        eq(sepayIntegrations.id, integrationAccounts.integrationId),
      ))
      .where(and(
        eq(integrationAccounts.paymentAccountId, storePaymentAccounts.id),
        eq(sepayIntegrations.status, 'ACTIVE'),
        eq(sepayIntegrations.environment, 'live'),
      )),
  )
  const [row] = await db
    .select({
      account: storePaymentAccounts,
      auto: sql<boolean>`(${storePaymentAccounts.verifiedAt} is not null and ${liveSepay})`,
      manual: stores.manualTransferEnabled,
    })
    .from(storePaymentAccounts)
    .innerJoin(stores, and(eq(stores.orgId, storePaymentAccounts.orgId), eq(stores.id, storePaymentAccounts.storeId)))
    .where(and(
      eq(storePaymentAccounts.orgId, scope.orgId),
      eq(storePaymentAccounts.storeId, scope.storeId),
      eq(storePaymentAccounts.isActive, true),
      isNotNull(storePaymentAccounts.qrCheckedAt),
    ))
    .limit(1)
  if (!row) return null
  const verification: TransferVerification | null = row.auto ? 'AUTO' : row.manual ? 'MANUAL' : null
  if (!verification) return null
  return {
    accountId: row.account.id,
    bankCode: row.account.bankCode,
    accountNumber: row.account.accountNumber,
    vaNumber: row.account.vaNumber,
    accountHolder: row.account.accountHolder,
    verification,
  }
}

export async function storeTransferMode(db: DbOrTx, scope: StoreScope): Promise<TransferVerification | null> {
  return (await findBankQrReceiver(db, scope))?.verification ?? null
}
```

`stores` is already imported in this file. Any other construction of a `BankQrReceiver` literal (search: `grep -rn "BankQrReceiver" server tests`) must add `verification`.

- [ ] **Step 4: Run the new test and the existing payment suites**

Run: `npm run test:integration -- tests/integration/transfer-mode.test.ts tests/integration/create-order.test.ts`
Expected: PASS (existing BANK_QR order creation still works with AUTO stores).

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add server/services/payments/attempts.ts tests/integration/transfer-mode.test.ts
git commit -m "feat(payments): derive AUTO/MANUAL transfer mode"
```

---

### Task 3: Turn manual transfer on with the account check, plus owner toggle

**Files:**
- Modify: `server/services/payments/accounts.ts` (`confirmAccountQr`), `shared/schemas/identity.ts` (`updateStoreInputSchema`), `shared/types/identity.ts` (`StoreDetail`), `server/services/store/settings.ts` (`toDetail`, `updateStore`), `server/api/stores/[storeId]/payment-accounts/index.get.ts`
- Test: `tests/integration/manual-transfer-settings.test.ts`, `tests/unit/shared/identity-schemas.test.ts` (create if missing)

**Interfaces:**
- Consumes: Task 1 `stores.manualTransferEnabled`.
- Produces:
  - `StoreDetail.manualTransferEnabled: boolean`
  - `updateStoreInputSchema` accepts `manualTransferEnabled?: boolean`
  - `GET /api/stores/:storeId/payment-accounts` → `{ account: PaymentAccountDto | null, manualTransferEnabled: boolean }`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/integration/manual-transfer-settings.test.ts
import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { stores } from '../../server/db/schema'
import { paymentAccountRevision } from '../../server/services/payments/account-revision'
import { confirmAccountQr } from '../../server/services/payments/accounts'
import { updateStore } from '../../server/services/store/settings'
import { resetDb } from '../support/db'
import { createTenant } from '../support/fixtures'
import { createPaymentAccount, ownerCtx } from '../support/payment-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

const manualOf = async (id: string) => (await getDb().select().from(stores).where(eq(stores.id, id)))[0]!.manualTransferEnabled

it('turns manual transfer on when the owner confirms the account QR', async () => {
  const t = await createTenant('ms1')
  const account = await createPaymentAccount(t.store)
  await confirmAccountQr(getDb(), ownerCtx(t), account.id, paymentAccountRevision(account))
  expect(await manualOf(t.store.id)).toBe(true)
})

it('lets the owner switch it off and on again once the account is QR-checked', async () => {
  const t = await createTenant('ms2')
  await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
  expect((await updateStore(getDb(), ownerCtx(t), { manualTransferEnabled: false })).manualTransferEnabled).toBe(false)
  expect((await updateStore(getDb(), ownerCtx(t), { manualTransferEnabled: true })).manualTransferEnabled).toBe(true)
})

it('refuses to switch it on without a QR-checked account', async () => {
  const t = await createTenant('ms3')
  await createPaymentAccount(t.store)
  await expect(updateStore(getDb(), ownerCtx(t), { manualTransferEnabled: true })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  expect(await manualOf(t.store.id)).toBe(false)
})
```

Check `paymentAccountRevision`'s argument type in `server/services/payments/account-revision.ts`; pass the row it expects.

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test:integration -- tests/integration/manual-transfer-settings.test.ts`
Expected: FAIL (`manualTransferEnabled` not in schema/DTO; confirm does not set it).

- [ ] **Step 3: Implement**

`shared/schemas/identity.ts` — add to `updateStoreInputSchema` object:

```ts
  manualTransferEnabled: z.boolean().optional(),
```

`shared/types/identity.ts` — `StoreDetail`:

```ts
  manualTransferEnabled: boolean
```

`server/services/store/settings.ts`:

```ts
// toDetail(): add
    manualTransferEnabled: row.manualTransferEnabled,
```

and at the top of `updateStore` (imports: `isNotNull` from drizzle-orm, `storePaymentAccounts` from `../../db/schema`):

```ts
  if (patch.manualTransferEnabled === true) {
    const [checked] = await db.select({ id: storePaymentAccounts.id }).from(storePaymentAccounts).where(and(
      eq(storePaymentAccounts.orgId, ctx.orgId),
      eq(storePaymentAccounts.storeId, ctx.storeId),
      eq(storePaymentAccounts.isActive, true),
      isNotNull(storePaymentAccounts.qrCheckedAt),
    )).limit(1)
    if (!checked) throw new AppError('VALIDATION_FAILED', 'Cần kiểm tra tài khoản nhận tiền trước', { field: 'manualTransferEnabled' })
  }
```

`server/services/payments/accounts.ts` `confirmAccountQr` — after the `qrCheckedAt` update, inside the same transaction (import `stores` from `../../db/schema`):

```ts
    await tx.update(stores).set({ manualTransferEnabled: true, updatedAt: now })
      .where(and(eq(stores.orgId, ctx.orgId), eq(stores.id, ctx.storeId)))
```

`server/api/stores/[storeId]/payment-accounts/index.get.ts` — return the flag:

```ts
import { and, eq } from 'drizzle-orm'
import { stores } from '../../../../db/schema'
// ...
  const db = getDb()
  const [store] = await db.select({ manual: stores.manualTransferEnabled }).from(stores)
    .where(and(eq(stores.orgId, ctx.orgId), eq(stores.id, ctx.storeId)))
  return { account: await getPaymentAccount(db, ctx), manualTransferEnabled: store?.manual ?? false }
```

- [ ] **Step 4: Run tests**

Run: `npm run test:integration -- tests/integration/manual-transfer-settings.test.ts` → PASS
Run: `npm run typecheck` → no errors (fix any `StoreDetail` literal in tests/fixtures by adding `manualTransferEnabled: false`).

- [ ] **Step 5: Commit**

```bash
git add shared/schemas/identity.ts shared/types/identity.ts server/services/store/settings.ts server/services/payments/accounts.ts server/api/stores/[storeId]/payment-accounts/index.get.ts tests/integration/manual-transfer-settings.test.ts
git commit -m "feat(settings): manual transfer turns on with the account check"
```

---

### Task 4: Per-staff transfer permission

**Files:**
- Create: `server/services/payments/transfer-permission.ts`
- Modify: `shared/schemas/team.ts`, `shared/types/team.ts`, `server/services/identity/team.ts`, `server/api/stores/[storeId]/team/[userId].patch.ts`
- Test: `tests/integration/transfer-permission.test.ts`

**Interfaces:**
- Produces:
  - `export async function canConfirmTransfer(db: DbOrTx, ctx: StoreContext): Promise<boolean>`
  - `export async function listTransferConfirmers(db: DbOrTx, scope: { orgId: string, storeId: string }): Promise<string[]>` (user ids: active org owners + active store owners + active staff with permission)
  - `export async function setMemberTransferPermission(db: Db, ctx: StoreContext, targetUserId: string, allowed: boolean): Promise<void>`
  - `memberUpdateSchema` = `{ status?: 'ACTIVE'|'DISABLED', canConfirmTransfers?: boolean }` (at least one)
  - `TeamMember.canConfirmTransfers: boolean` (owners always `true`)

- [ ] **Step 1: Write the failing test**

```ts
// tests/integration/transfer-permission.test.ts
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { listTeam, setMemberTransferPermission } from '../../server/services/identity/team'
import { canConfirmTransfer, listTransferConfirmers } from '../../server/services/payments/transfer-permission'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { ownerCtx } from '../support/payment-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

const staffCtx = (t: Awaited<ReturnType<typeof createTenant>>, userId: string): StoreContext => ({ orgId: t.org.id, storeId: t.store.id, role: 'STAFF', userId })

describe('transfer permission', () => {
  it('always allows owners, allows staff only after the owner grants it', async () => {
    const t = await createTenant('tp1')
    const staff = await addStaff(t.store)
    expect(await canConfirmTransfer(getDb(), ownerCtx(t))).toBe(true)
    expect(await canConfirmTransfer(getDb(), staffCtx(t, staff.userId))).toBe(false)
    await setMemberTransferPermission(getDb(), ownerCtx(t), staff.userId, true)
    expect(await canConfirmTransfer(getDb(), staffCtx(t, staff.userId))).toBe(true)
    await setMemberTransferPermission(getDb(), ownerCtx(t), staff.userId, false)
    expect(await canConfirmTransfer(getDb(), staffCtx(t, staff.userId))).toBe(false)
  })

  it('reports the flag in the team list and lists only permitted users as confirmers', async () => {
    const t = await createTenant('tp2')
    const allowed = await addStaff(t.store)
    const other = await addStaff(t.store)
    await setMemberTransferPermission(getDb(), ownerCtx(t), allowed.userId, true)
    const team = await listTeam(getDb(), ownerCtx(t))
    expect(team.members.find(m => m.userId === allowed.userId)?.canConfirmTransfers).toBe(true)
    expect(team.members.find(m => m.userId === other.userId)?.canConfirmTransfers).toBe(false)
    expect(team.members.find(m => m.userId === t.owner.userId)?.canConfirmTransfers).toBe(true)
    const ids = await listTransferConfirmers(getDb(), { orgId: t.org.id, storeId: t.store.id })
    expect(ids.sort()).toEqual([t.owner.userId, allowed.userId].sort())
  })

  it('does not count disabled staff as confirmers', async () => {
    const t = await createTenant('tp3')
    const staff = await addStaff(t.store, { status: 'DISABLED' })
    await setMemberTransferPermission(getDb(), ownerCtx(t), staff.userId, true)
    expect(await listTransferConfirmers(getDb(), { orgId: t.org.id, storeId: t.store.id })).toEqual([t.owner.userId])
  })

  it('cannot change an unknown member', async () => {
    const t = await createTenant('tp4')
    await expect(setMemberTransferPermission(getDb(), ownerCtx(t), 'nobody', true)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm run test:integration -- tests/integration/transfer-permission.test.ts`
Expected: FAIL — module `transfer-permission` not found.

- [ ] **Step 3: Implement**

```ts
// server/services/payments/transfer-permission.ts
import { and, eq } from 'drizzle-orm'
import type { StoreContext } from '../../auth/guards'
import type { DbOrTx } from '../../db/client'
import { organizationMembers, storeMembers } from '../../db/schema'

export async function canConfirmTransfer(db: DbOrTx, ctx: StoreContext): Promise<boolean> {
  if (ctx.role === 'OWNER') return true
  const [row] = await db.select({ allowed: storeMembers.canConfirmTransfers }).from(storeMembers).where(and(
    eq(storeMembers.orgId, ctx.orgId),
    eq(storeMembers.storeId, ctx.storeId),
    eq(storeMembers.userId, ctx.userId),
    eq(storeMembers.status, 'ACTIVE'),
  )).limit(1)
  return row?.allowed === true
}

export async function listTransferConfirmers(db: DbOrTx, scope: { orgId: string, storeId: string }): Promise<string[]> {
  const [owners, members] = await Promise.all([
    db.select({ userId: organizationMembers.userId }).from(organizationMembers).where(and(
      eq(organizationMembers.orgId, scope.orgId), eq(organizationMembers.status, 'ACTIVE'), eq(organizationMembers.role, 'OWNER'),
    )),
    db.select({ userId: storeMembers.userId, role: storeMembers.role, allowed: storeMembers.canConfirmTransfers }).from(storeMembers).where(and(
      eq(storeMembers.orgId, scope.orgId), eq(storeMembers.storeId, scope.storeId), eq(storeMembers.status, 'ACTIVE'),
    )),
  ])
  const ids = new Set(owners.map(o => o.userId))
  for (const m of members) if (m.role === 'OWNER' || m.allowed) ids.add(m.userId)
  return [...ids]
}
```

`shared/schemas/team.ts` — keep `memberStatusSchema` export name for compatibility but widen it:

```ts
export const memberStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  canConfirmTransfers: z.boolean().optional(),
}).refine(v => v.status !== undefined || v.canConfirmTransfers !== undefined, 'Không có thay đổi nào')
export type MemberStatusInput = z.output<typeof memberStatusSchema>
```

`shared/types/team.ts` — `TeamMember`: add `canConfirmTransfers: boolean`.

`server/services/identity/team.ts`:
- in the `staff` select add `canConfirmTransfers: storeMembers.canConfirmTransfers`;
- org owners map: add `canConfirmTransfers: true`;
- staff map: `canConfirmTransfers: member.role === 'OWNER' || member.canConfirmTransfers` (spread already includes the column; override it).
- add:

```ts
export async function setMemberTransferPermission(db: Db, ctx: StoreContext, targetUserId: string, allowed: boolean): Promise<void> {
  const [row] = await db
    .update(storeMembers)
    .set({ canConfirmTransfers: allowed, updatedAt: new Date() })
    .where(and(eq(storeMembers.orgId, ctx.orgId), eq(storeMembers.storeId, ctx.storeId), eq(storeMembers.userId, targetUserId)))
    .returning({ userId: storeMembers.userId })
  if (!row) throw new AppError('NOT_FOUND', 'Không tìm thấy')
}
```

`server/api/stores/[storeId]/team/[userId].patch.ts` — replace the two body lines:

```ts
  const body = await parseBody(event, memberStatusSchema)
  if (body.status !== undefined) await setMemberStatus(getDb(), ctx, userId, body.status)
  if (body.canConfirmTransfers !== undefined) await setMemberTransferPermission(getDb(), ctx, userId, body.canConfirmTransfers)
  return { ok: true }
```

(import `setMemberTransferPermission` alongside `setMemberStatus`).

- [ ] **Step 4: Run tests**

Run: `npm run test:integration -- tests/integration/transfer-permission.test.ts` → PASS
Run: `npx vitest run --project nuxt tests/nuxt/app` (team panel tests must still pass; fix `TeamMember` fixtures by adding `canConfirmTransfers`) → PASS
Run: `npm run typecheck` → no errors.

- [ ] **Step 5: Commit**

```bash
git add server/services/payments/transfer-permission.ts shared/schemas/team.ts shared/types/team.ts server/services/identity/team.ts "server/api/stores/[storeId]/team/[userId].patch.ts" tests/integration/transfer-permission.test.ts tests/nuxt
git commit -m "feat(team): per-staff permission to confirm transfers"
```

---

### Task 5: Confirm a manual transfer

**Files:**
- Create: `server/services/payments/confirm-transfer.ts`, `server/api/stores/[storeId]/orders/[orderId]/confirm-transfer.post.ts`, `shared/schemas/transfer.ts`
- Modify: `server/services/payments/confirm-payment.ts` (eventType union), `server/utils/log-path.ts`, `app/utils/order-view.ts` (event label)
- Test: `tests/integration/confirm-transfer.test.ts`, `tests/api/confirm-transfer-api.test.ts`

**Interfaces:**
- Consumes: `storeTransferMode` (Task 2), `canConfirmTransfer` (Task 4), `confirmOrderPayment`, `lockOrgPayments`, `lockOrderGraph`, `notifyNewOrder`.
- Produces:
  - `confirmTransferSchema = z.object({ expectedPaymentStatus: z.literal('PENDING') })`
  - `export async function confirmManualTransfer(db: Db, ctx: StoreContext, input: { orderId: string, expectedPaymentStatus: 'PENDING' }): Promise<{ orderId: string, publicCode: string, fulfillmentType: FulfillmentType, totalVnd: number }>`
  - Route `POST /api/stores/:storeId/orders/:orderId/confirm-transfer` → `{ orderId }`
  - `ConfirmArgs.eventType` adds `'TRANSFER_CONFIRMED'`

- [ ] **Step 1: Write the failing integration test**

```ts
// tests/integration/confirm-transfer.test.ts
import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { orderEvents, orderPayments, orders, paymentAttempts, stores } from '../../server/db/schema'
import { setMemberTransferPermission } from '../../server/services/identity/team'
import { confirmManualTransfer } from '../../server/services/payments/confirm-transfer'
import { cancelStaleAwaitingOrders } from '../../server/services/payments/expire-payment-attempts'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'
import { createPaymentAccount, ownerCtx, setupBankQr } from '../support/payment-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

type Tenant = Awaited<ReturnType<typeof createTenant>>
const staffCtx = (t: Tenant, userId: string): StoreContext => ({ orgId: t.org.id, storeId: t.store.id, role: 'STAFF', userId })

async function manualStore(label: string) {
  const t = await createTenant(label)
  const account = await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
  await getDb().update(stores).set({ manualTransferEnabled: true }).where(eq(stores.id, t.store.id))
  return { t, account }
}

async function pendingOrder(t: Tenant, accountId: string, createdAt = new Date()) {
  const order = await createOrderRow(t.store, { paymentMethod: 'BANK_QR', status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING', totalVnd: 70_000, createdAt })
  await getDb().insert(paymentAttempts).values({
    orgId: t.org.id, storeId: t.store.id, orderId: order.id, accountId,
    bankCode: 'VCB', accountNumber: '9988776655', accountHolder: 'NGUYEN VAN A',
    paymentCode: `ZO${order.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`, transferContent: 'ZOXXXXXXXX',
    expectedAmountVnd: 70_000, expiresAt: new Date(createdAt.getTime() + 15 * 60_000),
  })
  return order
}

const rowOf = async (id: string) => (await getDb().select().from(orders).where(eq(orders.id, id)))[0]!

describe('confirmManualTransfer', () => {
  it('moves a pending manual order to the kitchen and records who confirmed', async () => {
    const { t, account } = await manualStore('ct1')
    const order = await pendingOrder(t, account.id)
    await confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' })
    expect(await rowOf(order.id)).toMatchObject({ status: 'NEW', paymentStatus: 'PAID' })
    const [payment] = await getDb().select().from(orderPayments).where(eq(orderPayments.orderId, order.id))
    expect(payment).toMatchObject({ method: 'BANK_MANUAL', amountVnd: 70_000, recordedBy: t.owner.userId, note: null })
    const [event] = await getDb().select().from(orderEvents).where(eq(orderEvents.orderId, order.id))
    expect(event).toMatchObject({ eventType: 'TRANSFER_CONFIRMED', actorUserId: t.owner.userId, fromState: 'AWAITING_PAYMENT', toState: 'NEW' })
  })

  it('lets permitted staff confirm and forbids other staff', async () => {
    const { t, account } = await manualStore('ct2')
    const allowed = await addStaff(t.store)
    const other = await addStaff(t.store)
    await setMemberTransferPermission(getDb(), ownerCtx(t), allowed.userId, true)
    const first = await pendingOrder(t, account.id)
    await expect(confirmManualTransfer(getDb(), staffCtx(t, other.userId), { orderId: first.id, expectedPaymentStatus: 'PENDING' }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' })
    await confirmManualTransfer(getDb(), staffCtx(t, allowed.userId), { orderId: first.id, expectedPaymentStatus: 'PENDING' })
    expect((await rowOf(first.id)).paymentStatus).toBe('PAID')
  })

  it('only one of two concurrent confirmations wins', async () => {
    const { t, account } = await manualStore('ct3')
    const order = await pendingOrder(t, account.id)
    const results = await Promise.allSettled([
      confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' }),
      confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' }),
    ])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.find(r => r.status === 'rejected')).toMatchObject({ reason: { code: 'STATUS_CONFLICT' } })
    expect(await getDb().select().from(orderPayments).where(eq(orderPayments.orderId, order.id))).toHaveLength(1)
  })

  it('toggle off: still confirms orders that were already pending', async () => {
    const { t, account } = await manualStore('ct4')
    const order = await pendingOrder(t, account.id)
    await getDb().update(stores).set({ manualTransferEnabled: false }).where(eq(stores.id, t.store.id))
    await confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' })
    expect((await rowOf(order.id)).status).toBe('NEW')
  })

  it('AUTO store: refuses manual confirmation and leaves the order to SePay', async () => {
    const t = await createTenant('ct5')
    const { account } = await setupBankQr(t.store)
    const order = await pendingOrder(t, account.id)
    await expect(confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' }))
      .rejects.toMatchObject({ code: 'STATUS_CONFLICT' })
    expect((await rowOf(order.id)).status).toBe('AWAITING_PAYMENT')
  })

  it('refuses non-transfer, cancelled or already paid orders', async () => {
    const { t } = await manualStore('ct6')
    const cash = await createOrderRow(t.store)
    const cancelled = await createOrderRow(t.store, { paymentMethod: 'BANK_QR', status: 'CANCELLED', paymentStatus: 'UNPAID' })
    for (const order of [cash, cancelled]) {
      await expect(confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' }))
        .rejects.toMatchObject({ code: 'STATUS_CONFLICT' })
    }
  })

  it('is never auto-cancelled by the stale-order job', async () => {
    const { t, account } = await manualStore('ct7')
    const order = await pendingOrder(t, account.id, new Date(Date.now() - 2 * 86_400_000))
    expect(await cancelStaleAwaitingOrders(getDb(), new Date())).toBe(0)
    expect((await rowOf(order.id)).status).toBe('AWAITING_PAYMENT')
  })

  it('a SePay transfer arriving after a manual confirmation never credits the order twice', async () => {
    const t = await createTenant('ct8')
    // TESTING (not ACTIVE) integration: store is still in MANUAL mode but webhooks can be recorded.
    const setup = await createPaymentSetup(t, { status: 'TESTING' })
    await getDb().update(stores).set({ manualTransferEnabled: true }).where(eq(stores.id, t.store.id))
    const { order, attempt } = await createAwaitingOrder(setup, { amountVnd: 70_000 })
    await confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' })
    const bt = await recordBankTransaction(getDb(), bankTxInput(setup, { paymentCode: attempt.paymentCode, amountVnd: 70_000 }))
    await matchTransaction(getDb(), bt.id)
    expect(await getDb().select().from(orderPayments).where(eq(orderPayments.orderId, order.id))).toHaveLength(1)
    const [tx] = await getDb().select().from(bankTransactions).where(eq(bankTransactions.id, bt.id))
    expect(tx!.reconciliationStatus).not.toBe('MATCHED')
  })
})
```

Extra imports for the last case: `bankTransactions` from the schema, `matchTransaction` from `../../server/services/payments/match-transaction`, `recordBankTransaction` from `../../server/services/payments/record-bank-transaction`, `bankTxInput, createAwaitingOrder, createPaymentSetup` from `../support/webhook-fixtures`. Check `bankTxInput`'s override keys and the `reconciliation_status` enum values in `server/db/schema/payment-webhook.ts`, and adjust names (e.g. `MATCHED`) to the real ones.

Before writing, check `insertRawOrder` in `tests/support/checkout-fixtures.ts` accepts `createdAt`; if not, set it with a follow-up `update(orders).set({ createdAt })`.

- [ ] **Step 2: Run to verify it fails**

Run: `npm run test:integration -- tests/integration/confirm-transfer.test.ts`
Expected: FAIL — module `confirm-transfer` not found.

- [ ] **Step 3: Implement the service**

`server/services/payments/confirm-payment.ts` — widen the union:

```ts
  eventType: 'PAYMENT_CONFIRMED' | 'PAYMENT_ASSIGNED' | 'PAYMENT_MANUAL_BANK' | 'TRANSFER_CONFIRMED'
```

```ts
// shared/schemas/transfer.ts
import { z } from 'zod'

export const confirmTransferSchema = z.object({ expectedPaymentStatus: z.literal('PENDING') })
export type ConfirmTransferInput = z.output<typeof confirmTransferSchema>
```

```ts
// server/services/payments/confirm-transfer.ts
import type { FulfillmentType } from '#shared/enums'
import type { StoreContext } from '../../auth/guards'
import type { Db } from '../../db/client'
import { AppError } from '../../utils/errors'
import { uuid } from '../../utils/ids'
import { storeTransferMode } from './attempts'
import { confirmOrderPayment } from './confirm-payment'
import { lockOrderGraph } from './lock-order-graph'
import { lockOrgPayments } from './payment-lock'
import { canConfirmTransfer } from './transfer-permission'

const conflict = () => new AppError('STATUS_CONFLICT', 'Trạng thái thanh toán của đơn đã thay đổi')

export async function confirmManualTransfer(
  db: Db,
  ctx: StoreContext,
  input: { orderId: string, expectedPaymentStatus: 'PENDING' },
): Promise<{ orderId: string, publicCode: string, fulfillmentType: FulfillmentType, totalVnd: number }> {
  if (!uuid.safeParse(input.orderId).success) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  if (!(await canConfirmTransfer(db, ctx))) throw new AppError('FORBIDDEN', 'Bạn chưa được cấp quyền xác nhận chuyển khoản')
  return db.transaction(async (tx) => {
    await lockOrgPayments(tx, ctx.orgId)
    const { attempts, order } = await lockOrderGraph(tx, { orgId: ctx.orgId, storeId: ctx.storeId, orderId: input.orderId })
    if (!order) throw new AppError('NOT_FOUND', 'Không tìm thấy')
    if (order.paymentMethod !== 'BANK_QR' || order.status !== 'AWAITING_PAYMENT' || order.paymentStatus !== input.expectedPaymentStatus) throw conflict()
    if ((await storeTransferMode(tx, ctx)) === 'AUTO') throw conflict()
    await confirmOrderPayment(tx, {
      order,
      method: 'BANK_MANUAL',
      amountVnd: order.totalVnd,
      bankTransactionId: null,
      paymentCodeAttemptId: null,
      actorUserId: ctx.userId,
      late: !attempts.some(a => a.status === 'PENDING'),
      eventType: 'TRANSFER_CONFIRMED',
      note: null,
      metadata: {},
    })
    return { orderId: order.id, publicCode: order.publicCode, fulfillmentType: order.fulfillmentType, totalVnd: order.totalVnd }
  })
}
```

Check where `uuid` (the zod uuid schema used in `manual-payments.ts`) is imported from and use the same import.

- [ ] **Step 4: Run the integration test**

Run: `npm run test:integration -- tests/integration/confirm-transfer.test.ts`
Expected: PASS

- [ ] **Step 5: Write the failing API test**

```ts
// tests/api/confirm-transfer-api.test.ts
import { fileURLToPath } from 'node:url'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { paymentAttempts, storeMembers, stores } from '../../server/db/schema'
import { createTestAuth } from '../support/auth'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'
import { createPaymentAccount } from '../support/payment-fixtures'

const auth = await createTestAuth()
process.env.AUTH_TEST_JWKS = auth.jwksJson
await setup({ rootDir: fileURLToPath(new URL('../..', import.meta.url)), server: true, build: true, nuxtConfig: { typescript: { typeCheck: false } } })

let a: Awaited<ReturnType<typeof createTenant>>
const tokens: Record<string, string> = {}
let accountId = ''
beforeAll(async () => {
  await resetDb()
  a = await createTenant('cta')
  const b = await createTenant('ctb')
  accountId = (await createPaymentAccount(a.store, { qrCheckedAt: new Date() })).id
  await getDb().update(stores).set({ manualTransferEnabled: true }).where(eq(stores.id, a.store.id))
  const allowed = await addStaff(a.store)
  const plain = await addStaff(a.store)
  const disabled = await addStaff(a.store, { status: 'DISABLED' })
  await getDb().update(storeMembers).set({ canConfirmTransfers: true }).where(eq(storeMembers.userId, allowed.userId))
  await getDb().update(storeMembers).set({ canConfirmTransfers: true }).where(eq(storeMembers.userId, disabled.userId))
  const sign = (u: { userId: string, email: string }) => auth.sign({ sub: u.userId, email: u.email, emailVerified: true })
  Object.assign(tokens, { owner: await sign(a.owner), allowed: await sign(allowed), plain: await sign(plain), disabled: await sign(disabled), outsider: await sign(b.owner) })
})
afterAll(closeDb)

async function pending() {
  const order = await createOrderRow(a.store, { paymentMethod: 'BANK_QR', status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING' })
  await getDb().insert(paymentAttempts).values({ orgId: a.org.id, storeId: a.store.id, orderId: order.id, accountId, bankCode: 'VCB', accountNumber: '9988776655', accountHolder: 'NGUYEN VAN A', paymentCode: `ZO${order.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`, transferContent: 'ZO', expectedAmountVnd: 50_000, expiresAt: new Date(Date.now() + 900_000) })
  return order
}

async function confirm(orderId: string, token?: string) {
  const res = await fetch(`/api/stores/${a.store.id}/orders/${orderId}/confirm-transfer`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ expectedPaymentStatus: 'PENDING' }),
  })
  return { status: res.status, cache: res.headers.get('cache-control') }
}

it.each([
  ['anonymous', undefined, 401],
  ['outsider', 'outsider', 404],
  ['disabled staff', 'disabled', 404],
  ['staff without permission', 'plain', 403],
  ['permitted staff', 'allowed', 200],
  ['owner', 'owner', 200],
] as const)('%s → %i', async (_label, who, status) => {
  const order = await pending()
  expect(await confirm(order.id, who ? tokens[who] : undefined)).toEqual({ status, cache: 'no-store' })
})
```

Note: confirm the status code `requireStoreStaff` returns for a disabled member (it throws `notFound()` → 404) before asserting; adjust the row if the guard differs.

- [ ] **Step 6: Implement the route and log path**

```ts
// server/api/stores/[storeId]/orders/[orderId]/confirm-transfer.post.ts
import { getRouterParam, setHeader } from 'h3'
import { confirmTransferSchema } from '#shared/schemas/transfer'
import { requireStoreStaff } from '../../../../../auth/guards'
import { getDb } from '../../../../../db/client'
import { confirmManualTransfer } from '../../../../../services/payments/confirm-transfer'
import { notifyNewOrder } from '../../../../../services/push/notify'
import { defineApiHandler } from '../../../../../utils/api-handler'
import { requireUuidParam } from '../../../../../utils/ids'
import { parseBody } from '../../../../../utils/validation'

export default defineApiHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  const ctx = await requireStoreStaff(event, getRouterParam(event, 'storeId'))
  const orderId = requireUuidParam(event, 'orderId')
  const body = await parseBody(event, confirmTransferSchema)
  const db = getDb()
  const result = await confirmManualTransfer(db, ctx, { orderId, expectedPaymentStatus: body.expectedPaymentStatus })
  await notifyNewOrder(db, { orgId: ctx.orgId, storeId: ctx.storeId }, { publicCode: result.publicCode, fulfillmentType: result.fulfillmentType, totalVnd: result.totalVnd })
  return { orderId: result.orderId }
})
```

`server/utils/log-path.ts` — add `'confirm-transfer'` and `'transfer-reported'` to the `fixed` set.

`app/utils/order-view.ts` — next to `PAYMENT_MANUAL_BANK`, add:

```ts
  TRANSFER_CONFIRMED: 'Xác nhận đã nhận chuyển khoản',
```

- [ ] **Step 7: Run tests**

Run: `npm run test:api -- tests/api/confirm-transfer-api.test.ts` → PASS
Run: `npx vitest run --project unit tests/unit/server` → PASS (route inventory picks up the new file).

- [ ] **Step 8: Commit**

```bash
git add shared/schemas/transfer.ts server/services/payments/confirm-payment.ts server/services/payments/confirm-transfer.ts "server/api/stores/[storeId]/orders/[orderId]/confirm-transfer.post.ts" server/utils/log-path.ts app/utils/order-view.ts tests/integration/confirm-transfer.test.ts tests/api/confirm-transfer-api.test.ts
git commit -m "feat(payments): confirm manual bank transfers"
```

---

### Task 6: Push "chờ xác nhận chuyển khoản" to permitted users

**Files:**
- Modify: `server/services/push/notify.ts`, `server/services/push/subscriptions.ts`, `server/services/ordering/create-order.ts:107-116`
- Test: `tests/integration/transfer-push.test.ts`, `tests/unit/server/push-notify.test.ts` (create or extend the existing push unit test — search `buildOrderNotification` in `tests/`)

**Interfaces:**
- Consumes: `listTransferConfirmers` (Task 4), `storeTransferMode` (Task 2).
- Produces:
  - `export function buildTransferPendingNotification(order: { publicCode: string, totalVnd: number }, reported: boolean): OrderNotification`
  - `export async function notifyTransferPending(db: Db, scope: { orgId: string, storeId: string }, order: { publicCode: string, totalVnd: number }, reported = false): Promise<void>`
  - `listStoreSubscriptions(db, scope, userIds?: string[])`

- [ ] **Step 1: Write the failing tests**

Unit (`tests/unit/server/push-notify.test.ts`, add):

```ts
import { buildTransferPendingNotification } from '../../../server/services/push/notify'

it('builds the pending-transfer notification', () => {
  expect(buildTransferPendingNotification({ publicCode: 'A12', totalVnd: 70_000 }, false)).toEqual({
    title: 'Đơn #A12 chờ xác nhận chuyển khoản',
    body: '70.000 ₫ · Mở app ngân hàng để kiểm tra',
    url: '/app/orders',
    tag: 'transfer-A12',
  })
  expect(buildTransferPendingNotification({ publicCode: 'A12', totalVnd: 70_000 }, true).title).toBe('Khách báo đã chuyển · Đơn #A12')
})
```

Check `formatVnd(70_000)` output in `shared/money.ts` and use exactly that string in the expectation.

Integration (`tests/integration/transfer-push.test.ts`) — recipients:

```ts
import { afterAll, beforeEach, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { pushSubscriptions } from '../../server/db/schema'
import { listStoreSubscriptions } from '../../server/services/push/subscriptions'
import { setMemberTransferPermission } from '../../server/services/identity/team'
import { listTransferConfirmers } from '../../server/services/payments/transfer-permission'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { ownerCtx } from '../support/payment-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

it('recipients: only owners and permitted staff devices receive pending-transfer pushes', async () => {
  const t = await createTenant('tpu')
  const allowed = await addStaff(t.store)
  const plain = await addStaff(t.store)
  await setMemberTransferPermission(getDb(), ownerCtx(t), allowed.userId, true)
  for (const [i, user] of [t.owner, allowed, plain].entries()) {
    await getDb().insert(pushSubscriptions).values({ orgId: t.org.id, storeId: t.store.id, userId: user.userId, endpoint: `https://push.example/${i}`, p256dh: 'k', auth: 'a' })
  }
  const scope = { orgId: t.org.id, storeId: t.store.id }
  const subs = await listStoreSubscriptions(getDb(), scope, await listTransferConfirmers(getDb(), scope))
  expect(subs.map(s => s.userId).sort()).toEqual([t.owner.userId, allowed.userId].sort())
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run --project unit tests/unit/server/push-notify.test.ts` → FAIL (export missing)
Run: `npm run test:integration -- tests/integration/transfer-push.test.ts` → FAIL (filter ignored, 3 rows)

- [ ] **Step 3: Implement**

`server/services/push/subscriptions.ts`:

```ts
export async function listStoreSubscriptions(db: DbOrTx, scope: { orgId: string, storeId: string }, userIds?: string[]) {
  if (userIds && userIds.length === 0) return []
  return db
    .select()
    .from(pushSubscriptions)
    .where(and(
      eq(pushSubscriptions.orgId, scope.orgId),
      eq(pushSubscriptions.storeId, scope.storeId),
      userIds ? inArray(pushSubscriptions.userId, userIds) : undefined,
    ))
}
```

(import `inArray`).

`server/services/push/notify.ts` — extract the sending loop of `notifyNewOrder` into a private `sendToSubscriptions(db, scope, subs, payload)` and add:

```ts
export function buildTransferPendingNotification(order: { publicCode: string, totalVnd: number }, reported: boolean): OrderNotification {
  return {
    title: reported ? `Khách báo đã chuyển · Đơn #${order.publicCode}` : `Đơn #${order.publicCode} chờ xác nhận chuyển khoản`,
    body: `${formatVnd(order.totalVnd)} · Mở app ngân hàng để kiểm tra`,
    url: '/app/orders',
    tag: `transfer-${order.publicCode}`,
  }
}

/** Best-effort push to the owners and staff allowed to confirm transfers. */
export async function notifyTransferPending(db: Db, scope: { orgId: string, storeId: string }, order: { publicCode: string, totalVnd: number }, reported = false): Promise<void> {
  if (!pushConfigured()) return
  try {
    const subs = await listStoreSubscriptions(db, scope, await listTransferConfirmers(db, scope))
    await sendToSubscriptions(db, subs, JSON.stringify(buildTransferPendingNotification(order, reported)))
  }
  catch (err) {
    logger.warn('push.notify_failed', { storeId: scope.storeId, err })
  }
}
```

`sendToSubscriptions(db, subs, payload)` holds the existing `configureVapid()` / `Promise.allSettled` / prune-404/410 logic; `notifyNewOrder` calls it with `listStoreSubscriptions(db, scope)`.

`server/services/ordering/create-order.ts` — after the existing NEW-order notify block:

```ts
    if (!result.replayed && result.response.status === 'AWAITING_PAYMENT'
      && (await storeTransferMode(db, { orgId: store.orgId, storeId: store.id })) === 'MANUAL') {
      await notifyTransferPending(db, { orgId: store.orgId, storeId: store.id }, {
        publicCode: result.response.publicCode,
        totalVnd: result.response.totalVnd,
      })
    }
```

Update the comment above the first block to: `// COD orders push the kitchen now; manual bank transfers push only the people who can confirm them.`

- [ ] **Step 4: Run tests**

Run: `npx vitest run --project unit tests/unit/server/push-notify.test.ts` → PASS
Run: `npm run test:integration -- tests/integration/transfer-push.test.ts tests/integration/create-order.test.ts` → PASS

- [ ] **Step 5: Commit**

```bash
git add server/services/push server/services/ordering/create-order.ts tests/unit/server/push-notify.test.ts tests/integration/transfer-push.test.ts
git commit -m "feat(push): notify confirmers about pending manual transfers"
```

---

### Task 7: Customer "Tôi đã chuyển khoản" + public view fields

**Files:**
- Create: `server/services/payments/report-transfer.ts`, `server/api/public/orders/[token]/transfer-reported.post.ts`
- Modify: `server/services/ordering/public-view.ts`, `shared/types/order.ts` (`PublicOrderView`)
- Test: `tests/integration/report-transfer.test.ts`, `tests/integration/public-view.test.ts` (extend)

**Interfaces:**
- Consumes: `findOrderRefByGuestToken`, `storeTransferMode`, `notifyTransferPending`, `consumeRateLimit`, `REPAY_RATE_LIMIT`.
- Produces:
  - `export async function reportTransfer(db: Db, ref: OrderRef, now = new Date()): Promise<{ reported: boolean, publicCode: string, totalVnd: number }>` (`reported` = true only on the first report)
  - Route `POST /api/public/orders/:token/transfer-reported` → `{ reportedAt: string }`
  - `PublicOrderView.manualConfirm: boolean`, `PublicOrderView.transferReportedAt: string | null`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/integration/report-transfer.test.ts
import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { orders, stores } from '../../server/db/schema'
import { reportTransfer } from '../../server/services/payments/report-transfer'
import { resetDb } from '../support/db'
import { createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'
import { createPaymentAccount, setupBankQr } from '../support/payment-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

async function manualTenant(label: string) {
  const t = await createTenant(label)
  await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
  await getDb().update(stores).set({ manualTransferEnabled: true }).where(eq(stores.id, t.store.id))
  return t
}
const refOf = (t: Awaited<ReturnType<typeof createTenant>>, orderId: string) => ({ orgId: t.org.id, storeId: t.store.id, orderId })
const pendingQr = { paymentMethod: 'BANK_QR', status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING' } as const

it('records the first report only, idempotently', async () => {
  const t = await manualTenant('rt1')
  const order = await createOrderRow(t.store, pendingQr)
  const first = await reportTransfer(getDb(), refOf(t, order.id), new Date('2026-12-10T03:00:00Z'))
  const second = await reportTransfer(getDb(), refOf(t, order.id), new Date('2026-12-10T03:05:00Z'))
  expect(first.reported).toBe(true)
  expect(second.reported).toBe(false)
  const [row] = await getDb().select().from(orders).where(eq(orders.id, order.id))
  expect(row!.transferReportedAt?.toISOString()).toBe('2026-12-10T03:00:00.000Z')
})

it('refuses paid, cancelled and AUTO-mode orders without writing', async () => {
  const t = await manualTenant('rt2')
  const paid = await createOrderRow(t.store, { paymentMethod: 'BANK_QR', status: 'NEW', paymentStatus: 'PAID' })
  const cancelled = await createOrderRow(t.store, { paymentMethod: 'BANK_QR', status: 'CANCELLED', paymentStatus: 'UNPAID' })
  for (const order of [paid, cancelled]) {
    await expect(reportTransfer(getDb(), refOf(t, order.id))).rejects.toMatchObject({ code: 'STATUS_CONFLICT' })
  }
  const auto = await createTenant('rt3')
  await setupBankQr(auto.store)
  const autoOrder = await createOrderRow(auto.store, pendingQr)
  await expect(reportTransfer(getDb(), refOf(auto, autoOrder.id))).rejects.toMatchObject({ code: 'STATUS_CONFLICT' })
  const rows = await getDb().select({ at: orders.transferReportedAt }).from(orders)
  expect(rows.every(r => r.at === null)).toBe(true)
})
```

Extend `tests/integration/public-view.test.ts` with a case: manual store + pending BANK_QR order → `view.manualConfirm === true`, `view.transferReportedAt === null`; AUTO store (`setupBankQr`) → `manualConfirm === false`. Follow the file's existing setup for creating an order with a known guest token.

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test:integration -- tests/integration/report-transfer.test.ts tests/integration/public-view.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement**

```ts
// server/services/payments/report-transfer.ts
import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { orders } from '../../db/schema'
import { AppError } from '../../utils/errors'
import { type OrderRef, storeTransferMode } from './attempts'

export async function reportTransfer(db: Db, ref: OrderRef, now = new Date()): Promise<{ reported: boolean, publicCode: string, totalVnd: number }> {
  const [order] = await db.select().from(orders).where(and(eq(orders.orgId, ref.orgId), eq(orders.storeId, ref.storeId), eq(orders.id, ref.orderId)))
  if (!order) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  const pending = order.paymentMethod === 'BANK_QR' && order.status === 'AWAITING_PAYMENT' && order.paymentStatus === 'PENDING'
  if (!pending || (await storeTransferMode(db, ref)) === 'AUTO') throw new AppError('STATUS_CONFLICT', 'Đơn này không cần báo chuyển khoản')
  const updated = await db.update(orders).set({ transferReportedAt: now })
    .where(and(eq(orders.id, order.id), isNull(orders.transferReportedAt)))
    .returning({ id: orders.id })
  return { reported: updated.length === 1, publicCode: order.publicCode, totalVnd: order.totalVnd }
}
```

```ts
// server/api/public/orders/[token]/transfer-reported.post.ts
import { getRouterParam, setHeader } from 'h3'
import { getDb } from '../../../../db/client'
import { findOrderRefByGuestToken } from '../../../../services/payments/attempts'
import { REPAY_RATE_LIMIT } from '../../../../services/payments/constants'
import { reportTransfer } from '../../../../services/payments/report-transfer'
import { consumeRateLimit } from '../../../../services/ordering/rate-limit'
import { notifyTransferPending } from '../../../../services/push/notify'
import { defineApiHandler } from '../../../../utils/api-handler'
import { AppError } from '../../../../utils/errors'

export default defineApiHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  const db = getDb()
  const ref = await findOrderRefByGuestToken(db, getRouterParam(event, 'token') ?? '')
  if (!ref) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  if (!(await consumeRateLimit(db, `repay:${ref.orderId}`, REPAY_RATE_LIMIT))) {
    throw new AppError('RATE_LIMITED', 'Bạn thao tác quá nhanh, vui lòng thử lại sau')
  }
  const now = new Date()
  const result = await reportTransfer(db, ref, now)
  if (result.reported) {
    await notifyTransferPending(db, { orgId: ref.orgId, storeId: ref.storeId }, { publicCode: result.publicCode, totalVnd: result.totalVnd }, true)
  }
  return { reportedAt: now.toISOString() }
})
```

`shared/types/order.ts` `PublicOrderView` add:

```ts
  /** Pending bank transfer that the store confirms by hand (no SePay). */
  manualConfirm: boolean
  transferReportedAt: string | null
```

`server/services/ordering/public-view.ts`: select `orgId: orders.orgId` and `transferReportedAt: orders.transferReportedAt`; compute

```ts
  const pendingQr = order.paymentMethod === 'BANK_QR' && order.status === 'AWAITING_PAYMENT' && order.paymentStatus === 'PENDING'
  const manualConfirm = pendingQr && (await storeTransferMode(db, { orgId: order.orgId, storeId: order.storeId })) !== 'AUTO'
```

and return `manualConfirm`, `transferReportedAt: order.transferReportedAt?.toISOString() ?? null`; reuse `pendingQr` for the `qr` ternary.

- [ ] **Step 4: Run tests**

Run: `npm run test:integration -- tests/integration/report-transfer.test.ts tests/integration/public-view.test.ts` → PASS
Run: `npm run typecheck` → fix any `PublicOrderView` literals in `tests/nuxt` by adding `manualConfirm: false, transferReportedAt: null`.

- [ ] **Step 5: Commit**

```bash
git add server/services/payments/report-transfer.ts "server/api/public/orders/[token]/transfer-reported.post.ts" server/services/ordering/public-view.ts shared/types/order.ts tests/integration tests/nuxt
git commit -m "feat(order): customer can report a manual transfer"
```

---

### Task 8: Board data for manual transfers

**Files:**
- Modify: `shared/types/orders.ts` (`BoardOrder`, `BoardResponse`), `server/services/ordering/board.ts`
- Test: `tests/integration/order-board.test.ts` (extend)

**Interfaces:**
- Consumes: `storeTransferMode`, `canConfirmTransfer`.
- Produces:
  - `export interface BoardTransfer { manual: boolean, reportedAt: string | null, paymentCode: string | null }`
  - `BoardOrder.transfer: BoardTransfer | null` (non-null only for BANK_QR + AWAITING_PAYMENT + PENDING)
  - `BoardResponse.canConfirmTransfers: boolean`

- [ ] **Step 1: Write the failing test** (append to `tests/integration/order-board.test.ts`, reuse its helpers/imports)

```ts
it('exposes manual transfer details and the viewer permission on the awaiting tab', async () => {
  const t = await createTenant('bt1')
  const account = await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
  await getDb().update(stores).set({ manualTransferEnabled: true }).where(eq(stores.id, t.store.id))
  const order = await createOrderRow(t.store, { paymentMethod: 'BANK_QR', status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING', transferReportedAt: new Date('2026-12-10T03:00:00Z') })
  await getDb().insert(paymentAttempts).values({ orgId: t.org.id, storeId: t.store.id, orderId: order.id, accountId: account.id, bankCode: 'VCB', accountNumber: '9988776655', accountHolder: 'NGUYEN VAN A', paymentCode: 'ZOABCD1234', transferContent: 'ZOABCD1234', expectedAmountVnd: 50_000, expiresAt: new Date(Date.now() + 900_000) })
  const staff = await addStaff(t.store)

  const asOwner = await listBoard(getDb(), ownerCtx(t), { tab: 'awaiting_payment' })
  expect(asOwner.canConfirmTransfers).toBe(true)
  expect(asOwner.orders[0]!.transfer).toEqual({ manual: true, reportedAt: '2026-12-10T03:00:00.000Z', paymentCode: 'ZOABCD1234' })

  const asStaff = await listBoard(getDb(), { orgId: t.org.id, storeId: t.store.id, role: 'STAFF', userId: staff.userId }, { tab: 'awaiting_payment' })
  expect(asStaff.canConfirmTransfers).toBe(false)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm run test:integration -- tests/integration/order-board.test.ts`
Expected: FAIL (`canConfirmTransfers` undefined)

- [ ] **Step 3: Implement**

`shared/types/orders.ts`:

```ts
export interface BoardTransfer {
  /** True when no SePay integration is active, so a person must confirm. */
  manual: boolean
  reportedAt: string | null
  paymentCode: string | null
}
// BoardOrder: add
  transfer: BoardTransfer | null
// BoardResponse: add
  canConfirmTransfers: boolean
```

`server/services/ordering/board.ts`:
- `toBoardOrder(row, items, transfer: BoardTransfer | null)` and set `transfer` in the returned object.
- Add a helper:

```ts
async function latestCodes(db: DbOrTx, scope: { orgId: string, storeId: string }, orderIds: string[]): Promise<Map<string, string>> {
  if (orderIds.length === 0) return new Map()
  const rows = await db.select({ orderId: paymentAttempts.orderId, code: paymentAttempts.paymentCode })
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.orgId, scope.orgId), eq(paymentAttempts.storeId, scope.storeId), inArray(paymentAttempts.orderId, orderIds)))
    .orderBy(desc(paymentAttempts.createdAt))
  const codes = new Map<string, string>()
  for (const row of rows) if (!codes.has(row.orderId)) codes.set(row.orderId, row.code)
  return codes
}

const isPendingQr = (row: OrderRow) => row.paymentMethod === 'BANK_QR' && row.status === 'AWAITING_PAYMENT' && row.paymentStatus === 'PENDING'
```

- in `listBoard`, after computing `page`:

```ts
  const pendingIds = page.filter(row => isPendingQr(row.order)).map(row => row.order.id)
  const [codes, mode, canConfirm] = await Promise.all([
    latestCodes(db, scope, pendingIds),
    pendingIds.length ? storeTransferMode(db, scope) : Promise.resolve(null),
    canConfirmTransfer(db, ctx),
  ])
  const transferOf = (row: OrderRow): BoardTransfer | null => isPendingQr(row)
    ? { manual: mode !== 'AUTO', reportedAt: row.transferReportedAt?.toISOString() ?? null, paymentCode: codes.get(row.id) ?? null }
    : null
```

  map with `toBoardOrder(row.order, items.get(row.order.id) ?? [], transferOf(row.order))` and add `canConfirmTransfers: canConfirm` to the response.
- `getOrderDetail` (uses `findBoardRow` → `toBoardOrder`): pass `transfer` computed the same way for that single row (one `latestCodes` call with `[row.id]`).

Imports: `and, desc, eq, inArray` from drizzle-orm; `paymentAttempts` from `../../db/schema`; `storeTransferMode` from `../payments/attempts`; `canConfirmTransfer` from `../payments/transfer-permission`; `BoardTransfer` type.

- [ ] **Step 4: Run tests**

Run: `npm run test:integration -- tests/integration/order-board.test.ts` → PASS
Run: `npm run typecheck` → fix `BoardOrder` literals in tests/nuxt fixtures by adding `transfer: null`, and `BoardResponse` literals with `canConfirmTransfers: false`.

- [ ] **Step 5: Commit**

```bash
git add shared/types/orders.ts server/services/ordering/board.ts tests/integration/order-board.test.ts tests/nuxt
git commit -m "feat(board): manual transfer details and confirm permission"
```

---

### Task 9: Settings UI — manual toggle and status

**Files:**
- Modify: `app/composables/usePaymentSetup.ts`, `app/components/settings/PaymentAccountCard.vue`, `app/components/settings/PaymentTab.vue`, `app/components/settings/SepayCard.vue`, `app/utils/payment-readiness.ts`
- Test: `tests/nuxt/app/payment-account-card.test.ts`, `tests/nuxt/app/use-payment-setup.test.ts`, `tests/nuxt/app/payment-tab.test.ts`, `tests/unit/app/payment-readiness.test.ts` (create if missing)

**Interfaces:**
- Consumes: `GET payment-accounts` → `{ account, manualTransferEnabled }`; `PATCH /api/stores/:storeId` `{ manualTransferEnabled }`.
- Produces:
  - `usePaymentSetup` returns `manualEnabled: Ref<boolean>` and `setManual(on: boolean): Promise<boolean>`; `confirm()` sets `manualEnabled = true` on success.
  - `transferStatus(account, integration, manualEnabled): 'AUTO' | 'MANUAL' | 'OFF'` in `app/utils/payment-readiness.ts`
  - `PaymentAccountCard` new props `manualEnabled: boolean`, emit `'manual': [on: boolean]`

- [ ] **Step 1: Write the failing tests**

`tests/unit/app/payment-readiness.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { transferStatus } from '../../../app/utils/payment-readiness'

const account = { id: 'a1', qrCheckedAt: '2026-12-10T00:00:00Z', verifiedAt: null } as never
describe('transferStatus', () => {
  it('is OFF without a checked account or with manual off', () => {
    expect(transferStatus(null, null, true)).toBe('OFF')
    expect(transferStatus(account, null, false)).toBe('OFF')
  })
  it('is MANUAL with a checked account and manual on', () => {
    expect(transferStatus(account, null, true)).toBe('MANUAL')
  })
  it('is AUTO once SePay is ACTIVE and the account verified', () => {
    const verified = { ...(account as object), verifiedAt: '2026-12-10T00:00:00Z' } as never
    expect(transferStatus(verified, { environment: 'live', status: 'ACTIVE', accountIds: ['a1'] } as never, false)).toBe('AUTO')
  })
})
```

`tests/nuxt/app/payment-account-card.test.ts` — add:

```ts
it('shows the manual toggle only after the account is QR-checked and emits changes', async () => {
  const checked = { ...accountFixture, qrCheckedAt: '2026-12-10T00:00:00.000Z' }
  const { emitted } = await renderSuspended(PaymentAccountCard, { props: { account: checked, check: null, busy: null, fieldErrors: {}, manualEnabled: true } })
  const toggle = screen.getByRole('switch', { name: 'Nhận chuyển khoản, tôi tự xác nhận' })
  await fireEvent.click(toggle)
  expect(emitted().manual).toEqual([[false]])
})

it('hides the manual toggle before the QR check', async () => {
  await renderSuspended(PaymentAccountCard, { props: { account: null, check: null, busy: null, fieldErrors: {}, manualEnabled: false } })
  expect(screen.queryByRole('switch', { name: 'Nhận chuyển khoản, tôi tự xác nhận' })).toBeNull()
})
```

(Use the file's existing account fixture name in place of `accountFixture`.)

`tests/nuxt/app/use-payment-setup.test.ts` — add:

```ts
it('loads and toggles manual transfer', async () => {
  api.mockResolvedValueOnce({ account: { id: 'a1' }, manualTransferEnabled: false }).mockResolvedValueOnce({ integrations: [] })
  const setup = usePaymentSetup({ storeId: 's1', orgId: 'o1' })
  await setup.load()
  expect(setup.manualEnabled.value).toBe(false)
  api.mockResolvedValueOnce({ manualTransferEnabled: true })
  expect(await setup.setManual(true)).toBe(true)
  expect(api).toHaveBeenLastCalledWith('/api/stores/s1', { method: 'PATCH', body: { manualTransferEnabled: true } })
  expect(setup.manualEnabled.value).toBe(true)
})
```

`tests/nuxt/app/payment-tab.test.ts` — update the `serve` helper so the accounts response includes `manualTransferEnabled: true`, and add:

```ts
it('shows the manual status strip when no SePay is active', async () => {
  serve({ ...integration, hasSecret: false, status: 'DRAFT' })
  await renderSuspended(PaymentTab, { props: { storeId: 's1', orgId: 'o1' } })
  await flushPromises()
  expect(screen.getByText('Đang nhận chuyển khoản · xác nhận tay')).toBeTruthy()
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run --project unit tests/unit/app/payment-readiness.test.ts` → FAIL
Run: `npx vitest run --project nuxt tests/nuxt/app/payment-account-card.test.ts tests/nuxt/app/use-payment-setup.test.ts tests/nuxt/app/payment-tab.test.ts` → FAIL

- [ ] **Step 3: Implement**

`app/utils/payment-readiness.ts`:

```ts
export type TransferStatus = 'AUTO' | 'MANUAL' | 'OFF'

export const TRANSFER_STATUS_TITLES: Record<TransferStatus, string> = {
  AUTO: 'Đang nhận chuyển khoản · tự động',
  MANUAL: 'Đang nhận chuyển khoản · xác nhận tay',
  OFF: 'Chưa bật chuyển khoản',
}

export function transferStatus(account: PaymentAccountDto | null, integration: SepayIntegrationDto | null, manualEnabled: boolean): TransferStatus {
  if (!account?.qrCheckedAt) return 'OFF'
  if (account.verifiedAt && integration?.environment === 'live' && integration.status === 'ACTIVE' && integration.accountIds.includes(account.id)) return 'AUTO'
  return manualEnabled ? 'MANUAL' : 'OFF'
}
```

`app/composables/usePaymentSetup.ts`:
- `const manualEnabled = shallowRef(false)`; type the accounts GET as `{ account: PaymentAccountDto | null, manualTransferEnabled: boolean }` in `load()` and `reloadAccount()`, set `manualEnabled.value = res.manualTransferEnabled`.
- `confirm()` success: also `manualEnabled.value = true`.
- add `'manual'` to `Busy` and:

```ts
  const setManual = (on: boolean) => guarded('manual', async () => {
    const store = await api<{ manualTransferEnabled: boolean }>(`/api/stores/${toValue(ids.storeId)}`, { method: 'PATCH', body: { manualTransferEnabled: on } })
    manualEnabled.value = store.manualTransferEnabled
  })
```

- return `manualEnabled`, `setManual`.

`app/components/settings/PaymentAccountCard.vue`: add prop `manualEnabled: boolean`, emit `manual: [on: boolean]`, and after the confirmed-account block:

```vue
<ZSwitch
  v-if="account?.qrCheckedAt"
  :model-value="manualEnabled"
  label="Nhận chuyển khoản, tôi tự xác nhận"
  description="Khách quét QR có sẵn số tiền. Bạn kiểm tra app ngân hàng rồi bấm Đã nhận tiền trên đơn."
  :disabled="busy !== null"
  @update:model-value="value => emit('manual', value)"
/>
```

`app/components/settings/PaymentTab.vue`: destructure `manualEnabled, setManual`; replace the top `ZAlert` with

```vue
<ZAlert :color="status === 'OFF' ? 'info' : 'success'" :title="status === 'OFF' ? PAYMENT_STEP_TITLES[readiness.step] : TRANSFER_STATUS_TITLES[status]" />
```

where `const status = computed(() => transferStatus(account.value, integration.value, manualEnabled.value))`; pass `:manual-enabled="manualEnabled" @manual="setManual"` to `SettingsPaymentAccountCard`.

`app/components/settings/SepayCard.vue`: change the card title to `Tự động xác nhận (SePay, tuỳ chọn)`. Update the existing assertion in `tests/nuxt/app/sepay-card.test.ts` only if it matches the old title text.

- [ ] **Step 4: Run tests**

Run: `npx vitest run --project unit tests/unit/app/payment-readiness.test.ts` → PASS
Run: `npx vitest run --project nuxt tests/nuxt/app` → PASS

- [ ] **Step 5: Commit**

```bash
git add app/utils/payment-readiness.ts app/composables/usePaymentSetup.ts app/components/settings tests/unit/app/payment-readiness.test.ts tests/nuxt/app
git commit -m "feat(settings): manual transfer toggle and status"
```

---

### Task 10: Team UI — permission toggle

**Files:**
- Modify: `app/components/team/MemberList.vue`, `app/components/team/TeamPanel.vue`
- Test: `tests/nuxt/app/member-list.test.ts` (create; check `tests/nuxt` for an existing team test first and extend it instead if one exists)

**Interfaces:**
- Consumes: `TeamMember.canConfirmTransfers`, `PATCH /api/stores/:storeId/team/:userId` `{ canConfirmTransfers }`.
- Produces: `MemberList` emit `'setTransfer': [member: TeamMember, allowed: boolean]`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/nuxt/app/member-list.test.ts
import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { expect, it } from 'vitest'
import type { TeamMember } from '#shared/types/team'
import MemberList from '~/components/team/MemberList.vue'

const member = (over: Partial<TeamMember>): TeamMember => ({ userId: 'u1', email: 'lan@example.com', displayName: 'Lan', role: 'STAFF', status: 'ACTIVE', source: 'STORE', isSelf: false, canDisable: true, canConfirmTransfers: false, ...over })

it('lets the owner grant transfer confirmation to an active staff member', async () => {
  const lan = member({})
  const { emitted } = await renderSuspended(MemberList, { props: { team: { members: [member({ userId: 'o', email: 'owner@example.com', role: 'OWNER', source: 'ORG', canDisable: false, canConfirmTransfers: true }), lan], invitations: [] }, mutationPending: false } })
  const toggles = screen.getAllByRole('switch', { name: 'Được xác nhận chuyển khoản' })
  expect(toggles).toHaveLength(1)
  await fireEvent.click(toggles[0]!)
  expect(emitted().setTransfer).toEqual([[lan, true]])
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run --project nuxt tests/nuxt/app/member-list.test.ts` → FAIL

- [ ] **Step 3: Implement**

`MemberList.vue`: emit type adds `setTransfer: [member: TeamMember, allowed: boolean]`; inside each `<li>`, after the name block, for staff only:

```vue
<ZSwitch
  v-if="member.role === 'STAFF' && member.status === 'ACTIVE'"
  :model-value="member.canConfirmTransfers"
  label="Được xác nhận chuyển khoản"
  :disabled="mutationPending"
  class="basis-full"
  @update:model-value="value => emit('setTransfer', member, value)"
/>
```

`TeamPanel.vue`: add

```ts
async function setTransfer(member: TeamMember, allowed: boolean) {
  if (!isOwner.value || !activeStore.value || mutationPending.value) return
  mutationPending.value = true
  try {
    await api(`/api/stores/${activeStore.value.id}/team/${member.userId}`, { method: 'PATCH', body: { canConfirmTransfers: allowed } })
    toast.add({ color: 'success', title: allowed ? 'Đã cho phép xác nhận chuyển khoản' : 'Đã tắt quyền xác nhận chuyển khoản' })
    await refresh()
  }
  catch (err) {
    toast.add({ color: 'error', title: extractApiError(err).message })
  }
  finally {
    mutationPending.value = false
  }
}
```

and wire `@set-transfer="setTransfer"` on `<TeamMemberList>`.

- [ ] **Step 4: Run tests**

Run: `npx vitest run --project nuxt tests/nuxt/app/member-list.test.ts` → PASS

- [ ] **Step 5: Commit**

```bash
git add app/components/team tests/nuxt/app/member-list.test.ts
git commit -m "feat(team): toggle staff transfer confirmation"
```

---

### Task 11: Board UI — confirm button, badges, ordering

**Files:**
- Modify: `app/utils/order-board.ts`, `app/components/app/OrderCard.vue`, `app/composables/useOrderBoard.ts`, `app/pages/app/orders.vue`
- Test: `tests/unit/app/order-board.test.ts` (extend or create), `tests/nuxt/app/order-card.test.ts`, `tests/nuxt/app/use-order-board.test.ts`

**Interfaces:**
- Consumes: `BoardOrder.transfer`, `BoardResponse.canConfirmTransfers`, route from Task 5.
- Produces:
  - `export const TRANSFER_OVERDUE_MINUTES = 15`
  - `export function transferOverdueMinutes(createdAt: string, now: number): number | null`
  - `export function sortAwaiting(orders: BoardOrder[], now: number): BoardOrder[]` (reported first, then overdue, keep server order otherwise)
  - `useOrderBoard` returns `canConfirmTransfers: Ref<boolean>` and `confirmTransfer(order: BoardOrder): Promise<void>`
  - `OrderCard` prop `canConfirm?: boolean`, emit `confirmTransfer: []`

- [ ] **Step 1: Write the failing tests**

Unit:

```ts
import { describe, expect, it } from 'vitest'
import { sortAwaiting, transferOverdueMinutes } from '../../../app/utils/order-board'

const at = (min: number) => new Date(Date.parse('2026-12-10T03:00:00Z') - min * 60_000).toISOString()
const now = Date.parse('2026-12-10T03:00:00Z')

describe('manual transfer board helpers', () => {
  it('reports overdue minutes only past 15 minutes', () => {
    expect(transferOverdueMinutes(at(15), now)).toBeNull()
    expect(transferOverdueMinutes(at(23), now)).toBe(23)
  })
  it('puts reported orders first, then overdue, otherwise keeps order', () => {
    const mk = (id: string, created: string, reported: string | null) => ({ id, createdAt: created, transfer: { manual: true, reportedAt: reported, paymentCode: null } }) as never
    const sorted = sortAwaiting([mk('old', at(30), null), mk('fresh', at(2), null), mk('rep', at(5), at(1))], now)
    expect(sorted.map((o: { id: string }) => o.id)).toEqual(['rep', 'old', 'fresh'])
  })
})
```

`tests/nuxt/app/order-card.test.ts` — add (reuse the file's board order fixture as `base`):

```ts
it('shows manual transfer badges and the confirm button only when allowed', async () => {
  const order = { ...base, status: 'AWAITING_PAYMENT', paymentMethod: 'BANK_QR', paymentStatus: 'PENDING', createdAt: new Date(Date.now() - 23 * 60_000).toISOString(), transfer: { manual: true, reportedAt: new Date().toISOString(), paymentCode: 'ZOABCD1234' } } as const
  const { emitted, rerender } = await renderSuspended(OrderCard, { props: { order, now: Date.now(), canConfirm: true } })
  expect(screen.getByText('Chờ xác nhận chuyển khoản')).toBeTruthy()
  expect(screen.getByText('Khách báo đã chuyển')).toBeTruthy()
  expect(screen.getByText(/Quá hạn · 23 phút/)).toBeTruthy()
  expect(screen.getByText('ZOABCD1234')).toBeTruthy()
  await fireEvent.click(screen.getByRole('button', { name: 'Đã nhận tiền' }))
  expect(emitted().confirmTransfer).toHaveLength(1)
  await rerender({ canConfirm: false })
  expect(screen.queryByRole('button', { name: 'Đã nhận tiền' })).toBeNull()
})
```

`tests/nuxt/app/use-order-board.test.ts` — add:

```ts
it('confirms a manual transfer with the expected payment status', async () => {
  // load a board with one pending manual order using the file's existing helpers, then:
  await board.confirmTransfer(order)
  expect(api).toHaveBeenCalledWith(`/api/stores/s1/orders/${order.id}/confirm-transfer`, { method: 'POST', body: { expectedPaymentStatus: 'PENDING' } })
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run --project unit tests/unit/app/order-board.test.ts` → FAIL
Run: `npx vitest run --project nuxt tests/nuxt/app/order-card.test.ts tests/nuxt/app/use-order-board.test.ts` → FAIL

- [ ] **Step 3: Implement**

`app/utils/order-board.ts`:

```ts
export const TRANSFER_OVERDUE_MINUTES = 15

export function transferOverdueMinutes(createdAt: string, now: number): number | null {
  const minutes = Math.floor((now - Date.parse(createdAt)) / 60_000)
  return minutes > TRANSFER_OVERDUE_MINUTES ? minutes : null
}

export function sortAwaiting(orders: BoardOrder[], now: number): BoardOrder[] {
  const rank = (o: BoardOrder) => o.transfer?.reportedAt ? 0 : o.transfer && transferOverdueMinutes(o.createdAt, now) !== null ? 1 : 2
  return orders.map((order, index) => ({ order, index })).sort((a, b) => rank(a.order) - rank(b.order) || a.index - b.index).map(x => x.order)
}
```

`app/composables/useOrderBoard.ts`: `const canConfirmTransfers = ref(false)`; in `applyResponse` set `canConfirmTransfers.value = res.canConfirmTransfers`; add

```ts
  function confirmTransfer(order: BoardOrder) {
    return act(
      order,
      () => {
        orders.value = applyStatus(orders.value, order.id, 'NEW', tab.value).map(item => (item.id === order.id ? { ...item, paymentStatus: 'PAID' as const, transfer: null } : item))
        counts.value = shiftCounts(counts.value, order.status, 'NEW')
      },
      () => api<unknown>(`${base()}/${order.id}/confirm-transfer`, { method: 'POST', body: { expectedPaymentStatus: 'PENDING' } }),
    )
  }
```

and return `canConfirmTransfers`, `confirmTransfer`.

`app/components/app/OrderCard.vue`: props add `canConfirm?: boolean`; emits add `confirmTransfer: []`; `const overdue = computed(() => props.order.transfer?.manual ? transferOverdueMinutes(props.order.createdAt, props.now) : null)`. Inside the header badges span, before the payment badge:

```vue
<ZBadge v-if="order.transfer?.manual" status="info" size="sm">Chờ xác nhận chuyển khoản</ZBadge>
<ZBadge v-if="order.transfer?.reportedAt" status="success" size="sm">Khách báo đã chuyển</ZBadge>
<ZBadge v-if="overdue !== null" status="error" size="sm">Quá hạn · {{ overdue }} phút</ZBadge>
```

Below the total line:

```vue
<span v-if="order.transfer?.manual && order.transfer.paymentCode" class="block text-right text-sm text-muted">
  Nội dung: <span class="font-mono text-default">{{ order.transfer.paymentCode }}</span>
</span>
```

In the actions block extend the `v-if` to `action || canPay || (order.transfer?.manual && canConfirm)` and add:

```vue
<ZButton v-if="order.transfer?.manual && canConfirm" size="lg" block icon="i-lucide-badge-check" :disabled="busy" @click="emit('confirmTransfer')">
  Đã nhận tiền
</ZButton>
```

`app/pages/app/orders.vue`:
- `const { ..., canConfirmTransfers } = board`
- `const visibleOrders = computed(() => tab.value === 'awaiting_payment' ? sortAwaiting(orders.value, now.value) : orders.value)`; iterate `visibleOrders` instead of `orders` in the `<li v-for>`.
- confirm sheet state: `const confirming = shallowRef<BoardOrder | null>(null)`.
- on the card: `:can-confirm="canConfirmTransfers"` and `@confirm-transfer="confirming = order"`.
- add after the list:

```vue
<ZSheet
  :open="confirming !== null"
  title="Xác nhận đã nhận tiền?"
  :description="confirming ? `Đã thấy ${formatVnd(confirming.totalVnd)}${confirming.transfer?.paymentCode ? `, nội dung ${confirming.transfer.paymentCode}` : ''} trong app ngân hàng?` : ''"
  @update:open="value => { if (!value) confirming = null }"
>
  <p class="text-sm text-muted">Đơn sẽ chuyển sang bếp ngay sau khi xác nhận.</p>
  <template #footer>
    <div class="flex gap-2">
      <ZButton variant="secondary" block @click="confirming = null">Chưa thấy</ZButton>
      <ZButton block icon="i-lucide-badge-check" @click="() => { const order = confirming!; confirming = null; void board.confirmTransfer(order) }">Đã nhận tiền</ZButton>
    </div>
  </template>
</ZSheet>
```

(import `formatVnd` from `#shared/money`, `sortAwaiting` from `~/utils/order-board`, `BoardOrder` type.)

- [ ] **Step 4: Run tests**

Run: `npx vitest run --project unit tests/unit/app` → PASS
Run: `npx vitest run --project nuxt tests/nuxt/app` → PASS

- [ ] **Step 5: Commit**

```bash
git add app/utils/order-board.ts app/components/app/OrderCard.vue app/composables/useOrderBoard.ts app/pages/app/orders.vue tests/unit/app tests/nuxt/app
git commit -m "feat(board): confirm manual transfers from the order board"
```

---

### Task 12: Customer UI — manual copy and report button

**Files:**
- Modify: `app/components/order/PaymentPanel.vue`, `app/pages/o/[token].vue`
- Test: `tests/nuxt/app/payment-panel.test.ts`

**Interfaces:**
- Consumes: `PublicOrderView.manualConfirm`, `PublicOrderView.transferReportedAt`, route from Task 7.
- Produces: `PaymentPanel` props `manual?: boolean`, `reportedAt?: string | null`, `reporting?: boolean`; emit `report: []`.

- [ ] **Step 1: Write the failing test** (add to `tests/nuxt/app/payment-panel.test.ts`, reuse its `qr` fixture)

```ts
it('manual mode: explains the store confirms and lets the customer report once', async () => {
  const { emitted, rerender } = await renderSuspended(PaymentPanel, { props: { qr, totalVnd: 70_000, publicCode: 'A12', manual: true, reportedAt: null } })
  expect(screen.getByText('Quán sẽ xác nhận khi nhận được tiền')).toBeTruthy()
  expect(screen.queryByText(/xác nhận tự động/)).toBeNull()
  await fireEvent.click(screen.getByRole('button', { name: 'Tôi đã chuyển khoản' }))
  expect(emitted().report).toHaveLength(1)
  await rerender({ reportedAt: new Date().toISOString() })
  expect(screen.queryByRole('button', { name: 'Tôi đã chuyển khoản' })).toBeNull()
  expect(screen.getByText('Đã báo quán, vui lòng chờ xác nhận')).toBeTruthy()
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run --project nuxt tests/nuxt/app/payment-panel.test.ts` → FAIL

- [ ] **Step 3: Implement**

`PaymentPanel.vue`: extend props/emits as above. Replace the final info `ZAlert` inside the QR branch with:

```vue
<template v-if="manual">
  <ZAlert color="info" title="Quán sẽ xác nhận khi nhận được tiền" description="Nhập đúng nội dung chuyển khoản để quán dễ đối chiếu. Trang này tự cập nhật khi quán xác nhận." />
  <ZAlert v-if="reportedAt" color="success" title="Đã báo quán, vui lòng chờ xác nhận" />
  <ZButton v-else block size="lg" icon="i-lucide-send" :loading="reporting" :disabled="reporting" @click="emit('report')">
    Tôi đã chuyển khoản
  </ZButton>
</template>
<ZAlert
  v-else
  color="info"
  title="Nhập đúng nội dung chuyển khoản"
  description="Đơn được xác nhận tự động nhờ mã trong nội dung. Sau khi chuyển khoản, trang này tự cập nhật."
/>
```

`app/pages/o/[token].vue`: add

```ts
const reporting = shallowRef(false)
async function report() {
  if (reporting.value) return
  reporting.value = true
  try {
    await $fetch(`/api/public/orders/${encodeURIComponent(token)}/transfer-reported`, { method: 'POST' })
  }
  catch (err) {
    toast.add({ color: 'error', title: extractApiError(err).message })
  }
  finally {
    try { await refresh() }
    finally { reporting.value = false }
  }
}
```

and pass `:manual="order.manualConfirm" :reported-at="order.transferReportedAt" :reporting="reporting" @report="report"` to `<OrderPaymentPanel>`.

- [ ] **Step 4: Run tests**

Run: `npx vitest run --project nuxt tests/nuxt/app/payment-panel.test.ts tests/nuxt/app/payment-tracking.test.ts` → PASS

- [ ] **Step 5: Commit**

```bash
git add app/components/order/PaymentPanel.vue "app/pages/o/[token].vue" tests/nuxt/app/payment-panel.test.ts
git commit -m "feat(order): manual transfer copy and report button for customers"
```

---

### Task 13: End-to-end flow and full verification

**Files:**
- Create: `tests/e2e/manual-transfer.spec.ts`

**Interfaces:**
- Consumes: everything above; e2e helpers `signUpAndOnboard`, `openStore`, `seedMenu`, `seedCartJson` (see `tests/e2e/payment-setup.spec.ts` for exact usage).

- [ ] **Step 1: Write the E2E test**

```ts
// tests/e2e/manual-transfer.spec.ts
import { expect, test } from '@playwright/test'
import { eq } from 'drizzle-orm'
import { closeDb, getDb } from '../../server/db/client'
import { stores } from '../../server/db/schema'
import { openStore, seedCartJson, seedMenu } from '../support/checkout-fixtures'
import { signUpAndOnboard } from './support/owner'

test.afterAll(async () => { await closeDb() })

test('owner confirms a manual transfer after the customer reports it', async ({ page, browser }, testInfo) => {
  const { slug } = await signUpAndOnboard(page, testInfo, 'Trà Sữa Thủ Công')

  await page.goto('/app/settings')
  await page.getByRole('tab', { name: 'Thanh toán' }).click()
  await page.getByRole('combobox', { name: 'Ngân hàng' }).click()
  await page.getByRole('option', { name: /ACB/ }).click()
  await page.getByLabel('Số tài khoản', { exact: true }).fill('1122334455')
  await page.getByLabel('Tên chủ tài khoản').fill('NGUYEN VAN B')
  await page.getByRole('button', { name: 'Kiểm tra' }).click()
  await page.getByRole('button', { name: 'Đúng tên, xác nhận' }).click()
  await expect(page.getByText('Đang nhận chuyển khoản · xác nhận tay')).toBeVisible()

  const [store] = await getDb().select().from(stores).where(eq(stores.slug, slug))
  await openStore(store!.id)
  const menu = await seedMenu({ id: store!.id, orgId: store!.orgId })

  const customer = await browser.newPage()
  await customer.goto(`/s/${slug}`)
  await customer.evaluate(([key, value]) => localStorage.setItem(key!, value!), [`zeno:cart:${slug}`, seedCartJson(menu)])
  await customer.reload()
  await customer.getByTestId('cart-bar').click()
  await customer.getByLabel('Tên của bạn').fill('Khách thủ công')
  await customer.getByLabel('Số điện thoại').fill('0912345678')
  await customer.getByRole('radio', { name: /Chuyển khoản/ }).click()
  await customer.getByRole('button', { name: /^Đặt món/ }).click()
  await expect(customer.getByText('Quán sẽ xác nhận khi nhận được tiền')).toBeVisible()
  await customer.getByRole('button', { name: 'Tôi đã chuyển khoản' }).click()
  await expect(customer.getByText('Đã báo quán, vui lòng chờ xác nhận')).toBeVisible()

  await page.goto('/app/orders')
  await page.getByRole('tab', { name: /Chờ thanh toán/ }).click()
  await expect(page.getByText('Khách báo đã chuyển')).toBeVisible()
  await page.getByRole('button', { name: 'Đã nhận tiền' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Đã nhận tiền' }).click()
  await page.getByRole('tab', { name: /Mới/ }).click()
  await expect(page.getByText('Khách thủ công')).toBeVisible()

  await expect(customer.getByText('Đã thanh toán')).toBeVisible({ timeout: 15_000 })
})
```

Check the exact tab names in `TAB_LABELS` (`shared/order-flow.ts`) and adjust the `/Chờ thanh toán/` and `/Mới/` matchers.

- [ ] **Step 2: Run the E2E test**

Run: `npx playwright test tests/e2e/manual-transfer.spec.ts --project mobile-chrome`
Expected: PASS. If the environment lacks Neon Auth/DB credentials, record "E2E not run: <reason>" instead of claiming success.

- [ ] **Step 3: Full verification**

Run each and expect all green:

```bash
npx eslint .
npm run typecheck
npm test
npm run test:integration
npm run test:api
```

- [ ] **Step 4: Commit**

```bash
git add tests/e2e/manual-transfer.spec.ts
git commit -m "test(e2e): manual bank transfer flow"
```
