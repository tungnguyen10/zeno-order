# ZENO — Giai đoạn 1 vận hành tại quán: Màn hình bếp, Hết món, Thu tiền & hoàn tất, Báo khách khi món xong — Implementation Plan

> **For agentic workers:** Thực thi theo từng task, đánh dấu checkbox (`- [ ]`) khi xong. Không commit khi chưa được yêu cầu.

**Goal:** Giảm tải trí nhớ cho nhân viên và bỏ bước chạy vào báo bếp trong giờ cao điểm. Bếp có danh sách đơn tập trung, sắp theo thời gian chờ và có tổng số món cần làm. Nhân viên đánh dấu hết món ngay tại bếp. Khi trả món cho đơn COD, nhân viên thu tiền và hoàn tất bằng một chạm để không sót đơn chưa thu khi đối soát. Khách được báo ngay trên điện thoại khi món xong. Khách tự hủy hoặc sửa được đơn khi bếp chưa làm. Đặt dồn dập và đơn ảo bị giới hạn theo bàn/SĐT thay vì theo IP.

**Architecture:** Không có migration và không đụng code payments (SePay/QR).
- Màn bếp dùng lại API bảng đơn (`tab=new` + `tab=doing`) qua hai instance `useOrderBoard`, nên giữ nguyên optimistic update, chống phản hồi cũ và xử lý `STATUS_CONFLICT`.
- "Hết món" là một route riêng chỉ đổi `is_available`, guard `requireStoreStaff`. PATCH sản phẩm đầy đủ vẫn chỉ OWNER.
- "Thu tiền & hoàn tất" là cờ `collectCash` trên endpoint đổi trạng thái hiện có. Chuyển trạng thái và ghi nhận tiền mặt chạy trong **một transaction**, cả hai đều là `UPDATE` có điều kiện, nên hai người bấm cùng lúc sẽ nhận `STATUS_CONFLICT`.
- Báo khách khi món xong được làm hoàn toàn ở client trên trang `/o/[token]`, nhờ polling 4 giây đang có.

**Tech Stack:** Nuxt 4.6.4, Nuxt UI 4.12.0 (qua `Z*`), drizzle-orm 0.45.4, zod 4.6.7, vitest 5.1, @nuxt/test-utils 4.3.4, Playwright 1.63.

**Bối cảnh:** Đề xuất giải quyết 6 vấn đề vận hành tại quán (nhân viên phải nhớ nhiều order; khách mất thời gian xem menu, hỏi giá; phải chạy vào báo bếp; bếp không có danh sách tập trung; khó trả đúng khách; giờ cao điểm dễ sai sót). Giai đoạn 1 là phần rủi ro thấp nhất. Các giai đoạn sau: (2) số thứ tự trong ngày và màn hình gọi số; (3) nhân viên order hộ; (4) chốt ca.

**Tham chiếu:** UI [2026-10-31-ui-foundation-design.md](../specs/2026-10-31-ui-foundation-design.md) · Owner ops [2026-10-31-zeno-v1-05-owner-ops.md](./2026-10-31-zeno-v1-05-owner-ops.md) · Tier 1 [2026-11-19-tier1-roadmap-implementation.md](../specs/2026-11-19-tier1-roadmap-implementation.md) · Hardening [2026-11-06-pr7-hardening-implementation.md](../specs/2026-11-06-pr7-hardening-implementation.md)

## Global Constraints

- **Mobile-first 360px:**
  - Không có scroll ngang.
  - Mọi control ≥ 44px; nút hành động chính `size="lg"` (50px).
  - Body và input 16px.
  - Dùng `min-h-dvh` và safe-area.
- **UI:**
  - `pages/` và `layouts/` chỉ dùng `Z*` (ESLint enforce). Nuxt UI dùng trực tiếp chỉ trong `app/components/**`.
  - Bottom sheet dùng `ZSheet`.
  - Màu chỉ lấy từ token semantic, đạt AA ở cả light và dark.
  - Tắt animation không thiết yếu khi bật `prefers-reduced-motion`.
  - Mỗi trang một h1 (`AppPageHeader`). UI tiếng Việt.
- **Bottom nav tối đa 5 mục** (UI spec §5.1). Owner đang có đủ 5 nên "Bếp" **không** vào bottom nav.
- **Code:**
  - Không dùng Pinia; state viết bằng composable và `useState`.
  - Schema Zod trong `shared/schemas`.
  - Transaction chỉ nằm trong `server/services/**`; route handler mỏng (parse → guard → service).
  - Mọi query lọc theo `org_id` + `store_id`.
- **Hardening:** route mới được `tests/support/route-inventory.ts` phát hiện tự động; tenant-matrix kiểm tra anonymous, owner store khác và staff bị vô hiệu.
- **PWA:**
  - Không cache `/api/**` và `/o/**`.
  - Polling chỉ chạy khi tab hiển thị.
  - Tính năng web mới (Wake Lock, vibrate) phải feature-detect và hỏng một cách êm (graceful degrade).
- **DB test:** `.env` hiện trỏ vào **DB dev** với `ZENO_TEST_DB=1`. Test integration/api/e2e gọi `resetDb()` (TRUNCATE toàn bộ bảng), nên **chỉ chạy với `.env.test` trỏ vào Neon branch riêng**.

## A. Server

- [x] **A1. Hết món (staff)**
  - `shared/schemas/catalog.ts`: thêm `productAvailabilityInputSchema = z.object({ isAvailable: z.boolean() })`.
  - `server/services/catalog/products.ts`: thêm `setProductAvailability(db, ctx, productId, isAvailable)`, gọi `updateProduct` với đúng `{ isAvailable }`.
  - `server/api/stores/[storeId]/products/[productId]/availability.patch.ts`: guard `requireStoreStaff`, `requireUuidParam`, `parseBody`.
