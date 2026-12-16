# ZENO — Giai đoạn 2 vận hành tại quán: Số đơn, nhận diện khách và màn hình gọi số — Implementation Plan

> **For agentic workers:** Thực thi theo từng task, đánh dấu checkbox (`- [ ]`) khi xong. Không commit khi chưa được yêu cầu. **Trạng thái: rev 7 (2026-12-14) — đã sửa các lỗi nêu trong đề xuất điều chỉnh và áp dụng nốt 4 cải tiến (1.2, 2.1, 2.2, 2.3); khung đối tác giao hàng đã gỡ (tạm hoãn). Xem "Nhật ký điều chỉnh".**

**Goal:**
1. Mỗi đơn có **số đơn dài, duy nhất theo quán, đọc được ngày** (`261214-0042`), tra cứu lại được sau nhiều tháng; dạng ngắn `0042` dùng để gọi/nhận món tại quầy.
2. **Mỗi đơn gắn với một khách** (theo SĐT đã chuẩn hóa), để biết "đơn này của ai", "khách này đã đặt mấy lần, lần cuối khi nào". Đây là nền dữ liệu cho thống kê, báo cáo và gợi ý theo sở thích ở Giai đoạn 3. Dữ liệu không thu từ bây giờ thì sau này không có lại được.
3. **Tìm lịch sử** theo số đơn, SĐT, tên khách.
4. **Màn hình gọi số** ở quầy: cột "Đang làm" và "Mời nhận món", có chuông khi có số mới.

**Phạm vi chia đôi (đã tách có chủ ý):**
- **Giai đoạn 2 (plan này):** cấp số, gắn khách, tìm lịch sử, thẻ khách trong chi tiết đơn, màn gọi số.
- **Giai đoạn 3 (chưa làm, chỉ nêu hướng ở cuối):** trang khách hàng, món/ tùy chọn hay gọi, báo cáo khách mới/quay lại, gợi ý khi khách quay lại.

**Architecture:** Một migration (`0012`), không đụng code payments (chỉ đổi cách hiển thị mã đơn).
- **Số đơn** cấp trong **cùng transaction tạo đơn** bằng bảng đếm theo `(store_id, ngày VN)`: `INSERT … ON CONFLICT DO UPDATE SET last_number = last_number + 1 RETURNING` khóa dòng đếm nên không trùng số; transaction lỗi thì rollback cả số.
- **`order_number` (text, duy nhất theo quán) là khóa tra cứu mới** vì đã có ngày trong số. `public_code` giữ nguyên cho guest token, link, thanh toán, đối soát.
- **Khách** là bảng `customers` theo **tổ chức** (khóa `org_id` + SĐT chuẩn hóa), được upsert trong transaction tạo đơn; `orders.customer_id` trỏ tới. Thống kê **tính từ bảng đơn lúc đọc**, không lưu bộ đếm (tránh sai lệch khi hủy/hoàn tiền).
- **Màn gọi số** `/app/call` cho nhân viên đã đăng nhập, đọc endpoint gọn `call-board` (không PII), polling 3 giây chỉ khi tab hiển thị, dùng lại `useVisiblePolling`, `createChime`, `useScreenWakeLock`, `useFocusMode`.

**Tech Stack:** như Giai đoạn 1.

**Tham chiếu:** [Giai đoạn 1](./2026-12-11-zeno-phase1-kitchen-flow.md) · [Chuyển khoản thủ công](./2026-12-10-manual-bank-transfer.md) (plan đó giữ migration `0011`; Giai đoạn 2 dùng `0012`) · quy tắc PII trong [V1 plan §bảo mật](../../ZENO_MINI_ORDER_V1_IMPLEMENTATION_PLAN.md) (`customer_phone` chỉ staff cùng store xem; không lộ PII trong log/analytics/response public).

## Định dạng số đơn

| | Ví dụ | Dùng ở đâu |
|---|---|---|
| **Số đơn đầy đủ** `YYMMDD-NNNN` | `261214-0042` | Lưu DB (`orders.order_number`), tìm kiếm, lịch sử, đối soát, báo cáo, chi tiết đơn, trang khách (dòng "Mã đơn"). |
| **Số gọi** `NNNN` (tối thiểu 4 chữ số, đệm 0) | `0042` | Phiếu bếp, thẻ bếp, màn gọi số, khối "Số của bạn" của khách, thông báo. |

- Đếm từ `0001` mỗi ngày theo giờ Việt Nam. **Không có trần cứng**: số được đệm tối thiểu 4 chữ số và tự dài thêm khi vượt `9999` (`10000`, `10001`, …). Lý do: một trần sẽ làm khách **không đặt được đơn** ở đơn thứ 10000 trong ngày và có thể làm migration backfill thất bại nếu dữ liệu cũ có ngày bất thường (ví dụ dữ liệu test/spam).
- Số đầy đủ là **duy nhất theo quán** nên là khóa tra cứu hợp lệ (khác với số gọi, lặp lại mỗi ngày).
- Ngày lấy từ `toVnDate(now)` (UTC+7), không dùng `now()::date` của Postgres.

## Global Constraints

Giữ nguyên ràng buộc Giai đoạn 1 (mobile-first 360px, control ≥ 44px, `Z*` trong `pages/`, không Pinia, route mỏng, mọi query lọc theo `org_id` + `store_id`, tiếng Việt, không cache `/api/**`). Thêm:

- **Dữ liệu khách chỉ dùng nội bộ trong quán, không dùng cho mục đích thương mại** (chủ quán xác nhận 2026-12-14): không bán/chia sẻ cho bên thứ ba, không xuất sang dịch vụ quảng cáo/tiếp thị, không có tính năng gửi tin tiếp thị ở mọi giai đoạn trừ khi có quyết định mới. Hệ quả cho code: không có tích hợp đẩy dữ liệu khách sang hệ thống bên ngoài.
- **PII:** `customers` và mọi thống kê theo khách chỉ trả cho `requireStoreStaff` của đúng store; **không bao giờ** xuất hiện trong `public/**`, trang `/o/[token]`, log, GA4 (`useAnalytics` vẫn không gửi PII). Nhân viên một store chỉ thấy số liệu của **đơn tại store đó**, dù khách là của cả tổ chức.
- **Idempotency:** request tạo đơn lặp lại trả đúng đơn cũ, **không** cấp số mới, không upsert khách lần nữa.
- **Thứ tự khóa cố định** (tránh deadlock): dòng đếm số đơn → dòng khách → insert đơn.
- **Migration an toàn trên DB đang có đơn**, có test chạy trên dữ liệu cũ.
- Phát âm thanh/đọc số phải feature-detect, hỏng êm.

## A. Dữ liệu và server

- [x] **A1. Migration `0012_order_number_customers.sql`** (sinh bằng `drizzle-kit generate`; schema trong `server/db/schema/ordering.ts`, bảng `customers` trong file mới `server/db/schema/customers.ts`)
  - `customers`: `id uuid pk`, `org_id`, `phone text not null` (dạng `0xxxxxxxxx` từ `normalizeVnPhone`), `name text null` (tên gần nhất khách nhập), `first_order_at timestamptz`, `timestamps`; `UNIQUE (org_id, phone)`, `UNIQUE (org_id, id)` (cho FK ghép), FK `org_id` → organizations `ON DELETE CASCADE`.
  - `store_daily_counters`: `org_id`, `store_id`, `order_date date`, `last_number integer not null`, PK `(store_id, order_date)`, FK `(org_id, store_id)` → `stores` `ON DELETE CASCADE`.
  - `orders` thêm: `order_date date`, `daily_number integer`, `order_number text`, `customer_id uuid null`.
    - `CHECK (daily_number >= 1)` (không có trần trên, xem mục Định dạng).
    - `last_called_at timestamptz null`: lần gần nhất nhân viên bấm "Gọi lại số" (xem A10).
    - `customer_name_search text null`: tên khách đã chuẩn hóa để tìm (chữ thường, bỏ dấu tiếng Việt, `đ`→`d`, gộp khoảng trắng; đúng hàm `normalizeSearch` ở `shared/text-search.ts`). Ghi lúc tạo đơn (A4). **Không dùng `pg_trgm`/`unaccent`:** repo và CI chưa dùng extension nào (CI chạy với quyền hạn chế) và `pg_trgm` không bỏ dấu nên gõ "hung" vẫn không ra "Hùng". Không thêm index ở Giai đoạn 2 vì truy vấn đã lọc theo `store_id`; chỉ thêm khi đo thấy chậm.
    - `UNIQUE (store_id, order_number)`, `UNIQUE (store_id, order_date, daily_number)`.
    - FK ghép `(org_id, customer_id)` → `customers(org_id, id)` (không `ON DELETE SET NULL`, vì với khóa ghép sẽ xóa luôn `org_id`; việc xóa khách làm qua service ẩn danh hóa).
    - Index `(store_id, customer_id, created_at desc)` và `(store_id, customer_phone)` cho tìm kiếm/thẻ khách.
  - **Backfill trong cùng migration (Quyết định 6):**
    1. `order_date = (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`; `daily_number = row_number() OVER (PARTITION BY store_id, order_date ORDER BY created_at, id)`; `order_number` dựng từ hai giá trị trên.
    2. Nạp `store_daily_counters` bằng `max(daily_number)` mỗi `(store_id, order_date)`.
    3. Nạp `customers` từ các đơn có `customer_phone` (một dòng mỗi `(org_id, phone)`, tên lấy từ đơn mới nhất, `first_order_at = min(created_at)`), rồi gán `orders.customer_id`.
    4. `customer_name_search` cho đơn cũ (Quyết định 11): `lower(regexp_replace(btrim(translate(lower(normalize(customer_name, NFC)), '<bảng chữ cái có dấu>', '<bảng chữ cái không dấu>')), '\s+', ' ', 'g'))`, trong đó bảng ánh xạ phủ đủ ký tự có dấu tiếng Việt và `đ`; `normalize(…, NFC)` để tên nhập dạng tổ hợp (NFD) vẫn khớp. Có **test đối chiếu** kết quả SQL với `normalizeSearch` của JS trên tập tên mẫu (gồm NFC, NFD, chữ hoa, khoảng trắng thừa).
    5. Sau backfill đặt `order_date`, `daily_number`, `order_number` thành `NOT NULL`. `customer_id` vẫn nullable (đơn tại bàn không có SĐT).
  - **Kiểm tra trước khi áp dụng (chỉ để biết, không chặn vì không còn trần):** chạy `select store_id, order_date, count(*) … group by 1, 2 order by 3 desc limit 5` trên bản sao dữ liệu thật và ghi kết quả vào báo cáo thử migration.
  - Đơn cũ nhận số theo thứ tự thời gian của ngày đó; số này chưa từng hiển thị cho khách nên không gây nhầm lẫn.