- [x] **A2. Tách ghi nhận tiền mặt**
  - `server/services/ordering/record-cash-payment.ts`: tách `collectCashInTx(tx, scope, order, actorUserId, note)`, gồm `markOrderPaid('UNPAID')`, `insertCashPayment` (unique → `STATUS_CONFLICT`) và event `PAYMENT_RECORDED`.
  - `recordCashPayment` giữ nguyên hành vi và gọi lại helper này.
- [x] **A3. Schema `collectCash`**
  - `shared/schemas/orders.ts`: `statusChangeSchema` thêm `collectCash?: boolean`; refine rằng `collectCash` chỉ hợp lệ khi `nextStatus === 'COMPLETED'` (path `collectCash`).
- [x] **A4. Hoàn tất kèm thu tiền**
  - `server/services/ordering/change-status.ts`: khi `input.collectCash`, kiểm tra trước khi ghi:
    - Đơn không phải `PAY_ON_RECEIPT` → lỗi `VALIDATION_FAILED` với `reason: 'NOT_COD'` (dùng `notCodError`).
    - Đơn không còn `UNPAID` → `STATUS_CONFLICT`.
  - Sau đó `transitionOrder`, rồi `collectCashInTx` trong cùng transaction. Bất kỳ bước nào lỗi thì rollback toàn bộ.
  - Trả về `{ id, status: 'COMPLETED', paymentStatus: 'PAID' }`.
  - Route `status.patch.ts` không cần đổi vì body đã đi qua schema.

## B. Màn hình bếp `/app/kitchen`

- [x] **B1. Util thuần `app/utils/kitchen.ts`**
  - `WAIT_WARN_MIN = 5`, `WAIT_LATE_MIN = 10`.
  - `waitLevel(createdAt, now)` trả `'ok' | 'warn' | 'late'`.
  - `mergeKitchenQueue(newOrders, doingOrders)`: bỏ trùng theo `id`, sắp `createdAt` tăng dần rồi đến `id`.
  - `aggregateItems(orders)`: key là tên món + danh sách option, cộng dồn `qty`, sắp theo số lượng giảm dần rồi theo tên.
  - `kitchenActions(order)`: Mới cho "Bắt đầu làm" (PREPARING) và "Xong luôn" (READY); Đang làm cho "Đã xong" (READY). Dùng `advanceTargets` và `transitionLabel` của `shared/order-flow.ts`.
- [x] **B2. `app/composables/useKitchenQueue.ts`**
  - Hai instance `useOrderBoard` (`fresh` ở tab `new`, `doing` ở tab `doing`).
  - Expose `orders` (đã merge), `busyIds` (hợp của hai bên), `loading`, `loadError`, `stale`, `newOrderIds`, `lastUpdated`, `reload`, `refresh`, `advance`.
  - `advance` gọi board chứa đơn, sau đó `refresh(true)` board còn lại để đơn sang cột mới ngay.
- [x] **B3. `app/components/app/KitchenTicket.vue`**
  - Tách logic hiển thị nơi nhận mà develop vừa thêm vào `OrderCard.vue` (bàn / mang đi / giao kèm `deliveryWardName ?? deliveryZoneName`) thành `orderPlaceLabel(order)` trong `app/utils/order-view.ts`, dùng chung cho `OrderCard` và `KitchenTicket`.
  - Hiện mã đơn, nơi nhận (`orderPlaceLabel`), số phút đã chờ kèm `ZBadge` theo `waitLevel`, viền trái màu theo mức chờ.
  - Hiện **toàn bộ** món, option, ghi chú món; ghi chú đơn được làm nổi bật.
  - Nút `size="lg"` `block` theo `kitchenActions`.
  - Emit `advance`.
- [x] **B4. `app/components/app/KitchenSummary.vue`**
  - Danh sách "Cần làm" từ `aggregateItems`. Ở mobile hiện 3 dòng đầu và nút "Xem tất cả (n)"; từ `md` hiện đủ.
- [x] **B5. "Hết món"**
  - `app/composables/useProductAvailability.ts`: GET `/api/stores/:id/products` (staff được phép), chỉ lấy món `active`. `toggle(product)` cập nhật optimistic qua PATCH `/availability`; lỗi thì hoàn tác và toast.
  - `app/components/app/AvailabilitySheet.vue`: `ZSheet`, `ZInput` tìm kiếm (16px, `inputmode="search"`), mỗi món một hàng `ZSwitch` "Còn món", món hết có badge "Hết".
- [x] **B6. `app/composables/useScreenWakeLock.ts`**
  - Xin `navigator.wakeLock.request('screen')` khi mount và mỗi khi tab hiển thị lại; nhả khi unmount.
  - Không hỗ trợ hoặc bị từ chối thì im lặng bỏ qua.
- [x] **B7. `app/pages/app/kitchen.vue`**
  - Layout `owner`, middleware `auth` và `has-store`.
  - `AppPageHeader` "Bếp"; actions gồm nút "Hết món" (mở sheet) và nút bật/tắt âm báo (`useOrderAlerts`).
  - `AppStoreStatusAlert`; `ZAlert` khi `stale`; skeleton khi loading; lỗi kèm nút "Thử lại"; empty state "Bếp đang trống".
  - Lưới `grid-cols-1 md:grid-cols-2 lg:grid-cols-3`.
  - `useVisiblePolling` 5 giây cho dữ liệu và 30 giây cho đồng hồ; `useScreenWakeLock`.
  - `useHead` title có số đơn đang chờ.
  - **Không tự in**: auto-print vẫn chỉ ở trang Đơn hàng để tránh in hai lần.