- [x] **A2. `server/services/ordering/daily-number.ts`**: `allocateOrderNumber(tx, { orgId, storeId, now })` → `{ orderDate, dailyNumber, orderNumber }`. Không có trần; `orderNumber = YYMMDD-` + số đệm tối thiểu 4 chữ số.
- [x] **A3. `server/services/customers/upsert-customer.ts`**: `upsertCustomerForOrder(tx, { orgId, phone, name, at })` → `customerId | null` (`null` khi không có SĐT). `INSERT … ON CONFLICT (org_id, phone) DO UPDATE SET name = COALESCE(EXCLUDED.name, customers.name), updated_at = now() RETURNING id`.
- [x] **A4. `create-order.ts`**: trong transaction, sau các kiểm tra và **trước** vòng thử `publicCode`: cấp số đơn (một lần), upsert khách, rồi insert đơn kèm `orderDate/dailyNumber/orderNumber/customerId/customerNameSearch` (`normalizeSearch(name) || null`). Thử lại `publicCode` trùng không cấp số mới. `CreateOrderResponse` thêm `orderNumber`, `dailyNumber`.
- [x] **A5. DTO + `shared/order-number.ts`**: thêm `orderNumber`, `dailyNumber` vào `BoardOrder`, `PublicOrderView`, `KitchenTicketOrder`, response tạo đơn; map trong `board.ts`, `public-view.ts`, `server/repositories/orders.ts`. Hàm thuần `shortOrderNumber(dailyNumber)` (`'0042'`), `escapeLike(token)`, `parseOrderQuery(q)` (phân loại ô tìm kiếm: số đầy đủ / 4 chữ số / SĐT / tên).
- [x] **A6. Tìm lịch sử `GET /api/stores/:storeId/orders/search?q=`**
  - Guard `requireStoreStaff`, `no-store`, schema query trong `shared/schemas/orders.ts`, tối đa 30 kết quả.
  - Quy tắc:
    - `261214-0042` (hoặc `261214 0042`) → khớp chính xác `order_number`.
    - **Đúng 4 chữ số** (`0042`, `5678`) là **mơ hồ** (`parseOrderQuery` trả `digits4`): tìm theo **cả hai** — `daily_number` = số đó **hoặc** `customer_phone` kết thúc bằng 4 số đó. Khớp theo số gọi xếp trước: **mọi ngày nhưng đơn của hôm nay (giờ VN) lên đầu**, sau đó theo `order_date` giảm dần rồi `created_at` giảm dần (số này lặp lại mỗi ngày nên nếu không ưu tiên hôm nay thì kết quả bị loãng); khớp theo SĐT xếp sau.
    - SĐT đầy đủ (qua `normalizeVnPhone`) → theo `customer_phone`; **5–9 chữ số** → số cuối SĐT. Chuỗi số 1–3 chữ số hoặc dài hơn 10 chữ số → không tìm.
    - Còn lại (≥ 2 ký tự) → **tên khách theo chuỗi chứa, không phân biệt dấu/hoa thường**: `normalizeSearch(q)` tách thành từ, mỗi từ phải khớp `customer_name_search LIKE '%từ%' ESCAPE '\'` (ký tự `%`, `_`, `\` trong từ khóa được escape), các từ nối bằng AND. Nhờ vậy gõ "hung" hoặc "văn hùng" đều ra "Nguyễn Văn Hùng" (tên Việt thường nằm ở cuối nên tìm tiền tố sẽ trượt).
  - Luôn lọc `org_id` + `store_id`; trả `BoardOrder[]` (đã gồm số đơn và `cancelledBy`, xem A11).
- [x] **A7. Thẻ khách trong chi tiết đơn:** `OrderDetailResponse.customer: { id, name, phone, orderCount, completedCount, totalSpentVnd, firstOrderAt, lastOrderAt } | null`. Chỉ tính **đơn của store này**: `orderCount` = đơn không `CANCELLED`; `totalSpentVnd` = đơn `COMPLETED` và `PAID`. Một câu aggregate theo index ở A1.
- [x] **A8. Endpoint `GET /api/stores/:storeId/call-board`**
  - `requireStoreStaff`, `no-store`. Service `server/services/ordering/call-board.ts`: đơn có `order_date = hôm nay (VN)`, `status IN (PREPARING, READY)`, **`fulfillmentType = 'PICKUP'`** (Quyết định 3; đơn tại bàn do nhân viên mang ra, báo khách "Nhân viên đang mang món ra bàn" nên không gọi ở quầy). Trả `{ preparing: CallItem[], ready: CallItem[], serverTime }`, `CallItem = { id, dailyNumber, readyAt, lastCalledAt }` (**không** tên, SĐT, địa chỉ). `ready` sắp mới nhất trước.
  - **`readyAt` lấy từ sự kiện `STATUS_CHANGED` sang `READY` gần nhất trong `order_events`**, không lấy từ `orders.updated_at` (cột này đổi cả khi đánh dấu đã thu tiền nên sẽ sai).
  - `lastCalledAt` = `orders.last_called_at` (null nếu chưa gọi lại lần nào).
- [x] **A10. Gọi lại số `POST /api/stores/:storeId/orders/:orderId/call`:** `requireStoreStaff`, không body. Chỉ nhận đơn `PICKUP` đang `READY` (khác → `STATUS_CONFLICT`); đặt `last_called_at = now()` và ghi sự kiện `CALLED` vào `order_events` (cột `event_type` là text nên không cần migration; `actorUserId` = người bấm). Giới hạn tần suất bằng `consumeRateLimit` theo `call:<orderId>` (đề xuất 10 lần/10 phút) để không spam loa. Lý do tồn tại: màn gọi số thường là thiết bị riêng quay ra phía khách, nên chuông phải do **server báo qua polling**, không phát cục bộ trên máy của người bấm.
- [x] **A11. Nhãn "ai hủy" (`cancelledBy`):** thêm `BoardOrder.cancelledBy: 'GUEST_CANCEL' | 'GUEST_EDIT' | 'STAFF' | 'SYSTEM' | null` (null khi đơn không bị hủy), giúp nhân viên giải thích khi đối soát hoặc thấy nhảy số ("Sửa đơn" hủy đơn cũ và tạo đơn mới số kế tiếp). Suy ra từ **sự kiện mới nhất có `to_state = 'CANCELLED'`** của đơn: `event_type = 'AUTO_CANCELLED_UNPAID'` → `SYSTEM`; `metadata.by = 'GUEST'` → `metadata.intent = 'EDIT'` ? `GUEST_EDIT` : `GUEST_CANCEL` (thiếu `intent` coi là `GUEST_CANCEL`, tương thích đơn đã hủy trước đây); còn lại (có `actor_user_id`) → `STAFF`. Chỉ truy vấn sự kiện cho đơn `CANCELLED` (tab "Khác", kết quả tìm kiếm, chi tiết đơn). Nhãn trong `shared/order-flow.ts`: `CANCELLED_BY_LABELS = { GUEST_CANCEL: 'Khách hủy', GUEST_EDIT: 'Khách sửa đơn', STAFF: 'Quán hủy', SYSTEM: 'Tự hủy quá hạn thanh toán' }`.
- [x] **A12. `intent` khi khách hủy (nhỏ, sửa code Giai đoạn 1):** `guestCancelSchema` thêm `intent: z.enum(['CANCEL', 'EDIT']).optional()`; `guest-cancel.ts` ghi `metadata.intent` vào sự kiện `CANCELLED`; `app/pages/o/[token].vue` gửi `intent` theo `cancelIntent` (`'edit'` → `'EDIT'`, `'cancel'` → `'CANCEL'`). Trường tùy chọn nên client cũ vẫn chạy. Không migration.
- [x] **A9. Push:** `notify.ts` dùng số gọi ("Đơn mới 0042 · 70.000đ").

## B. Hiển thị

- [x] **B1. Quy tắc:** **số gọi** (`0042`, chữ lớn) ở `KitchenTicket`, `OrderCard`, phiếu in bếp, tab "Sẵn sàng"; **số đầy đủ** ở `OrderDetailSlideover`, kết quả tìm kiếm, đối soát (`ReconciliationOrderCard`, `ReconciliationReviewCard`), báo cáo, tab "Khác". `public_code` chỉ còn ở link/tra cứu kỹ thuật (dòng phụ nhỏ).
- [x] **B2. Trang khách `/o/[token]`:** khối "Số của bạn" cỡ lớn `0042`; dòng nhỏ "Mã đơn 261214-0042". Banner "Món của bạn đã xong!" hiện số; tiêu đề tab `🔔 0042 đã xong`. **Không** hiển thị gì về lịch sử/khách ngoài đơn này.
- [x] **B3. `CheckoutSheet`, `RecentOrders`, `PaymentPanel`:** hiện số sau khi đặt; `recent-orders` lưu thêm `orderNumber` tùy chọn (tương thích dữ liệu localStorage cũ).
- [x] **B4. Thông báo dữ liệu khách ở checkout:** dòng nhỏ dưới ô SĐT "Quán lưu SĐT và lịch sử đơn để phục vụ bạn tốt hơn lần sau" (Quyết định 8). Với đơn **tại bàn** (SĐT hiện không bắt buộc): kiểm tra `CheckoutSheet`; nếu ô SĐT đã có thì thêm gợi ý "tuỳ chọn, để quán nhớ bạn lần sau", nếu chưa có thì **không** thêm ở Giai đoạn 2 (ghi vào giai đoạn 3). Đơn tại bàn không SĐT vẫn có `customer_id = null`.
- [x] **B5. Tìm lịch sử:** ô tìm kiếm (`ZInput`, `inputmode="search"`, debounce) trên `orders.vue`; khi có từ khóa thì thay danh sách tab bằng kết quả `orders/search`, mỗi dòng hiện số đầy đủ, tên/SĐT (che bớt ở danh sách, đầy đủ ở chi tiết), trạng thái, tổng tiền, thời gian; khi `cancelledBy` khác null thì hiện badge theo B7.
- [x] **B7. Badge "Đã hủy · …":** ở kết quả tìm kiếm, `OrderCard` của tab "Khác" và `OrderDetailSlideover`, đơn hủy hiện badge `ĐÃ HỦY · {CANCELLED_BY_LABELS[cancelledBy]}` ngay cạnh số đơn đầy đủ (ví dụ `261214-0042  [ĐÃ HỦY · Khách sửa đơn]`). Dùng chữ + biểu tượng, không chỉ dựa vào màu (AA, cả light/dark).
- [x] **B6. Thẻ khách** trong `OrderDetailSlideover`: tên, SĐT, "Khách quen: N đơn · lần đầu dd/MM/yyyy · lần gần nhất …", tổng đã chi. Ẩn khi `customer = null`. Có nút gọi/nhắn `tel:` (một chạm).

## C. Màn hình gọi số `/app/call`

- [x] **C1. `app/composables/useCallBoard.ts`:** poll `call-board` 3 giây qua `useVisiblePolling`; `preparing`, `ready`, `stale` (mất kết nối > 15 giây); `newlyReady` (lần tải đầu không tính) để phát chuông. **Chuông/nhấp nháy kích hoạt khi một số mới xuất hiện trong `ready` HOẶC `lastCalledAt` của một số đang có thay đổi** (gọi lại), nên đúng thiết bị đang mở màn gọi số sẽ kêu dù người bấm ở máy khác (trễ tối đa một chu kỳ polling, 3 giây).
- [x] **C2. `app/utils/call-board.ts`** (thuần): `diffCalls(prev, next)` (trả các số mới sẵn sàng **và** các số vừa được gọi lại), `speakText(item)` ("Mời số không không bốn hai nhận món", đọc từng chữ số), `readyWaitMinutes(readyAt, now)`, `readyWaitLevel(minutes)` (`'ok' | 'late'`, ngưỡng `READY_WAIT_LATE_MIN = 10`, **hằng số riêng**, không dùng chung ngưỡng 5/10 phút nấu của `app/utils/kitchen.ts`), `readyWaitLabel(minutes)` ("Vừa xong" khi < 1 phút, "Xong 6 phút trước", "Xong 1 giờ 5 phút trước").
- [x] **C3. `app/pages/app/call.vue`:** layout `owner`, middleware `auth` + `has-store`, `wide: true`, `useFocusMode`, `useScreenWakeLock`. Hai cột **Đang làm** và **Mời nhận món** (số rất lớn; mỗi thẻ ở cột "Mời nhận món" có dòng `readyWaitLabel`; **khi chờ ≥ `READY_WAIT_LATE_MIN` phút thẻ chuyển sang trạng thái cảnh báo**: viền/nền `warning`, biểu tượng đồng hồ và chữ "Chờ lâu", để nhân viên chủ động gọi lại hoặc cất đồ uống tránh tan đá/nguội; không phát âm thanh riêng cho trạng thái này; thời gian tính theo đồng hồ server (độ lệch `serverTime − Date.now()` ghi lại mỗi lần poll) và cập nhật mỗi 30 giây bằng `useVisiblePolling`; số mới nhất nhấp nháy ngắn, tắt khi `prefers-reduced-motion`); 360px xếp dọc, "Mời nhận món" lên trên. Nút bật/tắt chuông và "Đọc số" (mặc định tắt, `createChime().unlock` ở lần chạm đầu). `ZAlert` khi `stale` hoặc cần đăng nhập lại; empty state. **Màn hình chỉ để xem, không có thao tác nào** (thiết bị quay ra phía khách, tránh khách chạm nhầm làm hoàn tất/gọi lại đơn). Mọi thao tác nằm ở màn nhân viên (C5).
- [x] **C5. Thao tác của nhân viên (thay cho chạm trên màn gọi số):** ở tab "Sẵn sàng" của `orders.vue`, `OrderCard` của đơn `PICKUP` đang `READY` có nút phụ "Gọi lại số" (gọi A10; toast "Đã gọi 0042", khóa nút vài giây khi vừa bấm hoặc khi `RATE_LIMITED`); nút "Hoàn tất" vẫn là `advance` hiện có. `useOrderBoard` thêm hàm `call(order)`.
- [x] **C4. Điều hướng:** nút "Màn hình gọi số" ở header `orders.vue`/`kitchen.vue`; mục sidebar desktop; không thêm vào bottom nav (giữ tối đa 5 mục); shortcut PWA trong `public/site.webmanifest`.

## D. Test

- [x] **Unit:** `order-number` (đệm 4 số, định dạng đầy đủ, `parseOrderQuery` đủ các loại và biên); `text-search`/`escapeLike` (escape `%`, `_`, `\`; tên Việt có dấu/hoa/khoảng trắng thừa → cùng dạng chuẩn hóa); `call-board` (`readyWaitLevel` đúng biên 9 phút 59 giây vs 10 phút; `readyWaitLabel` các mốc 0, 1, 6, 59, 60, 65 phút; `diffCalls`: lần đầu không báo, số mới báo một lần, biến mất rồi quay lại, `lastCalledAt` đổi thì báo lại, `lastCalledAt` giữ nguyên thì không báo).
- [x] **Nuxt:** `call-page` (**không có nút/thao tác nào**, chuông khi có số mới hoặc `lastCalledAt` đổi, hiện "Xong N phút trước", thẻ ≥ 10 phút có trạng thái cảnh báo kèm chữ "Chờ lâu" chứ không chỉ đổi màu, không phát âm thanh khi chuyển sang cảnh báo), `order-card`/kết quả tìm kiếm hiện badge `ĐÃ HỦY · …` đúng từng giá trị `cancelledBy`, `cart`/`checkout-edit-keeps-customer` (**2.3**: `clearAfterSuccess` giữ `customer`; sau "Sửa đơn" `CheckoutSheet` tự điền lại tên và SĐT), `order-card` nút "Gọi lại số" chỉ hiện cho đơn PICKUP READY, `kitchen-ticket`/`order-card` hiện số gọi, `order-detail` hiện thẻ khách và số đầy đủ, `tracking-ready` hiện số, ô tìm lịch sử, `checkout` có dòng thông báo dữ liệu.
- [x] **Integration (cần `.env.test`):**
  - `order-number.test.ts`: số tăng `0001, 0002, …`; qua nửa đêm **giờ VN** (đặt `now` quanh 23:59/00:00 +07:00, không quanh 00:00 UTC) về `0001`; quán khác đếm riêng; 20 đơn đồng thời không trùng và không bỏ số; đơn thứ 10000 trong ngày vẫn được cấp (`261214-10000`), không bị từ chối; lỗi giữa chừng không tiêu số; lặp `idempotencyKey` không cấp số mới.
  - `customers.test.ts`: cùng SĐT hai đơn → một `customers`, hai đơn cùng `customer_id`; SĐT viết khác dạng (`+84…`, `0…`) → cùng khách; **cùng SĐT ở tổ chức khác → khách khác**; đơn tại bàn không SĐT → `customer_id` null; tên mới ghi đè tên cũ, tên trống không xóa tên cũ; 10 đơn đồng thời cùng SĐT không lỗi trùng khóa.
  - `order-search.test.ts`: tìm theo số đầy đủ, 4 chữ số (ra **cả** đơn có số gọi đó **và** đơn có SĐT tận cùng bằng 4 số đó, số gọi xếp trước), SĐT đầy đủ, 5–9 số cuối SĐT, tên; **"hung", "Hùng", "van hung" đều ra "Nguyễn Văn Hùng"**, ký tự `%`/`_` trong từ khóa không hoạt động như wildcard; **tìm `0042` đặt đơn hôm nay lên trước đơn `0042` của các ngày cũ**; **không thấy đơn store/tổ chức khác**; giới hạn 30.
  - `order-cancelled-by.test.ts` (A11/A12): hủy bởi khách với `intent: 'EDIT'` → `GUEST_EDIT`, `intent: 'CANCEL'` hoặc không có `intent` → `GUEST_CANCEL`; nhân viên hủy → `STAFF`; job hết hạn thanh toán → `SYSTEM`; đơn không hủy → `null`; chỉ lấy sự kiện hủy mới nhất.
  - `edit-order-customer.test.ts` (**2.3**): đặt đơn (SĐT A) → khách "Sửa đơn" (hủy đơn cũ với `intent: 'EDIT'`) → đặt đơn mới cùng SĐT: **cùng một `customers`**, hai đơn cùng `customer_id`, đơn cũ `CANCELLED/GUEST_EDIT`, thẻ khách của đơn mới chỉ tính đơn không hủy (`orderCount` = 1).
  - `order-detail-customer.test.ts`: thẻ khách chỉ đếm đơn của store hiện tại; đơn hủy không tính `orderCount`.
  - `call-board.test.ts`: chỉ PREPARING/READY hôm nay, **chỉ PICKUP (loại cả DINE_IN và DELIVERY)**, store khác không thấy, payload **không có** tên/SĐT/địa chỉ; `readyAt` đúng thời điểm chuyển READY và **không đổi** khi sau đó đánh dấu đã thu tiền.
  - `order-call.test.ts` (A10): gọi lại đơn READY PICKUP đặt `last_called_at` và ghi sự kiện `CALLED` có actor; đơn không READY/không PICKUP → `STATUS_CONFLICT`; vượt tần suất → `RATE_LIMITED`; store khác → 404; `call-board` trả `lastCalledAt` mới sau khi gọi.
  - **Migration:** chạy trên DB đã có đơn cũ nhiều ngày/nhiều quán/nhiều SĐT: số liên tục theo từng ngày, không trùng, counters khớp max, `customers` đúng số lượng, mọi đơn có SĐT có `customer_id`, cột `NOT NULL` hoạt động; **`customer_name_search` backfill bằng SQL khớp `normalizeSearch` của JS trên tập tên mẫu (NFC, NFD, hoa/thường, `Đ`/`đ`, khoảng trắng thừa, tên `NULL`)**.
- [x] **API/hardening:** tenant-matrix phủ `orders/search` và `call-board` (anonymous, owner store khác, staff bị vô hiệu); `tests/support/leaks.ts` thêm kiểm tra không lộ SĐT/tên khách ở mọi route `public/**`.
- [x] **E2E:** khách đặt mang đi → thấy `0001` và mã đầy đủ; bếp bấm "Đã xong" → số sang "Mời nhận món"; nhân viên bấm "Gọi lại số" ở màn đơn → màn gọi số (phiên khác) nhận tín hiệu gọi lại; nhân viên Hoàn tất → số biến mất; thẻ ở cột "Mời nhận món" quá 10 phút (đặt đồng hồ giả) chuyển sang cảnh báo; khách "Sửa đơn" rồi đặt lại → tìm lịch sử thấy đơn cũ với badge `ĐÃ HỦY · Khách sửa đơn` và đơn mới cùng khách; đặt đơn thứ hai cùng SĐT → chi tiết đơn hiện "2 đơn"; tìm bằng 4 số cuối SĐT ra cả hai đơn; 360px không scroll ngang.
- [x] **Gate:** `npm run lint`, `npm run typecheck`, `npm test` xanh; integration/api/e2e chạy với `.env.test` qua `tests/local/test.sh`.

*Đã làm mục D (2026-12-15).* Kết quả: lint, typecheck sạch; unit + Nuxt 1653/1653; integration 608/608; API 448/448; hardening 73/73 (sau khi build lại production); E2E 140/140 trên mobile-chrome và desktop-chrome (WebKit chưa cài nên chưa chạy mobile-safari). Ghi chú:
- Spec mới `tests/e2e/call-screen.spec.ts`: số đi từ "Đang làm" sang "Mời nhận món", gọi lại từ trang Đơn hàng (màn gọi số ở tab khác đọc số lần hai), "Khách đã nhận" thì số biến mất; thẻ chờ 12 phút có "Chờ lâu" (dùng sự kiện READY lùi giờ thay cho đồng hồ giả); khách "Sửa đơn" rồi đặt lại giữ tên/SĐT, tìm "5678" và "van hung" ra cả 3 đơn, badge `ĐÃ HỦY · Khách sửa đơn`, thẻ khách "Khách quen" với "2 đơn".
- Test thêm: SQL backfill `customer_name_search` của migration 0012 khớp `customerNameSearch()` trên tên mẫu (NFC/NFD, hoa, Đ, khoảng trắng, rỗng, NULL); "Sửa đơn" rồi đặt lại cùng một khách (2.3); giỏ hàng giữ thông tin khách sau khi đặt; `FORBIDDEN_PUBLIC_KEYS` thêm `customerId`/`customerNameSearch`.
- Sửa spec cũ: tiêu đề tab "🔔 0001 đã xong"; nút "Gán vào đơn <số đơn>" ở đối soát; ô "Khu vực giao" là `button` (lỗi có sẵn từ `2c01d6d`, không do Giai đoạn 2); toast tìm theo `exact` để không trùng vùng `aria-live`.

## Hướng Giai đoạn 3 (chưa làm, không nằm trong plan này)

Trang `/app/customers` (danh sách, hồ sơ); **sở thích suy ra từ `order_items`** (món và tùy chọn hay gọi, giờ hay đến, hình thức hay chọn); báo cáo khách mới/khách quay lại, tần suất, giá trị trung bình; gợi ý cho **nhân viên** ngay ở quầy ("khách hay gọi …"); xuất CSV; cho khách tự xem/xóa dữ liệu; opt-in riêng cho tiếp thị.

**Gợi ý cho chính khách khi quay lại:** không được dựa **chỉ vào SĐT**, vì ai gõ SĐT của người khác cũng sẽ thấy sở thích/lịch sử của họ (lộ PII; OTP SMS đã loại vì tốn phí). Hướng an toàn là gắn gợi ý vào thiết bị của khách (token lưu cục bộ, mở rộng `recent-orders` đang có) hoặc đăng nhập khách ở giai đoạn sau.

## Thứ tự thực thi

Mỗi bước là một PR/nhóm commit nhỏ, có test và gate xanh trước khi sang bước sau; chỉ commit khi được yêu cầu.

1. **Số đơn + khách: A1 → A5** (migration `0012` có backfill, cấp số, upsert khách, create-order, DTO) cùng unit/integration test; **thử backfill trên Neon branch có dữ liệu cũ** trước khi áp dụng lên DB dev.
2. **Hiển thị và tra cứu: B1–B3, B5–B7 + A6–A7, A11–A12** (số trên thẻ/phiếu/trang khách, tìm lịch sử, thẻ khách, nhãn "ai hủy" kèm `intent` khi khách hủy).
   - *Đã làm (2026-12-15).* Ghi chú khi làm: `OrderCard` hiện **số gọi** khi đơn còn mở và **số đầy đủ** khi đơn đã hoàn tất/hủy (tab "Khác"); `TicketOrder.dailyNumber` tùy chọn (thiếu thì phiếu in mã tra cứu); thông báo "khách đã hủy" ở bếp dùng số gọi (`GuestCancelNotice.dailyNumber`); đối soát (`OrderBrief`, `RefundDueOrder`, `OverdueOrder`) thêm `orderNumber`; nút gọi `tel:` giữ ở khối liên hệ của chi tiết đơn, thẻ khách chỉ hiện số liệu; e2e spec đã sửa theo cách hiển thị mới nhưng chưa chạy (bước D).
3. **Màn gọi số: A8–A10 + C** (gồm C5 thao tác của nhân viên).
   - *Đã làm (2026-12-15).* Ghi chú khi làm: sự kiện `CALLED` **không** ghi `from_state`/`to_state` (nếu ghi `to_state = READY` thì `readyAt` bị làm mới mỗi lần gọi lại); `readyAt` là subquery SQL tường minh có alias; nút "Gọi lại số" khóa 5 giây sau khi bấm và 60 giây khi gặp `RATE_LIMITED`; shortcut PWA "Gọi số" đặt sau "Đơn hàng"; mục "Gọi số" chỉ ở thanh bên (không thêm vào thanh dưới); màn gọi số chỉ có nút bật/tắt chuông, đọc số và toàn màn hình, không có thao tác với đơn. Push "Đơn mới 0042" (A9) chỉ đổi tiêu đề, thân thông báo giữ "Mang đi · 70.000đ".
4. **B4** (dòng thông báo dữ liệu khách ở checkout).
   - *Đã làm (2026-12-15).* Ô SĐT đã có sẵn ở đơn tại bàn (trong phần mở rộng "Thêm tên hoặc SĐT…") nên thêm cả gợi ý "Tuỳ chọn, để quán nhớ bạn lần sau.". Câu thông báo: "Quán lưu SĐT và lịch sử đơn để phục vụ bạn tốt hơn lần sau, chỉ dùng trong quán." (thêm vế "chỉ dùng trong quán" theo Quyết định 8), gắn vào ô qua `help` của `ZFormField` nên trình đọc màn hình đọc kèm ô; khi ô báo lỗi thì dòng lỗi thay chỗ dòng này.
5. **D** (e2e, gate cuối).

## Ngoài phạm vi (giai đoạn sau)

**Kết nối đối tác giao hàng** (GrabFood, ShopeeFood, shipper; thiết kế tạm hoãn ở file `…-delivery-partner-framework-DEFERRED.md`) · Màn gọi số công khai không cần đăng nhập (token riêng cho TV) · Web Push cho khách khi số được gọi · giờ chốt ngày tùy quán (quán mở qua nửa đêm) · tiền tố theo hình thức · nhân viên order hộ · chốt ca · gộp hai khách trùng người (đổi SĐT) · công cụ xóa/ẩn danh khách theo yêu cầu (cần trước khi quảng bá tính năng khách hàng, xem Quyết định 8).

## Rủi ro và lưu ý

- **Tranh chấp dòng đếm/khách:** mỗi đơn giữ khóa dòng đếm của quán và dòng khách đến lúc commit. Quy mô một quán vài đơn/phút không đáng kể; kiểm bằng test đồng thời.
- **Quán mở qua nửa đêm:** đơn 00:30 lấy `0001` của ngày mới dù ca chưa hết. Chấp nhận ở V1.
- **Một SĐT, nhiều người** (gia đình, SĐT của quán/shipper): hồ sơ khách sẽ gộp. Chấp nhận; tên gần nhất ghi đè.
- **Khách đổi số:** thành khách mới (gộp thủ công để giai đoạn sau).
- **Migration backfill** là phần rủi ro nhất của plan: viết thành SQL thuần, kiểm trên bản sao dữ liệu thật (Neon branch) trước khi áp dụng lên dev/prod, và chuẩn bị đường lui (migration chỉ thêm cột/bảng nên rollback = bỏ cột/bảng mới).
- **Xung đột file với chuyển khoản thủ công:** cùng sửa `board.ts`, `public-view.ts`, `create-order.ts`, `OrderCard.vue`, `o/[token].vue`; các trường DTO chỉ cộng thêm nên chỉ là xung đột văn bản.

## Quyết định (đã chốt 2026-12-14)

| # | Quyết định | Kết quả |
|---|---|---|
| 1 | Màn gọi số | Nhân viên đăng nhập; TV công khai để sau. |
| 2 | Định dạng | Đầy đủ `YYMMDD-NNNN` (`261214-0042`, khóa tra cứu), số gọi `NNNN`. |
| 3 | Hình thức lên màn gọi số | **Chỉ Mang đi** (sửa rev 5: bản trước có cả Tại bàn, mâu thuẫn với thông báo Phase 1 "Nhân viên đang mang món ra bàn" làm khách tại bàn chạy ra quầy). Hiện đơn Tại bàn kèm số bàn cần cài đặt riêng của quán, để giai đoạn sau. |
| 4 | Số migration | **`0012`** = số đơn + khách (migration duy nhất của Giai đoạn 2). **Đổi 2026-12-16:** `0011` để lại cho chuyển khoản thủ công (`0011_manual_bank_transfer.sql` trên `feat/manual-bank-transfer`), để hai tính năng không đụng nhau. Xem ghi chú đổi số ở Nhật ký điều chỉnh. |
| 5 | Đọc số bằng giọng nói | Có nút, mặc định tắt. |
| 6 | Backfill đơn cũ | Có; thử trên bản sao dữ liệu trước. |
| 7 | Phạm vi khách hàng | Theo tổ chức; nhân viên một quán chỉ thấy số liệu quán đó. |
| 8 | Dữ liệu cá nhân | **Lưu trong quán, không dùng cho mục đích thương mại.** Giữ dòng thông báo ở checkout (B4); không làm tiếp thị/xuất dữ liệu ra ngoài. Chủ quán chịu trách nhiệm nội dung thông báo; nên rà lại với quy định bảo vệ dữ liệu cá nhân hiện hành trước khi mở rộng sang mục đích khác. |
| 9 | Ranh giới phase | Giai đoạn 2 như mục Goal; hồ sơ khách, sở thích, báo cáo, gợi ý là Giai đoạn 3. |
| 10 | Kết nối đối tác giao hàng (GrabFood, ShopeeFood, shipper) | **Tạm hoãn, không nằm trong Giai đoạn 2** (chủ quán yêu cầu 2026-12-14). Thiết kế đã soạn được giữ ở [2026-12-14-delivery-partner-framework-DEFERRED.md](./2026-12-14-delivery-partner-framework-DEFERRED.md). |
| 11 | Backfill `customer_name_search` cho đơn cũ | **Đề xuất mặc định (chưa được bạn xác nhận):** làm ngay trong migration bằng SQL `translate()` + test đối chiếu với `normalizeSearch`, để tìm tên hoạt động trên toàn bộ lịch sử. Phương án khác: script riêng sau migration (phức tạp vận hành hơn), hoặc chỉ áp dụng cho đơn mới (đơn cũ không tìm được theo tên). |

## Nhật ký điều chỉnh

**Đổi số migration 0011 → 0012 (2026-12-16, theo yêu cầu):** đổi tên `drizzle/0011_order_number_customers.sql` → `0012_…`, `meta/0011_snapshot.json` → `0012_snapshot.json`, journal `idx` 11 → 12 và `tag` mới; **giữ nguyên `when` (`1797240941394`)** và nội dung SQL (cùng hash), nên DB đã chạy migration không chạy lại. `when` của Phase 2 đã muộn hơn `0011_manual_bank_transfer` (`1796963542561`), đúng thứ tự 0011 → 0012. `drizzle-kit check` sạch, `generate` báo không có thay đổi.
- **Khi merge nhánh chuyển khoản thủ công vào cùng nhánh:** journal giữ cả hai mục (idx 11 = manual, idx 12 = Phase 2); sinh lại `meta/0012_snapshot.json` để `prevId` trỏ vào snapshot `0011` của manual và chứa cả cột của manual (cách nhanh: lấy snapshot `0011` của manual, áp thay đổi Phase 2 bằng `drizzle-kit generate` trên nhánh đã merge rồi bỏ file SQL thừa, hoặc chép tay phần bảng/cột); chạy `drizzle-kit check` và `generate` (phải báo không có thay đổi).
- **Nếu Phase 2 lên production trước manual:** Drizzle bỏ qua migration có `when` nhỏ hơn migration cuối đã chạy, nên khi đó phải nâng `when` của `0011_manual_bank_transfer` lên sau `1797240941394` (và đổi số manual thành `0013` cho đúng thứ tự).


Nguồn: `~/Downloads/xu_t_i_u_ch_nh_b_sung_plan_giai_o_n_2.md` (đề xuất điều chỉnh), đã đối chiếu với code và plan; ngày 2026-12-14.

**Đã sửa ở rev 5 (là lỗi của plan):**

| Mục nguồn | Lỗi | Sửa ở |
|---|---|---|
| 1.1 | Màn gọi số hiện cả đơn Tại bàn, mâu thuẫn thông báo Phase 1 | A8, Quyết định 3, D |
| 1.3 | Chuông "gọi lại" phát cục bộ nên không kêu trên màn gọi số ở thiết bị khác; màn quay ra khách lại có thao tác chạm | A1 (`last_called_at`), A8, A10 mới, C1, C3, C5 mới, D |
| 2.1 (phần `readyAt`) | `readyAt` chưa xác định nguồn; `updated_at` sẽ sai | A8, D |
| 2.4 | Trần `9999` có thể làm backfill thất bại và chặn khách đặt đơn thứ 10000 | Định dạng số, A1, A2, D |

**Đã áp dụng ở rev 7 (cải tiến):**

| Mục nguồn | Nội dung | Áp dụng ở |
|---|---|---|
| 1.2 | Tìm `0042` ưu tiên đơn hôm nay; tìm tên theo chuỗi chứa, không phân biệt dấu bằng cột `customer_name_search` (thay cho `pg_trgm`, vì không có extension trong repo/CI và trgm không bỏ dấu) | A1, A4, A5, A6, D, Quyết định 11 |
| 2.1 | Thẻ "Mời nhận món" hiện "Xong N phút trước" và cảnh báo khi chờ ≥ 10 phút (ngưỡng riêng, không chỉ dựa vào màu) | C2, C3, D |
| 2.2 | Badge `ĐÃ HỦY · {Khách hủy / Khách sửa đơn / Quán hủy / Tự hủy quá hạn}` cạnh số đơn; suy ra từ sự kiện hủy, thêm `intent` khi khách hủy để phân biệt "Sửa đơn" | A11, A12, B5, B7, D |
| 2.3 | Giữ tên/SĐT khi "Sửa đơn" và gắn đúng khách: đã có sẵn nhờ `clearAfterSuccess`, chỉ thêm test | D (nuxt + `edit-order-customer.test.ts` + e2e) |

**Tạm hoãn (rev 6, theo yêu cầu 2026-12-14):** toàn bộ khung kết nối đối tác giao hàng (cũ là phần E, kèm Quyết định 10–13) đã **gỡ khỏi plan này** và chuyển sang `2026-12-14-delivery-partner-framework-DEFERRED.md`. Hai lỗi 3.1 (`verifyWebhook` của stub) và 3.2 (vòng đời PII của sự kiện thô) vì thế không còn thuộc Giai đoạn 2; cả hai đã được sửa sẵn trong file hoãn. Mục lục các phần còn lại: A, B, C, D (Test). Migration Giai đoạn 2 chỉ còn `0011`.