- [x] **B8. Điều hướng**
  - `app/layouts/owner.vue`: thêm `{ label: 'Bếp', to: '/app/kitchen', icon: 'i-lucide-chef-hat' }` vào nav; `bottomNavItems` loại `/app/kitchen` (giữ tối đa 5 mục).
  - `app/pages/app/orders.vue`: thêm nút `ZButton variant="secondary"` "Màn hình bếp" trên header (đường vào từ mobile).

## C. PWA

- [x] **C1.** `public/site.webmanifest`: thêm `shortcuts` gồm "Màn hình bếp" (`/app/kitchen`) và "Đơn hàng" (`/app/orders`), dùng `icon-192.png`.
- [x] **C2.** `public/sw.js`:
  - `notificationclick` focus tab đang mở ở `/app/kitchen` hoặc `/app/orders` trước khi mở cửa sổ mới. Nếu payload có `url` (plan chuyển khoản thủ công sẽ gửi push "chờ xác nhận chuyển khoản"), điều hướng tab đó tới đúng `url` bằng `client.navigate(url)` thay vì chỉ focus.
  - Đổi `CACHE` thành `zeno-v2` để client nhận bản service worker mới.
  - **Đã làm:** `handleNotificationClick` trong `public/sw.js`. Cùng trang thì chỉ focus; tab đang ở trang bếp/đơn khác trang đích (cũng là trang bếp/đơn) thì chỉ focus, **không** điều hướng, để push "đơn mới" (url mặc định `/app/orders`) không kéo màn bếp sang danh sách đơn; khác query hoặc ngoài hai trang này (ví dụ `?tab=awaiting_payment`) thì `client.navigate(url)` rồi focus; không có tab nào thì `openWindow`. `url` ngoài origin bị thay bằng `/app/orders`. Test chạy chính `sw.js` trong `vm`: `tests/unit/pwa/service-worker.test.ts` (16 case, đã thử đột biến). Chưa thử trên thiết bị thật (Android Chrome/iPad PWA).

## D. Nút gộp "Thu tiền & hoàn tất"

- [x] **D1.** `shared/order-flow.ts`: thêm `canCompleteWithCash(order)`, đúng khi `primaryAction(order)?.nextStatus === 'COMPLETED' && canMarkCashPaid(order)`.
- [x] **D2.** `app/composables/useOrderBoard.ts`:
  - `advance(order, nextStatus, opts?: { collectCash?: boolean })`; body gửi kèm `collectCash: true` khi cần.
  - Optimistic cập nhật cả `paymentStatus: 'PAID'`.
- [x] **D3.** `app/components/app/OrderCard.vue`:
  - Khi `canCompleteWithCash`: nút chính `Thu {tổng} · {nhãn hoàn tất}` (icon banknote) emit `advance(status, true)`; nút phụ `{nhãn} (chưa thu)` emit `advance(status)`.
  - Ẩn nút "Đã thu tiền mặt" riêng trong trường hợp này.
  - Các trường hợp khác giữ nguyên.
  - `app/pages/app/orders.vue` nối emit vào board.

## E. Báo khách khi món xong (`/o/[token]`)

- [x] **E1.** `app/utils/chime.ts`:
  - `createChime()` trả `{ unlock, play, close }`, chuyển nguyên phần WebAudio từ `useOrderAlerts`.
  - `useOrderAlerts` dùng lại helper này, hành vi không đổi.
- [x] **E2.** `app/utils/ready-alert.ts`:
  - `becameReady(prev, next)`: đúng khi `prev !== null && prev !== 'READY' && next === 'READY'`.
  - `readyMessage(fulfillmentType)`: mang đi là "Mời bạn ra quầy nhận món"; tại bàn là "Nhân viên đang mang món ra bàn"; giao hàng là "Món đã xong, đang chờ giao".
- [x] **E3.** `app/pages/o/[token].vue`:
  - Khi `status === 'READY'`: `ZAlert color="success"` lớn ở đầu trang, gồm "Món của bạn đã xong!", `readyMessage` và "Đơn #mã".
  - Khi `becameReady`: `navigator.vibrate?.([200, 100, 200])` và `chime.play()` (đã `unlock` ở lần `pointerdown` / `keydown` đầu tiên).
  - `useHead` title đổi thành "🔔 Món đã xong" khi READY.
  - **Đã làm:** `createChime()` thêm `unlock()` (kế hoạch E1 có, code trước đó thiếu); trang `/o/[token]` mở khóa âm ở lần chạm/phím đầu tiên rồi gỡ cả hai listener. Lần tải đầu đã READY thì chỉ hiện banner, không rung/chuông.
  - **Giới hạn:** polling dừng khi khách khóa màn hình hoặc chuyển tab, nên chỉ báo khi họ quay lại; iOS không hỗ trợ rung. Push cho khách để giai đoạn sau.

## G. Khách tự hủy / "Sửa đơn" khi bếp chưa làm

**Nguyên tắc:** món nào bếp chưa bắt đầu làm thì khách được tự hủy hoặc sửa; món đã làm thì phải qua nhân viên. Mốc chốt là lúc bếp bấm "Bắt đầu làm" (`NEW → PREPARING`).

**"Sửa đơn" = tự hủy đơn cũ + nạp lại giỏ rồi đặt đơn mới**, không sửa trực tiếp trên đơn cũ. Cách này giữ đúng giá hiện tại, tạo QR đúng số tiền, in phiếu bếp mới và lịch sử đối soát vẫn rõ ràng.

- [x] **G1. Service `server/services/ordering/guest-cancel.ts`:** hàm `cancelOrderByGuest(db, token, { expectedStatus, ip })`.
  - **Tìm đơn:** theo `guestTokenHash`. Token sai định dạng hoặc không có đơn → `NOT_FOUND` (cùng kiểu với `public-view.ts`).
  - **Rate limit:** `guest-cancel:<orderId>` tối đa 5 lần / 10 phút.
  - **Khóa:** trong transaction, khóa theo đúng thứ tự payments đang dùng: `lockOrgPayments(tx, orgId)` (exclusive), rồi `lockOrderGraph`. Mục đích là không đua với `matchTransaction` hay webhook.
  - **Điều kiện được hủy:**
    - `status` thuộc (`NEW`, `AWAITING_PAYMENT`) **và** `paymentStatus` thuộc (`UNPAID`, `PENDING`).
    - Đơn BANK_QR: **từ chối** nếu đã có `bank_transactions` ở `RECEIVED` / `REVIEW_REQUIRED` khớp mã thanh toán của đơn, báo "Quán đã nhận giao dịch, vui lòng báo nhân viên". Dùng cùng điều kiện với `cancelOrderIfStillUnpaid`.
    - Đơn đã sang `PREPARING` trở đi → `STATUS_CONFLICT`, báo "Quán vừa bắt đầu làm món, vui lòng báo nhân viên".
    - **Phụ thuộc plan chuyển khoản thủ công** (`2026-12-10-manual-bank-transfer.md`): ở chế độ MANUAL không có `bank_transactions` để kiểm tra. Khi cột `orders.transfer_reported_at` (migration 0011) đã có, **từ chối** tự hủy nếu `transfer_reported_at IS NOT NULL` (khách đã báo "Tôi đã chuyển khoản"), báo "Bạn đã báo chuyển khoản, vui lòng báo nhân viên để hủy". Nếu G làm trước plan chuyển khoản thì để TODO và thêm test khi 0011 được merge.
    - Nếu chủ quán xác nhận chuyển khoản và khách bấm hủy cùng lúc: cả hai cùng dùng `lockOrgPayments` + `lockOrderGraph` nên tuần tự hóa được. Xác nhận thắng thì đơn thành `NEW/PAID` và yêu cầu hủy bị từ chối vì `paymentStatus` không còn thuộc `UNPAID`/`PENDING`.
  - **Ghi:**
    - `UPDATE … WHERE status = expected AND paymentStatus IN (UNPAID, PENDING)` thành `CANCELLED`. `paymentStatus` đặt `UNPAID`, giống job tự hủy.
    - Tiền về muộn vẫn được xử lý đúng: logic hiện có chuyển đơn sang `REFUND_DUE`.
    - Event `CANCELLED`: `actorUserId = null`, `metadata: { by: 'GUEST', reason: 'Khách tự hủy' }`.
  - **Trả về:** `{ reorder: RecentOrderItem[] }` dựng từ `order_items`: `productId`, `optionValueIds = optionsSnapshotJson.map(o => o.valueId)`, `quantity`, `note`, `name`. Bỏ qua dòng có `productId` null.
  - **Không cần migration** (`order_events.actor_user_id` vốn nullable).
- [x] **G2. Route và schema:**
  - `server/api/public/orders/[token]/cancel.post.ts`: `Cache-Control: no-store`, `parseBody` bằng `guestCancelSchema` (khai báo trong `shared/schemas/orders.ts`), chỉ gồm `expectedStatus` thuộc (`NEW`, `AWAITING_PAYMENT`).
  - `PublicOrderView` thêm `canGuestCancel: boolean`, do server tính.
- [x] **G3. Giữ mã bàn để quay về menu**
  - Vấn đề: server chỉ lưu `tokenHash` của bàn. Nút "Đặt thêm món" hiện có trên `/o/[token]` đưa khách ăn tại bàn về `/s/:slug` không kèm `?t=` nên **mất bàn**. Đây là lỗi đang tồn tại.
  - `app/utils/recent-orders.ts`: thêm `tableToken?: string` (tùy chọn, tương thích dữ liệu cũ). `CheckoutSheet.vue` lưu lại khi đặt đơn tại bàn.
  - Tiện ích `menuUrlFor(order, recent)` trong `app/utils/reorder.ts` dựng `/s/:slug?t=…` khi có mã bàn. Áp dụng cho cả "Đặt thêm món" và "Sửa đơn".
- [x] **G4. Truyền giỏ cần nạp lại sang trang menu**
  - Tiện ích `app/utils/pending-reorder.ts`: `savePendingReorder(slug, items)` / `takePendingReorder(slug)` dùng `sessionStorage`; đọc một lần rồi xóa, quá 10 phút thì bỏ.
  - Tách logic nạp giỏ trong `RecentOrders.vue` thành composable `useReorder(slug)`, dùng chung cho "Đặt lại" và "Sửa đơn".
  - Ở `app/pages/s/[slug].vue`, khi menu tải xong mà có pending reorder: chạy `planReorder` theo menu hiện tại, thêm vào giỏ, mở checkout, toast "Đã nạp lại N món, sửa xong rồi đặt lại" (kèm số món không còn bán nếu có).
- [x] **G5. UI `/o/[token]` (mobile-first)**
  - Khi `canGuestCancel`: nút `ZButton variant="secondary" size="lg" block` "Sửa đơn" và nút `variant="ghost"` "Hủy đơn".
  - Cả hai mở `ZSheet` xác nhận: "Hủy đơn #mã? Bếp chưa làm món này." Gồm "Xác nhận" (`variant="destructive"`) và "Giữ đơn".
  - Lỗi `STATUS_CONFLICT`: toast và tải lại đơn; nút tự ẩn khi đơn đã sang Đang làm.
- [x] **G6. Bếp và bảng đơn biết ngay khi khách hủy**
  - `board.ts`: `BoardResponse` thêm `guestCancels: { id, publicCode, at }[]`, lấy các `order_events` `CANCELLED` với `metadata->>'by' = 'GUEST'` trong 10 phút gần nhất, lọc theo store, tối đa 20.
  - `useOrderAlerts` (hoặc composable nhỏ đi kèm) phát hiện mục mới bằng seen-set như `detectNewOrderIds`. Toast cảnh báo "Đơn #X khách đã hủy, bỏ phiếu đã in" kèm âm báo **khác** âm đơn mới.

## H. Chống đặt dồn dập / đơn ảo

- [x] **H1. Giới hạn theo ngữ cảnh thay vì chỉ theo IP**
  - Vấn đề: mọi khách dùng Wi-Fi của quán chung một IP public. Giới hạn hiện tại 10 đơn / 10 phút / (quán + IP) **chặn khách thật giờ cao điểm**, trong khi kẻ phá dùng 4G đổi IP rất dễ.
  - `server/utils/rate-limit-policies.ts`: nới `checkout` lên `{ limit: 40, windowSec: 600 }`, chỉ còn là lớp chống bot.
  - `server/services/ordering/create-order.ts` (trong `prepareOrder`, sau `resolvePlace`):
    - Khóa `pg_advisory_xact_lock` theo `table:<tableId>` hoặc `phone:<storeId>:<sđt>` để phép đếm chính xác khi có nhiều request đồng thời.
    - Đếm số đơn đang mở (`NEW`, `PREPARING`, `READY`, `DELIVERING`); **không tính `AWAITING_PAYMENT`** vì đơn chưa trả tiền không vào bếp.
    - Ăn tại bàn: tối đa `MAX_OPEN_ORDERS_PER_TABLE = 3`. Mang đi/giao: tối đa `MAX_OPEN_ORDERS_PER_PHONE = 2`.
    - **Thêm trần riêng cho đơn chuyển khoản đang chờ**, `MAX_PENDING_TRANSFERS = 2` mỗi bàn/SĐT, chỉ đếm `AWAITING_PAYMENT` + `PENDING`. Lý do: theo plan chuyển khoản thủ công, đơn ở chế độ MANUAL **không bao giờ tự hủy** và **mỗi đơn đều gửi push** cho chủ quán. Không có trần này, kẻ phá có thể tạo hàng loạt đơn chuyển khoản ảo, làm đầy tab "Chờ thanh toán" và spam thông báo cho chủ quán.
    - Vượt ngưỡng → `AppError('RATE_LIMITED', 'Bàn này đang có 3 đơn chưa xong, vui lòng chờ hoặc báo nhân viên')`. Đây là lỗi nghiệp vụ nên được commit như các lỗi preflight khác.
  - Hằng số đặt trong `server/services/ordering/constants.ts`.
  - Không cần migration (`orders_board_idx` đã phủ `store_id, status`).
- [x] **H2. Cờ cảnh báo trên thẻ đơn**
  - `shared/types/orders.ts`: `BoardOrder.flags?: OrderFlag[]`, với `OrderFlag = { kind: 'TABLE_MULTI' | 'PHONE_CANCELS' | 'LARGE_ORDER', count?: number }`. Để tùy chọn nên fixture test cũ không phải sửa.
  - `board.ts`: một truy vấn gộp theo `table_id` / `customer_phone` trên các đơn đang mở; một truy vấn đếm số lần khách tự hủy trong ngày theo SĐT/bàn (từ G1).
  - `LARGE_ORDER` khi `totalVnd >= 1_000_000` hoặc tổng số phần ≥ 30 (hằng số `LARGE_ORDER_VND`, `LARGE_ORDER_QTY`; đã chốt 2026-12-11).
  - **Đã làm:** logic thuần ở `shared/order-flags.ts` (`buildOrderFlags`, `flagLabel`, hằng số ngưỡng); `board.ts` gọi hai truy vấn gộp cho cả trang (`countOpenOrdersByTable`, `countGuestCancelsByPhone` trong `server/repositories/orders.ts`), mốc "hôm nay" tính theo giờ Việt Nam. Chỉ đơn NEW/PREPARING/READY/DELIVERING mới có cờ; `flags` luôn là mảng (rỗng nếu không có). Component dùng chung `AppOrderFlags` (dùng `span role="list"` vì thẻ đơn nằm trong `<button>`). Cờ theo SĐT chỉ đếm lần **khách tự hủy** (`metadata.by = 'GUEST'`), không tính hủy do nhân viên.
  - `OrderCard.vue` và `KitchenTicket.vue` hiện `ZBadge status="warning"`, ví dụ "Bàn có 3 đơn", "SĐT đã hủy 2 lần", "Đơn lớn". Badge là `<span>`, không phải control nên không vướng yêu cầu 44px.
- [x] **H3. Nút tạm ngưng nhận đơn trên màn bếp**
  - Hiện chỉ OWNER tạm ngưng được (`PATCH /api/stores/:id` dùng `requireStoreOwner`).
  - Thêm `POST /api/stores/[storeId]/pause.post.ts` dùng `requireStoreStaff`, body `storePauseInputSchema = { minutes: 0 | 30 | 60 }` (0 là mở lại). Service `setStorePause` ghi `pausedUntil` bằng hàm của `server/services/store/settings.ts`.
  - **Đã làm:** `storePauseInputSchema` (`shared/schemas/identity.ts`), `setStorePause` (`server/services/store/settings.ts`, chỉ ghi `pausedUntil`), route `pause.post.ts` (`requireStoreStaff`), `useStorePause` (đọc `GET /api/stores/:id`, polling 30s), `AppPauseSheet`, `AppStoreStatusAlert` nhận `pausedUntil`/`now` và có nút "Mở lại"; thêm `formatVnClock` vào `shared/vn-date.ts`. Không đổi `StoreSummary` của `/api/me`.
  - Trên màn bếp: nút "Tạm ngưng" mở `ZSheet` với 3 lựa chọn: 30 phút / 1 giờ / Mở lại. `AppStoreStatusAlert` phản ánh trạng thái.
  - **Đã chốt (2026-12-11):** cả STAFF được tạm ngưng (guard `requireStoreStaff`), chỉ với 3 lựa chọn 30 phút / 1 giờ / mở lại. Giờ hoạt động và các cài đặt khác vẫn chỉ OWNER.

## F. Test

- [x] **Unit (`tests/unit`):**
  - `app/kitchen.test.ts`: biên 5 và 10 phút, merge và bỏ trùng, gộp món theo option, danh sách nút theo trạng thái.
  - `app/ready-alert.test.ts`.
  - `shared/order-flow.test.ts`: thêm `canCompleteWithCash`.
  - `shared/orders-schema.test.ts`: thêm `collectCash` (hợp lệ chỉ khi COMPLETED).
  - `shared/catalog-schemas.test.ts`: thêm schema "hết món".
- [x] **Nuxt (`tests/nuxt/app`):**
  - `kitchen-ticket.test.ts`: hiện đủ món và ghi chú, nút theo trạng thái, badge chờ.
  - `availability-sheet.test.ts`: tìm kiếm, toggle, hoàn tác khi lỗi.
  - `order-card.test.ts`: nút gộp chỉ hiện cho đơn COD chưa thu ở bước cuối, emit đúng tham số.
  - `use-order-alerts.test.ts`: vẫn xanh sau khi tách `chime`.
- [~] **Integration (`tests/integration`, cần `.env.test`):**
  - `order-status.test.ts`: `collectCash` thành công (COMPLETED + PAID + 1 `order_payments` + 2 event); `NOT_COD`; đơn đã PAID → `STATUS_CONFLICT`; lỗi giữa chừng thì không thay đổi gì.
  - `catalog-products.test.ts` (hoặc file tương ứng): staff bật/tắt hết món; store khác → 404.
- [~] **API / hardening (cần `.env.test`):** tenant-matrix tự phủ route `availability`; thêm case STAFF được phép trong `tests/api/catalog-api.test.ts`.
  - **Trạng thái 2026-12-11 (cập nhật):** đã có test cho phần đã code (A1, A2–A4, D, E1, G1–G6, H1) ở đủ các tầng:
    - Unit: `phase1-order-flow` (collectCash, guestCancelSchema, canGuestCancel, canCompleteWithCash), `catalog-schemas` (availability), `recent-orders` (`tableToken`), `reorder` (`menuUrl`), `pending-reorder`.
    - Nuxt: `order-card` (nút gộp Thu & hoàn tất), `use-order-board` (collectCash, guestCancels), `use-order-alerts` (báo khách hủy), `chime`, `use-reorder`, `tracking-cancel` (Sửa/Hủy đơn, conflict), `checkout-table-token`.
    - Integration `phase1-ordering.test.ts` 27 case, gồm đua khách hủy với bếp bấm làm, rollback `collectCash` giữa chừng, hai lần bấm thu tiền cùng lúc, sản phẩm quán khác → NOT_FOUND.
    - API: `catalog-api.test.ts` có route `availability` cho STAFF (32/32).
    - Chạy toàn bộ: lint, typecheck sạch; `npm test` 1445/1445. Integration 518/519 (riêng `storage` timeout do proxy), API 408/408 trước đợt bổ sung này.
    - **B (màn bếp) đã code và có test:** unit `kitchen`; nuxt `kitchen-ticket`, `kitchen-summary`, `availability-sheet`, `use-screen-wake-lock`, `use-kitchen-queue`, `kitchen-page`, `use-focus-mode`. Gate: `npm test` 1506/1506.
    - **Bổ sung cho tablet (2026-12-11):** bố cục theo container query (phiếu tự chia cột, "Cần làm" là dải chip ở khung vừa và cột bên phải từ 820px), trang bếp dùng `definePageMeta({ wide: true })`, nút "Toàn màn hình" (`useFocusMode`) ẩn sidebar/bottom nav và gọi Fullscreen API nếu có, đã kiểm tra chế độ tối (tương phản ≥ 4.5:1 đo bằng canvas trong E2E). Chưa thử trên thiết bị thật và Safari/WebKit.
    - **E2E `tests/e2e/kitchen.spec.ts` (4 bài) đã chạy xanh** trên mobile-chrome và desktop-chrome: 360px không scroll ngang, vào từ nút "Màn hình bếp", bottom nav 5 mục không có Bếp, sidebar có Bếp, sheet Hết món; bố cục phone/iPad/Galaxy Tab; toàn màn hình; chế độ tối. Chưa chạy mobile-safari (chưa cài WebKit). Chạy cục bộ cần `APP_BASE_URL` trùng cổng E2E (`http://localhost:3100`), vì proxy auth từ chối POST khác origin.
    - **H2/H3 (2026-12-11):** unit `order-flags`, `identity-schemas` (`storePauseInputSchema`), `vn-date` (`formatVnClock`); nuxt `order-card`, `kitchen-ticket`, `pause-sheet`, `use-store-pause`, `store-status-alert`, `kitchen-page`; integration `order-flags` (11) và `store-pause` (5); API `catalog-api.test.ts` có describe `POST …/pause` (42/42); E2E kitchen thêm 1 bài (cờ "Đơn lớn", tạm ngưng 30 phút, khách thấy quán đóng, mở lại), 10/10 xanh trên desktop-chrome và mobile-chrome. `npm test` 1560/1560.
    - **C (2026-12-11):** unit `pwa/service-worker` (16). `npm test` 1576/1576.
    - **E (2026-12-11):** unit `ready-alert` (8); nuxt `tracking-ready` (11), `chime` thêm `unlock`/tiếng "ready"; E2E `order-tracking.spec.ts` thêm 5 bài (đặt tại bàn → "Sửa đơn" → giỏ nạp lại và giữ bàn → đặt lại, đơn cũ CANCELLED + đơn mới NEW cùng bàn; banner + rung + tiêu đề, mở link khi đã xong thì không rung, "Sửa đơn" đưa về menu với giỏ cũ rồi nút biến mất khi bếp làm, "Hủy đơn" + hủy lần hai → 409). Xanh trên desktop-chrome và mobile-chrome (28 bài cùng `kitchen.spec.ts`). `npm test` 1598/1598.
    - **Còn thiếu:** chỉ còn thử trên thiết bị thật (rung/chuông iOS, PWA shortcut) và mobile-safari (chưa cài WebKit).
- [x] **E2E (cần `.env.test`):** `/app/kitchen` không có scroll ngang ở 360px; ở 1024px sidebar có mục "Bếp" còn bottom nav vẫn đủ 5 mục.
- [x] **Test cho G và H:**
  - **Unit:**
    - `app/pending-reorder.test.ts`: đọc một lần, quá hạn, sai định dạng.
    - `app/reorder.test.ts`: thêm `menuUrlFor`.
    - `app/recent-orders.test.ts`: `tableToken` tùy chọn, tương thích dữ liệu cũ.
    - `shared/orders-schema.test.ts`: `guestCancelSchema`, `storePauseInputSchema`.
  - **Nuxt:**
    - `payment-tracking.test.ts` (hoặc `tracking-cancel.test.ts`): nút Sửa/Hủy chỉ hiện khi `canGuestCancel`; sheet xác nhận; xử lý conflict.
    - `recent-orders.test.ts`: dùng `useReorder` sau khi tách.
    - `order-card.test.ts`: badge cờ cảnh báo.
  - **Integration (cần `.env.test`):**
    - `guest-cancel.test.ts`: hủy được khi NEW / AWAITING_PAYMENT; `PREPARING` → conflict; khách hủy và bếp bấm làm **cùng lúc** thì chỉ một bên thắng; BANK_QR có giao dịch `RECEIVED` → từ chối; đơn đã PAID → từ chối; rate limit; `reorder` trả đúng món/option; event `by: 'GUEST'`.
    - `create-order.test.ts`: đơn thứ 4 của một bàn bị chặn; đơn COMPLETED / CANCELLED / AWAITING_PAYMENT không tính; giới hạn theo SĐT; 2 request đồng thời không vượt ngưỡng nhờ advisory lock.
    - `order-board.test.ts`: `guestCancels` và `flags`.
    - `store-pause.test.ts`: staff tạm ngưng và mở lại; store khác → 404.
  - **E2E (cần `.env.test`):** khách đặt tại bàn → "Sửa đơn" → giỏ nạp lại và vẫn giữ bàn → đặt lại → bếp thấy đơn cũ bị hủy và đơn mới.
- [x] **Gate:** `npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm run test:nuxt` xanh. Integration/api/e2e chạy khi có `.env.test` riêng.

## Ngoài phạm vi (giai đoạn sau)

Số thứ tự trong ngày và màn hình gọi số (cần migration) · Web Push cho khách · nhân viên order hộ · chốt ca và xuất CSV · ngưỡng thời gian chờ cấu hình theo quán · tự in phiếu từ màn bếp.

Chống spam, để các đợt sau:
- **Kế tiếp (1 migration nhỏ):** chính sách thanh toán theo hình thức nhận món (ví dụ mang đi/giao bắt buộc chuyển khoản) và ngưỡng giá trị đơn COD. Đây là lớp chống spam mạnh nhất vì đơn chưa trả tiền không vào bếp.
- **Sau, khi có dữ liệu pilot:** chặn SĐT (bảng mới), gộp bill theo bàn, hủy từng món trong đơn đang làm, cấu hình các ngưỡng H1/H2 theo quán.
- **Không làm:** OTP SMS (tốn phí mỗi đơn và làm chậm khách thật).

## Ghi chú cho người review

- 3 file sẽ sửa đang có thay đổi chưa commit từ trước: `app/components/app/OrderCard.vue`, `app/composables/useOrderBoard.ts`, `app/pages/o/[token].vue`. Thay đổi cũ được giữ nguyên, plan này chỉ thêm vào.
- A1–A3 đã code xong và chờ duyệt plan; A4 trở đi chưa làm.
- G và H được bổ sung ngày 2026-12-11 sau khi phân tích hai tình huống: khách cố tình đặt nhiều lần, và khách muốn chọn lại món. Cả hai nhóm không cần migration. G1 dùng khóa payments (`lockOrgPayments`, `lockOrderGraph`) nhưng không sửa module payments.
- **Các ngưỡng đã chốt (2026-12-11):**
  1. H1: tối đa **3 đơn đang làm dở mỗi bàn**, **2 đơn mỗi SĐT**, kèm trần **2 đơn chuyển khoản đang chờ** mỗi bàn/SĐT.
  2. H3: **cả STAFF** được tạm ngưng nhận đơn (30 phút / 1 giờ / mở lại).
  3. H2: nhãn "Đơn lớn" khi **≥ 1.000.000đ hoặc ≥ 30 phần**.
  4. B1: màn bếp đổi màu **vàng sau 5 phút, đỏ sau 10 phút**.
- **Thứ tự thực thi đề xuất:** A4 → D → H1 → G → B (bếp nhận luôn G6 và H2) → H2, H3 → E → C → F.

## Đối chiếu với `develop` @ `b60fad1` (2026-12-11)

Branch `feat/phase1-kitchen-flow` tạo từ `origin/develop` @ `b60fad1`. Trong 32 commit mới kể từ `ac21e78` có 3 nhóm thay đổi:
- PR7 hardening.
- Khu vực giao hàng theo phường/xã (migration `0010_delivery_zone_wards`).
- Spec + plan **chuyển khoản xác nhận tay**. Mới có tài liệu, **chưa có code**; dự kiến dùng migration `0011`.

**Đã có sẵn trên develop, plan dùng lại chứ không làm lại:**
- `server/utils/rate-limit-policies.ts` (`RATE_POLICIES.checkout` vẫn là 10 / 10 phút) và `server/utils/client-ip.ts` đã có từ PR7, đúng như H1 giả định. Lỗi chặn nhầm khách dùng chung Wi-Fi quán **vẫn còn**.
- `server/middleware/traffic-rate-limit.ts` (PR7) chỉ giới hạn **GET** menu và tracking. Polling 4 giây của trang khách (15 request/phút) nằm dưới trần 40 request/phút. Endpoint POST `/cancel` của G **không** được middleware này phủ, nên G1 vẫn cần rate limit riêng.
- `Permissions-Policy` (PR7) chỉ chặn camera, micro và vị trí. Wake Lock (B6) và rung (E3) không bị ảnh hưởng. CSP không chặn WebAudio.
- Thông tin phường/xã đã có trên `BoardOrder` (`deliveryZoneName`, `deliveryWardName`) và được `OrderCard` hiển thị; B3 dùng lại.
- Giỏ hàng đã lưu `deliveryWardCode` và giữ lại sau khi đặt (`clearAfterSuccess`). "Sửa đơn" (G4) với đơn giao hàng tự giữ khu vực và phường, không cần đổi gì.

**Chưa có trên develop (plan vẫn cần làm):** màn bếp, hết món cho staff, `collectCash`, báo khách khi món xong, khách tự hủy/sửa đơn, giới hạn theo bàn/SĐT, cờ cảnh báo, nút tạm ngưng cho staff, PWA shortcuts.

**Xung đột:**
- **Code A1–A3:** không xung đột; develop không sửa 6 file local. Typecheck sạch, unit 1198/1198 pass sau khi pull.
- **Plan chuyển khoản thủ công:** chưa có code nên chưa có xung đột git. Nhưng hai plan **sẽ cùng sửa** các file dưới đây:

  | File | Plan này | Plan chuyển khoản thủ công |
  |---|---|---|
  | `app/components/app/OrderCard.vue` | D3 nút gộp, H2 badge | Task 11 nút "Đã nhận tiền", nhãn quá hạn / khách báo |
  | `app/composables/useOrderBoard.ts` | D2 `collectCash` | Task 11 hành động xác nhận |
  | `app/pages/app/orders.vue` | B8 nút bếp, D3 nối emit | Task 11 nối emit |
  | `app/pages/o/[token].vue` | E3 banner món xong, G5 Sửa/Hủy | Task 12 "Tôi đã chuyển khoản" |
  | `server/services/ordering/board.ts`, `shared/types/orders.ts` | G6 `guestCancels`, H2 `flags` | Task 8 `transferPending`, `canConfirmTransfers` |
  | `server/services/ordering/create-order.ts` | H1 giới hạn | Task 6 push chờ xác nhận |
  | `server/services/ordering/public-view.ts`, `shared/types/order.ts` | G2 `canGuestCancel` | Task 7 trường chế độ thủ công |
  | `server/services/store/settings.ts` | H3 `setStorePause` | Task 3 `manualTransferEnabled` |
  | `shared/order-flow.ts` | D1 `canCompleteWithCash` | (thêm hàm/nhãn) |
  | Test chung: `order-card`, `use-order-board`, `payment-tracking`, `create-order`, `order-board` | | |

  Hai plan **tương thích về hành vi**: nút của mỗi plan xuất hiện ở trạng thái đơn khác nhau, và các trường DTO chỉ cộng thêm. Rủi ro chỉ là xung đột văn bản khi merge.
- **Xung đột về logic (đã sửa trong plan này):** G1 (từ chối tự hủy khi khách đã báo chuyển khoản), H1 (trần đơn chuyển khoản đang chờ, vì đơn thủ công không tự hủy và mỗi đơn gửi push), C2 (mở đúng `url` của push).

**Quyết định (2026-12-11):** plan chuyển khoản thủ công **để phiên bản sau**. Giai đoạn 1 thực thi ngay theo thứ tự đã đề xuất. Phần G1 phụ thuộc `transfer_reported_at` để TODO, sẽ làm khi migration 0011 được merge. Trần đơn chuyển khoản đang chờ ở H1 vẫn giữ: với SePay, đơn `AWAITING_PAYMENT` cũng có thể tồn tại tới 24 giờ.

**Đề xuất phối hợp (tham khảo khi làm plan chuyển khoản thủ công):**
- Nếu plan chuyển khoản thủ công đang được người khác làm song song: làm trước các phần ít chồng lấn (A4, B1–B7, C, E1–E2, G1–G4 phía server, H1, H3). Các phần sửa chung `OrderCard`, `useOrderBoard`, `orders.vue`, `o/[token].vue`, `board.ts` (D2–D3, E3, G5–G6, H2) để sau khi plan kia merge, rồi rebase.
- Nếu một người làm cả hai: làm plan chuyển khoản thủ công trước (đã chốt spec, có migration 0011), rồi tới plan này.
- Migration của giai đoạn sau (số thứ tự trong ngày) sẽ là `0012`.

**Phát hiện ngoài phạm vi (lỗi có sẵn trên develop, chưa sửa):** CSP `img-src` trong `server/utils/security-headers.ts` chỉ cho phép `https://qr.sepay.vn`, trong khi ảnh QR được dựng từ `QR_IMAGE_ORIGIN = 'https://vietqr.app/img'` (`server/services/payments/payment-code.ts`). Trên production, nhiều khả năng **ảnh QR chuyển khoản bị CSP chặn** trên trang khách. Chưa kiểm chứng trên production build. Cách sửa: thêm `https://vietqr.app` vào `img-src`, hoặc đổi `QR_IMAGE_ORIGIN` sang `https://qr.sepay.vn/img` (comment trong code ghi hai origin trả kết quả như nhau). Nên sửa trước khi pilot, tách riêng khỏi plan này.
