# ZENO — Giai đoạn 2 vận hành tại quán: Số đơn, nhận diện khách và màn hình gọi số — Implementation Plan

> **For agentic workers:** Thực thi theo từng task, đánh dấu checkbox (`- [ ]`) khi xong. Không commit khi chưa được yêu cầu. **Trạng thái: rev 13 (2026-12-16) — rev 13: in lại tem theo ly, theo món hoặc cả đơn khi tem bị rách/hỏng (F8); rev 8/10: số đơn mang mã cửa hàng do chủ quán tự nhập (phần E); rev 9/10: mã từng ly, in tem từng ly trên máy in giấy cuộn, bếp tick xong từng ly hoặc cả đơn (phần F); rev 11: dữ liệu mẫu chuẩn hóa (phần G), bỏ luồng "Thêm chi nhánh"; rev 12: bổ sung lưu ý kỹ thuật trước khi làm E/F/G (test helper, sắp xếp ly, sự kiện trạng thái, chống in đúp, tìm số đơn không mã, seed một transaction). E và F dùng chung migration `0013`; E, F, G chưa làm. Các bước 1–5 (rev 7) đã làm xong và push. Xem "Nhật ký điều chỉnh".**

**Goal:**
1. Mỗi đơn có **số đơn dài, đọc được chi nhánh và ngày** (`Q7-261214-0042`), duy nhất trong cả tổ chức khi cửa hàng đã nhập mã, tra cứu lại được sau nhiều tháng; dạng ngắn `0042` dùng để gọi/nhận món tại quầy. **Mở cho chuỗi nhiều chi nhánh** (rev 8): mỗi cửa hàng có mã ngắn riêng trong tổ chức, do chủ quán tự nhập (rev 10).
2. **Mỗi đơn gắn với một khách** (theo SĐT đã chuẩn hóa), để biết "đơn này của ai", "khách này đã đặt mấy lần, lần cuối khi nào". Đây là nền dữ liệu cho thống kê, báo cáo và gợi ý theo sở thích ở Giai đoạn 3. Dữ liệu không thu từ bây giờ thì sau này không có lại được.
3. **Tìm lịch sử** theo số đơn, SĐT, tên khách.
4. **Màn hình gọi số** ở quầy: cột "Đang làm" và "Mời nhận món", có chuông khi có số mới.

**Phạm vi chia đôi (đã tách có chủ ý):**
- **Giai đoạn 2 (plan này):** cấp số, gắn khách, tìm lịch sử, thẻ khách trong chi tiết đơn, màn gọi số; rev 8–11 thêm mã cửa hàng, mã ly/tem ly/tick từng ly, dữ liệu mẫu chuẩn hóa.
- **Giai đoạn 3 (chưa làm, chỉ nêu hướng ở cuối):** trang khách hàng, món/ tùy chọn hay gọi, báo cáo khách mới/quay lại, gợi ý khi khách quay lại.

**Architecture:** Hai migration: `0012` (số đơn + khách, đã làm) và `0013` (mã cửa hàng rev 8 + trạng thái từng ly rev 9–10); không đụng code payments (chỉ đổi cách hiển thị mã đơn).
- **Số đơn** cấp trong **cùng transaction tạo đơn** bằng bảng đếm theo `(store_id, ngày VN)`: `INSERT … ON CONFLICT DO UPDATE SET last_number = last_number + 1 RETURNING` khóa dòng đếm nên không trùng số; transaction lỗi thì rollback cả số.
- **`order_number` (text) là khóa tra cứu mới** vì đã có mã cửa hàng và ngày trong số: duy nhất theo quán và (từ rev 8, với số có mã) duy nhất trong tổ chức. `public_code` giữ nguyên cho guest token, link, thanh toán, đối soát.
- **Mã cửa hàng** (`stores.code`, rev 8): mã ngắn duy nhất trong tổ chức, chủ quán tự nhập (rev 10, không có mã mặc định), ghép vào đầu số đơn; khóa lại khi đã có đơn mang mã để số đơn đã cấp luôn khớp mã. Chưa nhập mã thì số đơn giữ dạng `YYMMDD-NNNN`.
- **Khách** là bảng `customers` theo **tổ chức** (khóa `org_id` + SĐT chuẩn hóa), được upsert trong transaction tạo đơn; `orders.customer_id` trỏ tới. Thống kê **tính từ bảng đơn lúc đọc**, không lưu bộ đếm (tránh sai lệch khi hủy/hoàn tiền).
- **Màn gọi số** `/app/call` cho nhân viên đã đăng nhập, đọc endpoint gọn `call-board` (không PII), polling 3 giây chỉ khi tab hiển thị, dùng lại `useVisiblePolling`, `createChime`, `useScreenWakeLock`, `useFocusMode`.

**Tech Stack:** như Giai đoạn 1.

**Tham chiếu:** [Giai đoạn 1](./2026-12-11-zeno-phase1-kitchen-flow.md) · [Chuyển khoản thủ công](./2026-12-10-manual-bank-transfer.md) (plan đó giữ migration `0011`; Giai đoạn 2 dùng `0012`) · quy tắc PII trong [V1 plan §bảo mật](../../ZENO_MINI_ORDER_V1_IMPLEMENTATION_PLAN.md) (`customer_phone` chỉ staff cùng store xem; không lộ PII trong log/analytics/response public).

## Định dạng số đơn

| | Ví dụ | Dùng ở đâu |
|---|---|---|
| **Mã cửa hàng** `CCCC` (2–6 ký tự, chữ cái đầu; rev 8, **chủ quán tự nhập**, rev 10) | `Q7`, `HN01`, `CN01` | Đầu số đơn đầy đủ; bộ chọn cửa hàng và cài đặt cửa hàng. |
| **Số đơn đầy đủ** `{MÃ_CỬA_HÀNG}-YYMMDD-NNNN` (rev 8); cửa hàng chưa nhập mã và đơn cấp trước khi có mã: `YYMMDD-NNNN` | `Q7-261214-0042`, `261214-0042` | Lưu DB (`orders.order_number`), tìm kiếm, lịch sử, đối soát, báo cáo, chi tiết đơn, trang khách (dòng "Mã đơn"). |
| **Số gọi** `NNNN` (tối thiểu 4 chữ số, đệm 0) | `0042` | Phiếu bếp, thẻ bếp, màn gọi số, khối "Số của bạn" của khách, thông báo. |
| **Mã ly** `NNNN-K` (rev 10; `K` = thứ tự ly trên cả đơn, từ 1, theo dòng món rồi theo số lượng) | `0042-3` | Thẻ bếp (ô tick từng ly), chi tiết đơn, tem ly. Bản đầy đủ khi cần tra cứu: `Q7-261216-0042-3`. |
| **Tem ly** `NNNN-K · K/N` (`N` = tổng số ly của **cả đơn**) | `0042-3 · 3/5` | Tem dán lên từng ly/hộp, in trên máy in giấy cuộn. |

- Đếm từ `0001` mỗi ngày theo giờ Việt Nam. **Không có trần cứng**: số được đệm tối thiểu 4 chữ số và tự dài thêm khi vượt `9999` (`10000`, `10001`, …). Lý do: một trần sẽ làm khách **không đặt được đơn** ở đơn thứ 10000 trong ngày và có thể làm migration backfill thất bại nếu dữ liệu cũ có ngày bất thường (ví dụ dữ liệu test/spam).
- Số đầy đủ là **duy nhất theo quán**; số có mã cửa hàng còn **duy nhất trong tổ chức** vì mã cửa hàng duy nhất trong tổ chức; là khóa tra cứu hợp lệ (khác với số gọi, lặp lại mỗi ngày).
- **Không có mã doanh nghiệp** trong số đơn (Quyết định 13): mỗi tổ chức là một quán/chuỗi độc lập, khách và nhân viên không bao giờ thấy đơn của tổ chức khác.
- Số gọi `NNNN` **không đổi** ở rev 8: bếp, màn gọi số, khối "Số của bạn", push vẫn là `0042`.
- Ngày lấy từ `toVnDate(now)` (UTC+7), không dùng `now()::date` của Postgres.

## Global Constraints

Giữ nguyên ràng buộc Giai đoạn 1 (mobile-first 360px, control ≥ 44px, `Z*` trong `pages/`, không Pinia, route mỏng, mọi query lọc theo `org_id` + `store_id`, tiếng Việt, không cache `/api/**`). Thêm:

- **Dữ liệu khách chỉ dùng nội bộ trong quán, không dùng cho mục đích thương mại** (chủ quán xác nhận 2026-12-14): không bán/chia sẻ cho bên thứ ba, không xuất sang dịch vụ quảng cáo/tiếp thị, không có tính năng gửi tin tiếp thị ở mọi giai đoạn trừ khi có quyết định mới. Hệ quả cho code: không có tích hợp đẩy dữ liệu khách sang hệ thống bên ngoài.
- **PII:** `customers` và mọi thống kê theo khách chỉ trả cho `requireStoreStaff` của đúng store; **không bao giờ** xuất hiện trong `public/**`, trang `/o/[token]`, log, GA4 (`useAnalytics` vẫn không gửi PII). Nhân viên một store chỉ thấy số liệu của **đơn tại store đó**, dù khách là của cả tổ chức.
- **Idempotency:** request tạo đơn lặp lại trả đúng đơn cũ, **không** cấp số mới, không upsert khách lần nữa.
- **Thứ tự khóa cố định** (tránh deadlock): dòng cửa hàng (khóa đọc, có từ trước trong `prepareOrder`; rev 8 thêm `FOR KEY SHARE` khi đọc mã) → dòng đếm số đơn → dòng khách → insert đơn.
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

## E. Mã cửa hàng, mở cho nhiều chi nhánh (rev 8, sửa rev 10; chưa làm)

Nguồn: đề xuất `CoffeeFlow_MultiStore_Identifier_Design.md` (2026-12-16), đã đối chiếu với code; chỉ lấy phần mã cửa hàng trong số đơn (xem Nhật ký điều chỉnh). **Rev 10: chủ quán tự nhập mã, không có mã mặc định** (Quyết định 12). Cửa hàng chưa nhập mã vẫn nhận đơn bình thường, số đơn giữ dạng `YYMMDD-NNNN`.

- [x] **E1. Migration `0013_store_codes_cup_progress.sql`** (dùng chung với F1; sinh bằng `drizzle-kit generate`; tách khỏi `0012` vì DB dev/test đã chạy `0012`, sửa `0012` sẽ không được chạy lại)
  - `stores` thêm `code text null`, **không backfill, không mã mặc định**; `UNIQUE (org_id, code)` (Postgres cho phép nhiều `NULL`, nên nhiều cửa hàng chưa có mã không vi phạm); `CHECK (code IS NULL OR code ~ '^[A-Z][A-Z0-9]{1,5}$')` (bắt đầu bằng chữ cái để không lẫn với số ngày/SĐT khi tìm kiếm).
  - **Không ghi lại số đơn đã cấp:** đơn cũ giữ `YYMMDD-NNNN`, vì số đó đã in trên phiếu và đã hiện cho khách. Chỉ đơn tạo sau khi cửa hàng có mã mới mang `{MÃ}-YYMMDD-NNNN`.
  - Đổi `orders_order_number_format_check` thành `order_number ~ '^([A-Z][A-Z0-9]{1,5}-)?[0-9]{6}-[0-9]{4,}$'` (nhận cả hai dạng).
  - Giữ `UNIQUE (store_id, order_number)`; thêm unique index một phần `(org_id, order_number) WHERE order_number ~ '^[A-Z]'`: số có mã là duy nhất trong tổ chức. Số không mã của hai chi nhánh có thể trùng nhau (`261216-0001` ở cả hai) nên không đưa vào index này.
- [x] **E2. Quy tắc mã cửa hàng** (`shared/store-code.ts`): `STORE_CODE_PATTERN`, `normalizeStoreCode` (bỏ khoảng trắng, viết hoa, bỏ dấu tiếng Việt). Không có hàm gợi ý mã. Schema Zod dùng chung cho tạo/sửa cửa hàng.
  - **Chưa có mã:** nhập lúc nào cũng được, kể cả khi cửa hàng đã có đơn cũ (đơn cũ không đổi số).
  - **Đã có mã:** đổi hoặc xóa được khi chưa có đơn nào mang mã đó (`order_number LIKE code || '-%'` trong cửa hàng). Có rồi → `STATUS_CONFLICT` "Cửa hàng đã có đơn mang mã này nên không đổi được".
  - Đổi mã khóa dòng `stores` (`FOR UPDATE`); cấp số đơn đọc `code` bằng `FOR KEY SHARE` trong transaction tạo đơn (*khi làm: `KEY SHARE` thay cho `SHARE` để không chặn việc sửa tên/giờ mở cửa; sửa cài đặt không đổi mã chỉ khóa `FOR NO KEY UPDATE`*). Nhờ vậy không có đơn mang mã cũ được tạo xen giữa lúc kiểm tra và lúc đổi mã. Các khóa đọc không chặn nhau, nên không làm chậm việc đặt đơn.
  - Trùng mã trong tổ chức → `VALIDATION_FAILED` gắn vào ô "Mã cửa hàng". Cùng mã ở tổ chức khác thì hợp lệ.
- [x] **E3. Nhập và sửa mã:**
  - Onboarding (`app/pages/onboarding.vue` → `POST /api/organizations` → `services/identity/onboarding.ts`, hiện là **nơi duy nhất tạo cửa hàng**) có ô **"Mã cửa hàng" bắt buộc, để trống** (placeholder "VD: Q7, HN01"), gợi ý dưới ô "In trên số đơn, ví dụ Q7-261216-0042. Không đổi được sau khi có đơn mang mã này."
  - Trang cài đặt (`app/pages/app/settings.vue` → `PATCH /api/stores/:storeId`) nhập/sửa được theo E2; khi đã khóa thì hiện chỉ đọc kèm lý do.
  - Cửa hàng chưa có mã: trang cài đặt có dòng nhắc nổi bật "Nhập mã cửa hàng để số đơn có mã chi nhánh" (chỉ chủ quán thấy).
  - Không có luồng "Thêm chi nhánh" (Quyết định 16): mỗi chi nhánh là một cửa hàng, tạo qua onboarding.
- [x] **E4. Cấp số:** `findPublicStore` trả thêm `code`; `allocateOrderNumber` và `formatOrderNumber(storeCode | null, orderDate, dailyNumber)` ghép mã khi có, không có mã thì ra `YYMMDD-NNNN` như hiện tại. `orderNumber` trong DTO và response tạo đơn tự mang định dạng mới, không thêm trường. Số gọi và bộ đếm theo ngày không đổi, kể cả ngày cửa hàng vừa nhập mã.
- [x] **E5. Tìm kiếm** (`parseOrderQuery`, A6):
  - `Q7-261216-0042`, `q7 261216 0042` → kiểu `order_number` có mã; mã khác mã cửa hàng đang xem → không có kết quả (tìm cả chuỗi là việc của Giai đoạn 3).
  - `261216-0042` (không có mã) khớp `order_date` + `daily_number` trong cửa hàng hiện tại, nên tìm được cả đơn cũ lẫn đơn có mã. **Hiện code so cả chuỗi** (`eq(orders.orderNumber, …)` trong `server/repositories/orders.ts`), nên sau E4 dạng không mã sẽ không ra đơn mang mã; phải đổi như sau (rev 12):
    - `parseOrderQuery` trả `{ kind: 'order_number', storeCode: string | null, orderDate: 'YYYY-MM-DD', dailyNumber }` (năm `20YY`; *khi làm: gộp hai dạng vào một kiểu, `storeCode` null khi không có mã*). Dạng có mã bắt buộc có dấu cách/gạch giữa mã và ngày.
    - Ngày không hợp lệ (`261340`, `260230`) → không có kết quả (`kind: 'empty'`), không ném lỗi.
    - Truy vấn dạng không mã: `store_id = ? AND order_date = ? AND daily_number = ?`, dùng ràng buộc duy nhất `(store_id, order_date, daily_number)` đã có từ A1. Dạng có mã: *khi làm*, ghép lại bằng `formatOrderNumber` rồi so nguyên chuỗi trong cửa hàng, nên mã của cửa hàng khác tự nhiên không ra kết quả và không cần đọc mã cửa hàng.
    - Giữ thứ tự hiện tại "SĐT trước, số đơn sau": SĐT luôn bắt đầu bằng `0`/`84`/`+84`, số đơn bắt đầu bằng chữ cái (có mã) hoặc `YY` của năm `20xx`.
  - Các kiểu còn lại (4 chữ số, SĐT, tên) giữ nguyên.
- [x] **E6. Hiển thị:**
  - Số đầy đủ dài tối đa khoảng 19 ký tự: kiểm tra `OrderCard` (tab "Khác"), tiêu đề `OrderDetailSlideover`, kết quả tìm kiếm, thẻ đối soát và dòng "Mã đơn" trên `/o/[token]` ở 360px (cho phép xuống dòng ở dấu `-`, không cắt chữ, không scroll ngang).
  - Bộ chọn cửa hàng và trang cài đặt hiện mã cạnh tên (`Q7 · Quán Quận 7`); chưa có mã thì chỉ hiện tên.
  - `recent-orders`: regex `orderNumber` nhận cả hai dạng.
- [x] **E7. Test:**
  - **Test helper (làm cùng lúc với E3, rev 12):** helper dùng chung `createTenant`/`createStore` (`tests/support/fixtures.ts`) ghi thẳng vào DB, không qua `POST /api/organizations`, nên **không bị lỗi** khi onboarding bắt buộc mã; cửa hàng của chúng mặc định chưa có mã (số `YYMMDD-NNNN`). `createStore` thêm tham số `code` tùy chọn để test cả hai dạng. Chỗ phải sửa là các test gọi API onboarding (khoảng 19 lời gọi trong `identity-service`, `tenant-isolation`, `payment-setup-api`, `pr7-guards`) và hai helper e2e đi qua màn onboarding thật (`tests/e2e/support/owner.ts`, `flows.ts`): truyền **mã cố định** (ví dụ `T01`), không sinh ngẫu nhiên. Mã chỉ cần duy nhất trong một tổ chức và mỗi test tự tạo tổ chức riêng, nên mã cố định cho kết quả ổn định. Giữ các test kiểm tra lỗi thiếu/sai `code`.
  - Unit: `formatOrderNumber` có/không mã; `parseOrderQuery` có/không mã, chữ thường, khoảng trắng; `normalizeStoreCode`.
  - Integration: migration `0013` trên DB có đơn cũ (mã `NULL`, số cũ giữ nguyên, CHECK mới nhận cả hai dạng); nhập mã → đơn mới có mã, đơn cũ không đổi; cùng mã ở hai tổ chức hợp lệ, trùng trong một tổ chức bị từ chối; đổi mã trước/sau đơn mang mã; đổi mã chạy song song với tạo đơn không ra đơn mang mã cũ; unique index một phần; tìm có mã, không mã, mã của cửa hàng khác.
  - API/hardening: route tạo/sửa cửa hàng nhận và kiểm tra `code`, onboarding thiếu mã → `VALIDATION_FAILED`; tenant-matrix không đổi.
  - Nuxt: ô "Mã cửa hàng" ở onboarding (bắt buộc, không điền sẵn) và cài đặt (dòng nhắc khi chưa có mã, chỉ đọc khi đã khóa); số đầy đủ ở các màn B1.
  - E2E: onboarding nhập mã; khách thấy "Mã đơn Q7-…"; tìm bằng số đầy đủ có mã; cửa hàng chưa có mã vẫn đặt đơn được; 360px không scroll ngang. Cửa hàng e2e tạo qua onboarding **sẽ có mã** (sửa so với rev 11); các spec hiện có đọc `orderNumber` từ response chứ không ghi cứng số, nên hầu như không phải sửa expectation. Rà lại chỗ nào còn ghi cứng dạng `YYMMDD-NNNN`.
- [x] **E8. Gate:** như D (lint, typecheck, unit + Nuxt, integration, API, hardening sau khi build lại, e2e); thử `0012` + `0013` trên Neon branch có dữ liệu thật trước khi áp dụng.

## F. Mã ly, tem ly và bếp tick từng ly (rev 9, sửa rev 10; chưa làm)

Mục tiêu: **mỗi ly** trong đơn có mã riêng, in trên tem dán ly; bếp đánh dấu xong **từng ly** hoặc **cả đơn** (Quyết định 17). Khi mọi ly xong, đơn tự sang "Sẵn sàng" để nhân viên phục vụ biết mà đưa cho khách. Tab "Sẵn sàng", màn gọi số và banner trên trang khách đều đã có sẵn.

- [x] **F1. Migration (gộp vào `0013`):**
  - Bảng mới `order_cup_progress`: `org_id`, `store_id`, `order_id`, `cup_no integer` (thứ tự ly trong đơn, từ 1), `order_item_id uuid` (dòng món chứa ly), `done_at timestamptz not null default now()`, `done_by text null` (user đã tick; không FK, giống `order_events.actor_user_id`). PK `(order_id, cup_no)`; `CHECK (cup_no >= 1)`; FK ghép theo mẫu `order_items`/`order_events` (`(org_id, store_id)` → `stores`, `(store_id, order_id)` → `orders`, `ON DELETE CASCADE`). **Mỗi dòng là một ly đã xong**; bỏ tick là xóa dòng.
  - **Không tạo sẵn dòng cho mọi ly và không backfill:** đơn ở `READY`, `DELIVERING`, `COMPLETED` được coi là mọi ly đã xong (suy ra từ trạng thái), nên đơn cũ không cần dữ liệu mới và `create-order` không đổi.
  - `order_items`: thêm `UNIQUE (order_id, position)` để thứ tự ly ổn định. Hiện `position` có index nhưng chưa có ràng buộc duy nhất; dữ liệu đã đúng vì `create-order` đánh số `0..n-1`. Kiểm tra trùng trước khi thêm ràng buộc.
- [x] **F2. Mã ly (`shared/order-number.ts`):**
  - Ly đánh số `1..N` trên cả đơn, đi theo dòng món (`position` tăng dần), trong mỗi dòng theo số lượng. Ví dụ đơn "2× Trà đào, 1× Bạc xỉu, 2× Trà vải": ly 1–2 là Trà đào, ly 3 là Bạc xỉu, ly 4–5 là Trà vải.
  - `cupCode(dailyNumber, cupNo)` → `0042-3`; `fullCupCode(orderNumber, cupNo)` → `Q7-261216-0042-3`; `expandCups(items)` → `[{ cupNo, itemId, lineNo }]`, dùng chung cho server, thẻ bếp và tem.
  - **`expandCups` tự sắp theo `position` tăng dần** (rev 12) trước khi đánh số, không tin thứ tự đầu vào; vì vậy `items` trong DTO phải mang `position` (hoặc `lineNo`). Các truy vấn hiện có đã sắp đúng (`listItems`: `position, id`; `public-view`, `guest-cancel`: `position`; `reporting.ts` chỉ cộng dồn), nhưng việc tự sắp giúp mã ly không sai nếu sau này có truy vấn quên `ORDER BY`. Truy vấn mới trong `cup-progress.ts` vẫn ghi `ORDER BY position`.
  - **Không lưu cột mã:** món trong đơn không bao giờ thay đổi sau khi tạo ("Sửa đơn" là hủy đơn cũ và tạo đơn mới số mới), nên số ly suy ra được ổn định.
  - DTO `BoardOrder.items[]` thêm `cups: { cupNo, done }[]`; đơn thêm `cupsDone`, `cupsTotal`.
- [x] **F3. Tick từng ly `PATCH /api/stores/:storeId/orders/:orderId/cups/:cupNo`**, body `{ done: boolean }`:
  - `requireStoreStaff`, `no-store`. Service `server/services/ordering/cup-progress.ts`, một transaction, **khóa dòng đơn** (`SELECT … FOR UPDATE`) để hai người tick cùng lúc không làm sai trạng thái đơn.
  - `cupNo` ngoài `1..N` → `NOT_FOUND`. Chỉ khi đơn đang `NEW` hoặc `PREPARING` (khác → `STATUS_CONFLICT`, UI tải lại).
  - **Dùng chung lõi chuyển trạng thái (rev 12):** tách phần trong transaction của `changeOrderStatus` (kiểm `nextStatuses` theo vai trò, `transitionOrder` có điều kiện `WHERE status = expected`, ghi `STATUS_CHANGED`) thành hàm `transitionInTx(tx, scope, { orderId, from, to, actorUserId })`. `changeOrderStatus` và `cup-progress.ts` cùng gọi hàm này, nên sự kiện do tick tạo ra giống hệt khi bấm nút.
  - Tick ly đầu tiên của đơn `NEW` → đơn tự sang `PREPARING` (ghi sự kiện `STATUS_CHANGED` `NEW → PREPARING`, actor = người tick).
  - Tick ly cuối cùng → đơn tự sang `READY` (ghi `STATUS_CHANGED` `PREPARING → READY`, actor = người tick).
  - **Đơn chỉ có 1 ly đang `NEW`** (tick đầu cũng là tick cuối): ghi **hai** sự kiện trong cùng transaction, `NEW → PREPARING` rồi `PREPARING → READY`, để quy tắc "tick đầu → đang làm" luôn đúng và có mốc bắt đầu làm.
  - Khi đơn sang `READY`, server **không** gửi push nào thêm: màn gọi số lấy `readyAt` từ sự kiện có `to_state = 'READY'`, chuông màn gọi số và banner khách dựa vào polling. Chỉ cần ghi đúng sự kiện là đủ.
  - Bỏ tick (`done: false`) chỉ khi đơn chưa `READY`. **Bỏ tick về `0/N` thì đơn giữ `PREPARING`, không lùi về `NEW`** (rev 12): `canGuestCancel` chỉ cho khách hủy/sửa khi đơn ở `NEW`/`AWAITING_PAYMENT`, lùi về `NEW` sẽ mở lại nút hủy/sửa cho đơn bếp đã bắt đầu làm. Mỗi lần tick ghi sự kiện `ITEM_DONE`, bỏ tick ghi `ITEM_UNDONE` (`metadata: { cupNo, itemId }`, không đổi `from/to_state`).
  - Idempotent: tick ly đã xong hoặc bỏ tick ly chưa xong → trả trạng thái hiện tại, không ghi sự kiện.
- [x] **F4. Xong cả đơn:** nút "Đã xong"/"Xong luôn" hiện có (`changeOrderStatus` sang `READY`) giữ nguyên, không thêm endpoint. Không cần ghi dòng cho các ly còn lại, vì `READY` đã nghĩa là mọi ly xong (F1).
- [x] **F5. Thẻ bếp (`KitchenTicket.vue`):**
  - Mỗi dòng món hiện tên, tùy chọn, ghi chú như hiện tại. Bên dưới là hàng ô tick, **mỗi ô một ly** (≥ 44px, `role="checkbox"` + `aria-checked`, nhãn đọc "Ly 0042-3, Trà vải, chưa xong"). Ô hiện số ly `3`; ly đã xong có dấu ✓ và gạch ngang, không chỉ dựa vào màu. Dòng chỉ có 1 ly thì cả hàng là vùng chạm. Ô xuống hàng khi nhiều ly, không scroll ngang ở 360px.
  - Dòng tiến độ "3/5 ly xong" cạnh số đơn.
  - Nút "Đã xong" cả đơn giữ nguyên; khi còn ly chưa tick thì nhãn là "Xong cả đơn".
  - Cập nhật lạc quan (optimistic) rồi đồng bộ theo phản hồi. Lỗi `STATUS_CONFLICT` → toast "Đơn vừa được người khác cập nhật" + tải lại (như Phase 1).
  - `aggregateItems` (tổng "Cần làm") **trừ số ly đã xong** khỏi số lượng.
- [x] **F6. Màn đơn và phục vụ:**
  - `OrderCard` của đơn `PREPARING` hiện "3/5 ly xong". Đơn sang `READY` (tự động hoặc bấm tay) nằm ở tab "Sẵn sàng" như hiện tại.
  - `OrderDetailSlideover` liệt kê từng ly kèm mã và trạng thái xong.
  - Trang khách `/o/[token]` **không** đổi (không hiện tiến độ từng ly ở Giai đoạn 2).
- [x] **F7. Tem ly (`shared/cup-labels.ts`, thuần):** `buildCupLabels(order)` ra một tem cho mỗi ly. Mỗi tem gồm: số gọi lớn `0042`, mã ly `0042-3`, `3/5`, tên món, tùy chọn, ghi chú món, nơi nhận (`Mang đi` / `Bàn 5` / `Giao hàng`), giờ đặt và **số đơn đầy đủ** `Q7-261216-0042` (dòng nhỏ cuối tem, để tra cứu khi khách hỏi lại). **Không in tên khách, SĐT, địa chỉ** (Quyết định 18), vì tem đi theo ly ra ngoài quán.
- [x] **F8. In tem trên máy in giấy cuộn đang dùng** (Quyết định 19):
  - Nút "In tem" trên thẻ bếp và chi tiết đơn in mọi ly của đơn.
  - **In lại tem (rev 13)**, khi bếp lỡ làm rách, dính nước hoặc in mờ:
    - Nút **"In lại tem"** trên thẻ bếp (đơn `NEW`/`PREPARING`) và trong chi tiết đơn (mọi trạng thái trừ `CANCELLED`/`AWAITING_PAYMENT`, vì tem có thể hỏng cả sau khi đơn đã `READY`).
    - Bấm nút mở bảng chọn (`ZModal` dạng sheet từ dưới lên trên điện thoại), có 3 mức:
      - **Tất cả**: nút lớn "In lại tất cả N tem".
      - **Theo món**: mỗi dòng món một hàng "Trà đào · 2 tem", bấm là chọn hoặc bỏ chọn mọi ly của món đó.
      - **Theo ly**: các ô ly `0042-1`, `0042-2`… để chọn đúng ly bị rách.
    - Nút xác nhận ghi rõ số tem sẽ in ("In 1 tem", "In 3 tem"), tắt khi chưa chọn gì. Mọi vùng chạm ≥ 44px; ô ly dùng `role="checkbox"`.
    - Không dùng chính ô tick ly trên thẻ bếp để in lại: bấm ô đó là đánh dấu xong, gộp hai việc vào một chỗ dễ bấm nhầm.
    - Tem in lại có thêm dòng nhỏ **"In lại HH:mm"** để phân biệt với tem cũ còn sót; nội dung còn lại giống hệt tem gốc (cùng mã ly, cùng `K/N`).
    - In lại **luôn in**, không bị chặn bởi danh sách chống in đúp của tự in tem; cũng không thêm đơn vào danh sách đó.
    - Đi qua đường in đang chọn (Bluetooth ESC/POS hoặc trình duyệt). In lỗi hoặc chưa kết nối máy in → toast "Chưa in được tem, kiểm tra máy in" và giữ bảng chọn để bấm lại.
    - Chỉ in ở phía trình duyệt, không ghi DB, không thêm endpoint.
    - `buildCupLabels(order, { cupNos?, reprintedAt? })`: `cupNos` lọc các ly cần in, `reprintedAt` thêm dòng "In lại".
  - Khổ giấy theo cài đặt máy in hiện có (`usePrinter.paperWidth` 58/80). Mỗi tem là một khối riêng.
  - Bluetooth ESC/POS: giữa các tem gửi lệnh cắt giấy (`GS V`) khi bật "Cắt giấy giữa các tem". Tùy chọn này mặc định tắt, vì nhiều máy 58 mm không có dao cắt; khi tắt thì in đường gạch và đẩy giấy để xé tay. Tem bỏ dấu tiếng Việt, dùng lại `stripVietnameseTones`.
  - Trình duyệt: dùng `@page { size: 58mm auto }` như `app/utils/print-ticket.ts`, mỗi tem `break-after: page`, giữ dấu tiếng Việt.
  - Cài đặt máy in thêm "Tự in tem khi bắt đầu làm" (mặc định tắt, tách khỏi tự in phiếu bếp), kèm dòng nhắc "Chỉ bật trên một máy nối với máy in".
  - **Chống in đúp (rev 12):**
    - Gom tự in phiếu bếp và tự in tem vào một composable dùng chung `useAutoPrint`, đặt ở **màn bếp** (`useKitchenQueue` giữ đủ đơn `NEW` và `PREPARING` kèm món) và trang Đơn hàng. **Không** dựa vào danh sách của tab đang mở.
    - Giữa các tab trên cùng thiết bị: chỉ tab giữ khóa Web Locks `navigator.locks.request('zeno-autoprint', …)` mới tự in. Danh sách đơn đã in lưu ở `localStorage` (có hạn dùng, ví dụ 24 giờ) để không in lại khi khóa chuyển sang tab khác. Không dùng `sessionStorage`, vì mỗi tab có `sessionStorage` riêng.
    - Không tự in khi trang vừa tải lần đầu (giữ quy tắc hiện có); tem in khi thấy đơn **mới chuyển** sang `PREPARING` giữa hai lần polling.
    - Giữa hai thiết bị thì trình duyệt không chặn được: dựa vào cài đặt theo thiết bị (đã lưu ở `localStorage`) và dòng nhắc chỉ bật trên một máy.
  - **Sửa lỗi có sẵn (từ Tier 1):** `app/pages/app/orders.vue` tự in phiếu bếp chỉ khi đơn mới nằm trong danh sách của **tab đang mở** (`orders.value`), nên đang xem tab "Đang làm"/"Sẵn sàng" thì đơn mới không được tự in. Chuyển sang `useAutoPrint` (lấy đơn theo ID khi cần) sửa luôn lỗi này.
  - Không làm khổ tem dán 40×30/50×30 mm và lệnh TSPL, vì quán không dùng máy in tem chuyên dụng.
- [x] **F9. Test:**
  - Unit: `expandCups`/`cupCode`/`fullCupCode` (thứ tự theo `position` rồi số lượng); `buildCupLabels` (một tem mỗi ly, `k/N` trên cả đơn, có số đơn đầy đủ, không có tên/SĐT/địa chỉ khách, đơn tại bàn in số bàn); bố cục tem ESC/POS 58/80, có/không lệnh cắt.
  - Integration:
    - Tick ly đầu → `PREPARING`; tick ly cuối → `READY` có sự kiện và `readyAt` đúng.
    - Bỏ tick trước `READY` được; sau `READY` → `STATUS_CONFLICT`.
    - Hai người tick hai ly cuối cùng lúc → đơn sang `READY` đúng một lần.
    - Đơn 1 ly đang `NEW`: một lần tick ghi đủ hai sự kiện `NEW → PREPARING`, `PREPARING → READY`.
    - Bỏ tick về `0/N` → đơn vẫn `PREPARING`; khách không hủy/sửa được.
    - Khách bấm hủy đúng lúc bếp tick ly đầu: bên commit trước thắng, bên kia nhận `STATUS_CONFLICT`, không có đơn vừa hủy vừa đang làm.
    - Sự kiện do tick tạo giống sự kiện do `changeOrderStatus` tạo (cùng `event_type`, `from/to_state`, actor).
    - `cupNo` vượt số ly → `NOT_FOUND`; idempotent; store khác → 404.
    - Đơn `READY`/`COMPLETED` không có dòng nào vẫn trả mọi ly đã xong.
  - API/hardening: route mới vào tenant-matrix tự động (anonymous, owner store khác, staff bị vô hiệu).
  - Unit (rev 13): `buildCupLabels` với `cupNos` chỉ ra đúng các ly đã chọn, giữ nguyên mã ly và `K/N` gốc; `reprintedAt` thêm dòng "In lại HH:mm"; in lại không bị danh sách chống in đúp chặn.
  - Nuxt (rev 13): bảng "In lại tem" chọn tất cả, theo món (chọn/bỏ mọi ly của món), theo ly; nút xác nhận đếm đúng số tem và tắt khi chưa chọn; in lỗi → toast và giữ bảng; có nút trong chi tiết đơn `READY`, không có ở đơn `CANCELLED`.
  - Unit (rev 12): `expandCups` nhận món lộn thứ tự vẫn đánh số theo `position`; `useAutoPrint` chỉ in ở tab giữ khóa, không in lại đơn đã có trong danh sách đã in, không in lúc tải lần đầu, in đơn mới dù đang ở tab khác của trang Đơn hàng.
  - Nuxt: thẻ bếp tick/bỏ tick từng ly, tiến độ, nhãn "Xong cả đơn", optimistic + rollback khi lỗi, tổng "Cần làm" trừ ly đã xong; `OrderCard` hiện tiến độ; nút "In tem".
  - E2E:
    - Bếp tick từng ly → ô có dấu ✓; tick ly cuối → đơn sang tab "Sẵn sàng" và màn gọi số "Mời nhận món".
    - "Xong cả đơn" khi còn ly chưa tick.
    - In tem qua trình duyệt ra đúng số tem.
    - In lại: chọn 1 ly → 1 tem có dòng "In lại"; chọn một món 2 ly → 2 tem; "In lại tất cả" → N tem (rev 13).
    - 360px và tablet không scroll ngang, vùng chạm ≥ 44px.
- [x] **F10. Gate:** như E8.

## G. Dữ liệu mẫu chuẩn hóa cho tìm kiếm theo tên (Quyết định 11; rev 11, chưa làm)

Bối cảnh: app đang phát triển, chưa có dữ liệu thật cũ hay mới, nên không cần xử lý đơn cũ ngoài DB. Thay vào đó, tạo **bộ dữ liệu mẫu** đi qua đúng hàm chuẩn hóa của app, để dev/test/e2e có đơn và khách thật sự tìm được theo tên, SĐT, số đơn.

- [x] **G1. Giữ nguyên câu backfill trong `0012`:** không sửa migration đã chạy trên DB dev/test. Trên DB trống câu này không làm gì; test `name-search-backfill.test.ts` vẫn giữ để đảm bảo SQL khớp `customerNameSearch()`.
- [x] **G2. Service `server/services/ordering/seed-orders.ts`**, hàm `seedSampleOrders(db, storeId, { now? })`:
  - Ghi đơn trong transaction, **dùng lại đúng các hàm của luồng đặt đơn**: `allocateOrderNumber` (nhận `now` để rải đơn qua 3 ngày gần nhất), `upsertCustomerForOrder`, `customerNameSearch`, `normalizeVnPhone`. Không tự viết chuỗi đã chuẩn hóa.
  - Bỏ qua giờ mở cửa và giới hạn tần suất của `createOrder`, vì đây là dữ liệu mẫu, không phải khách đặt.
  - Dùng món trong menu mẫu của `seedCatalog`; chưa có menu thì tạo menu mẫu trước.
  - **Chạy lại không nhân đôi (rev 12): cả bộ seed chạy trong một transaction.** Bước đầu tiên trong transaction: lấy advisory lock `seed-orders:{storeId}` rồi kiểm tra key `seed-order-01` (cố định, mỗi đơn một key `seed-order-01`…); đã có thì bỏ qua cả bộ và báo "Dữ liệu mẫu đã có", **trước** khi gọi `allocateOrderNumber`. Kết quả là tạo đủ cả bộ hoặc không tạo gì, không có trường hợp dừng giữa chừng còn nửa bộ; hai lần chạy cùng lúc không tạo trùng.
  - Ghi chú: rollback không làm nhảy số, vì `allocateOrderNumber` chạy trong cùng transaction nên bộ đếm cũng được hoàn lại. Kiểm tra key trước chỉ để rõ ràng và đỡ việc thừa.
- [x] **G3. Nội dung bộ mẫu** (khoảng 15 đơn, 6 khách):
  - **Tên khó:** có dấu đầy đủ ("Nguyễn Văn Hùng"), chữ `Đ` ("Trần Thị Đào"), dạng Unicode tổ hợp NFD, chữ hoa ("LÊ MINH ANH"), thừa khoảng trắng ("  Phạm   Thu  "), không có tên (đơn vãng lai).
  - **SĐT nhiều cách nhập:** `0900001234`, `+84 900 001 234`, `84900001234` → cùng một khách; khách quay lại với tên mới (tên gần nhất ghi đè).
  - **Đủ hình thức và trạng thái:** Tại bàn / Mang đi / Giao hàng; `NEW`, `PREPARING` (có vài ly đã tick, khi F đã làm), `READY`, `COMPLETED`, `CANCELLED` (có cả "Khách sửa đơn"), qua 3 ngày.
  - Có trường hợp **trùng số gọi** giữa các ngày (`0001` hôm nay và hôm qua) để thử tìm `0001` ưu tiên đơn hôm nay.
  - Nếu cửa hàng đã có mã (phần E), số đơn tự mang mã vì đi qua `allocateOrderNumber`.
- [x] **G4. Script `scripts/seed-orders.ts`** + lệnh `npm run db:seed:orders`: dùng chung chốt an toàn `assertSeedEnvironment` của `seed-catalog.ts` (chỉ `NEON_BRANCH=test|development`, cần `SEED_STORE_ID`, **không bao giờ chạy trên production**). Dữ liệu mẫu chỉ dùng SĐT dải giả `090000xxxx`, không dùng SĐT thật.
- [x] **G5. Test:**
  - Integration: chạy seed hai lần (lần lượt và cùng lúc) chỉ tạo một bộ; lỗi giữa chừng (ép bằng test seam) không để lại đơn nào; mọi đơn có `customer_name_search` bằng `customerNameSearch(customer_name)`; ba cách nhập SĐT ra đúng một khách; tìm "van hung", "dao", "le minh", đuôi SĐT "1234", `0001` ra đúng đơn.
  - Chốt an toàn: thiếu cờ hoặc `NEON_BRANCH=production` → từ chối, không ghi gì.
  - E2E có thể dùng `seedSampleOrders` thay cho việc đặt đơn qua giao diện ở các spec chỉ kiểm tra tìm kiếm.
- [x] **G6. Gate:** lint, typecheck, unit + Nuxt, integration.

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
5. **D** (e2e, gate cuối). *Đã làm (2026-12-15).*
6. **Migration `0013`: E1 + F1** (một migration chung cho E và F).
   - *Đã làm (2026-12-16).* Ghi chú khi làm: schema trong `identity.ts` (`stores.code`, `stores_org_code_uq`, `stores_code_format_check`) và `ordering.ts` (CHECK số đơn hai dạng, unique index một phần `orders_org_order_number_uq`, `order_items_order_position_uq`, bảng `order_cup_progress` với FK ghép tới `stores`, `orders`, `order_items`); `drizzle/0013_store_codes_cup_progress.sql` sinh bằng `drizzle-kit generate`, chỉ thêm khối chú thích đầu file; test `tests/integration/store-code-cup-schema.test.ts`.
7. **Server mã cửa hàng: E2, E4, E5.**
   - *Đã làm (2026-12-16).* Ghi chú khi làm: `shared/store-code.ts` (`STORE_CODE_PATTERN`, `normalizeStoreCode`, `storeCodeSchema`); `formatOrderNumber(storeCode, orderDate, dailyNumber)`; `allocateOrderNumber` tự đọc mã với `FOR KEY SHARE`; `PATCH /api/stores/:storeId` nhận `code` (null = xóa), trùng mã → `VALIDATION_FAILED` với `details: [{ path: 'code' }]`, đã khóa → `STATUS_CONFLICT` `reason: 'STORE_CODE_LOCKED'`; `StoreDetail` thêm `code`, `codeLocked`. Onboarding **chưa** bắt buộc mã (để bước 8, cùng lúc sửa test helper). Test: `tests/unit/shared/store-code.test.ts`, `tests/integration/store-code.test.ts` (gồm tranh chấp đổi mã với đơn đang tạo), thêm ca vào `order-number`, `order-search`, `tenant-isolation`.
8. **Giao diện mã cửa hàng + test helper: E3, E6, E7, E8** (sửa test helper cùng lúc với việc bắt buộc mã ở onboarding). Kết thúc bằng gate E.
   - *Đã làm (2026-12-16).* Ghi chú khi làm: trường onboarding tên `storeCode` (cùng kiểu `storeName`/`storeSlug`), lỗi trống "Cần nhập mã cửa hàng" tách khỏi lỗi định dạng (`storeCodeSchema` chỉ báo một lỗi); `StoreSummary` (`/api/me`, chấp nhận lời mời) thêm `code`; gợi ý dưới ô ghép mã đang gõ với ngày hôm nay (`orderNumberExample`, `app/utils/store-code.ts`); trang cài đặt chỉ gửi `code` khi mã thật sự đổi (so sau chuẩn hóa), ô trống = `null`, lỗi trùng mã hiện dưới ô, gặp `STORE_CODE_LOCKED` thì tải lại để ô chuyển chỉ đọc; dòng nhắc chưa có mã hiện ở mọi tab cài đặt, có nút "Nhập mã" khi đang ở tab khác. Bộ chọn cửa hàng hiện `Q7 · Tên` (`storeLabel`), `data-testid="active-store-name"` vẫn chỉ là tên nên e2e cũ không đổi. **Xuống dòng số dài:** trình duyệt không ngắt giữa `-` và chữ số, nên thêm `AppOrderNumber` chèn `<wbr>` sau mỗi `-` (chữ không đổi), dùng ở `OrderCard`, chi tiết đơn, kết quả tìm, hai thẻ đối soát và `/o/[token]`. `recent-orders` dùng `ORDER_NUMBER_FORMAT` chung. Test helper: chỉ 4 chỗ gọi onboarding thật trong integration/API (ít hơn ước tính 19) và 4 helper/spec e2e (`owner.ts`, `flows.ts`, `onboarding.spec.ts`, `payment-webhook.spec.ts`) dùng `E2E_STORE_CODE = 'T01'`; `createStore`/`createTenant` thêm `{ code? }`. Gate E (2026-12-16): lint, typecheck sạch; unit + Nuxt 1696/1696; integration 653/653; API 453/453; hardening 73/73; e2e mobile-chrome + desktop-chrome 152 qua; e2e-hardening 15 qua, 1 bỏ qua (mobile-safari chưa chạy, máy chưa cài WebKit). Hai chỗ sửa test e2e: Nuxt UI chỉ kiểm tra lại ô khi gõ sau khi ô đã rời focus, nên lỗi "Cần nhập mã" còn đến lúc rời ô (hành vi chung của form, không đổi); `expectHitArea` cuộn công tắc vào giữa màn trước khi đo vì trang cài đặt dài thêm. Thử `0012` + `0013` trên Neon branch có dữ liệu thật để ở bước 14.
9. **Tách `transitionInTx`** từ `changeOrderStatus` (phần lõi của F3), không đổi hành vi; test hiện có phải xanh.
   - *Đã làm (2026-12-16).* Ghi chú khi làm: file mới `server/services/ordering/order-transition.ts` có `assertTransitionAllowed(order, to, role)` (luật `nextStatuses`, luôn từ chối `CANCELLED`) và `transitionInTx(tx, scope, { orderId, from, fulfillmentType, to, actorUserId, actorRole })` (kiểm luật, `transitionOrder` có điều kiện `WHERE status = from`, hụt thì `STATUS_CONFLICT` kèm trạng thái mới nhất, ghi `STATUS_CHANGED`). Chữ ký thêm `fulfillmentType` và `actorRole` vì `nextStatuses` cần cả hai. `changeOrderStatus` vẫn gọi `assertTransitionAllowed` trước phần kiểm thu tiền để giữ nguyên thứ tự lỗi (`TRANSITION_NOT_ALLOWED` trước `COLLECT_CASH_NOT_COMPLETING`), rồi gọi `transitionInTx` (kiểm luật lần nữa, hàm thuần). Test `tests/integration/order-transition.test.ts`: ghi sự kiện kèm người làm, hai bước trong một transaction (đơn 1 ly), từ chối chuyển sai luật, `STATUS_CONFLICT` khi đơn đã đổi, không với tới đơn cửa hàng khác, rollback theo transaction của người gọi.
10. **Server tick ly: F2, F3, F4.**
   - *Đã làm (2026-12-16).* Ghi chú khi làm: `expandCups`, `cupCode`, `fullCupCode` trong `shared/order-number.ts`; `ALL_CUPS_DONE_STATUSES` (READY/DELIVERING/COMPLETED) và `CUP_TICK_STATUSES` (NEW/PREPARING) trong `shared/order-flow.ts`; `attachCups` (`server/services/ordering/cups.ts`) gắn ly vào DTO bảng đơn, chi tiết đơn và kết quả tìm (`items[].position`, `items[].cups`, `cupsDone`, `cupsTotal`), chỉ đọc `order_cup_progress` cho đơn chưa READY. Route `PATCH /api/stores/:storeId/orders/:orderId/cups/:cupNo` (`requireStoreStaff`, `no-store`), `cupNo` sai dạng (`0`, `01`, `abc`, quá 4 chữ số) → 404 như id hỏng; service `cup-progress.ts` khóa dòng đơn `FOR UPDATE`, trả `CupTickResult` (trạng thái đơn + tiến độ). Kiểm `cupNo` (NOT_FOUND) trước trạng thái (STATUS_CONFLICT). **Thứ tự sự kiện:** `insertOrderEvent` ghi `created_at = clock_timestamp()` thay cho `now()` (giờ bắt đầu transaction), để hai sự kiện của đơn 1 ly hiện đúng thứ tự trên dòng thời gian; áp cho mọi sự kiện. Fixture Nuxt dùng `withCups` (`tests/support/board-fixtures.ts`); tenant-matrix thêm `cupNo: '1'`. Dòng thời gian chi tiết đơn đã có nhãn "Xong ly 3" / "Bỏ đánh dấu xong ly 3" (`describeEvent`); giao diện tick là bước 11.
11. **Giao diện tick ly: F5, F6.**
   - *Đã làm (2026-12-17).* Ghi chú khi làm: ô tick là `<button role="checkbox">` (≥ 44px), dòng một ly thì cả dòng là ô; ly xong có dấu ✓ và gạch ngang, nền xanh; tên đọc qua `cupAriaLabel` ("Ly 0042-3, Trà vải, chưa xong"). Tiến độ "3/5 ly xong" cạnh số gọi (`cupProgressLabel`). `kitchenActions` đổi nhãn nút sang **"Xong cả đơn"** khi còn ly chưa tick, áp cho cả đơn `NEW` (trước là "Xong luôn") và `PREPARING` (trước là "Đã xong"); trang Đơn hàng và chi tiết đơn giữ nhãn cũ. `aggregateItems` trừ ly đã xong, dòng xong hết thì bỏ. **Cập nhật lạc quan** trong `useOrderBoard.tickCup` (`applyCupDone` đếm lại tiến độ từ chính danh sách ly, không lấy số của server vì có thể còn ly khác đang chờ); lỗi thì trả ô về và toast như Phase 1; tick ly cuối → thẻ rời màn bếp kèm toast "Đơn 0042 đã xong". **Chạm sau cùng thắng:** chạm lại ô đang chờ server (tick nhầm rồi bỏ ngay) đổi ô ngay và được gửi khi lần trước có phản hồi; các lần chạm ở giữa gộp lại; lần đầu lỗi thì bỏ lần đang xếp hàng. Trong lúc có ly đang chờ, nút cả đơn tạm khóa. **Không nháy thẻ:** tick ly đầu của đơn `NEW` giữ thẻ tại chỗ (đổi trạng thái tại chỗ), `useKitchenQueue` gửi tick và "Xong cả đơn" qua bảng đang giữ thẻ (ưu tiên bảng "đang làm") và làm mới bảng "đang làm" **trước** bảng "mới" (cả khi polling), nên đơn vừa nhận làm không biến mất rồi hiện lại làm xô các thẻ dưới tay bếp. F6: `OrderCard` đơn `PREPARING` hiện "3/5 ly xong"; chi tiết đơn liệt kê từng ly theo mã `0042-1` với ✓ hoặc vòng nét đứt (kèm chữ ẩn "đã xong"/"chưa xong"), không liệt kê cho đơn chờ chuyển khoản/đã hủy. Test: unit (`aggregateItems` trừ ly xong, nhãn, `applyCupDone`), Nuxt (thẻ bếp, `useKitchenQueue` gồm chạm sau cùng thắng và lỗi, trang bếp tick tới hết, `OrderCard`, chi tiết đơn), `fakeBoardServer` hiểu tick ly; e2e `kitchen.spec.ts` thêm tick từng ly ở 360px và 1024px (tick đầu sang "Đang làm" và màn gọi số, tải lại vẫn còn, bỏ tick, tick ly cuối → tab "Sẵn sàng" và "Mời nhận món") và "Xong cả đơn" khi còn ly chưa tick (chi tiết đơn có mã ly và dòng "Xong ly 1").
12. **In tem: F7, F8 (gồm in lại tem, `useAutoPrint`, sửa lỗi tự in phiếu bếp), F9, F10.** Kết thúc bằng gate F.
   - *Đã làm (2026-12-17).* Ghi chú khi làm: `shared/cup-labels.ts` (`buildCupLabels`, `cupLabelToText`, `encodeCupLabelsEscPos`; tùy chọn và ghi chú thụt lề sau khi ngắt dòng vì `wrap` bỏ khoảng trắng đầu); `cupLabelsHtml`/`printHtmlViaBrowser` trong `app/utils/print-ticket.ts` (mỗi tem một `section`, ngắt trang sau mọi tem trừ tem cuối). `usePrinter` thêm `printLabels`, "Tự in tem khi bắt đầu làm" (`zeno:printer-autolabels`) và "Cắt giấy giữa các tem" (`zeno:printer-label-cut`, chỉ hiện khi in Bluetooth); nút "Máy in" có thêm ở màn bếp. Thẻ bếp có "In tem" / "In lại tem" đặt giữa ô tick và nút cả đơn; chi tiết đơn có hai nút này cho mọi trạng thái trừ chờ chuyển khoản/đã hủy. Bảng in lại `AppCupReprintSheet` dùng `ZSheet` (sheet từ dưới lên, cùng loại các bảng khác của app) thay cho `ZModal` (app chưa có); món chọn một phần hiện `aria-checked="mixed"`; chưa chọn gì thì nút ghi "Chọn tem để in lại" và tắt. **In tay "In tem" ghi đơn vào danh sách đã in** để tự in tem không in thêm khi đơn bắt đầu làm (in lại thì không). **Server:** `BoardResponse.preparingOrderIds` (đơn đang làm, tối đa 100, không phụ thuộc tab) để tự in tem thấy đơn vừa bắt đầu làm dù đang mở tab nào. `useAutoPrint` (màn bếp và trang Đơn hàng): khóa Web Locks theo cửa hàng `zeno-autoprint:<storeId>`, danh sách đã in ở `localStorage` (`app/utils/auto-print.ts`, 24 giờ), in lần lượt, đơn không có trên màn thì tải theo ID (sửa lỗi Tier 1), in lỗi thì toast. Màn bếp nay cũng tự in phiếu bếp nếu máy bật. **Giới hạn:** đơn đi thẳng từ "Mới" sang "Sẵn sàng" (đơn 1 ly tick luôn, hoặc "Xong cả đơn" khi chưa bắt đầu) không qua "Đang làm" giữa hai lần polling nên không tự in tem; in tay được. E2E `cup-labels.spec.ts` ghi lại nội dung in (thay `print()` của iframe) để đếm tem. Gate F: lint, typecheck sạch; unit + Nuxt 1779; integration 681; API 473; hardening 74; e2e 154 (mobile-chrome + desktop-chrome, 3 test đăng ký chạy lại vì Neon Auth qua mạng); e2e-hardening 15. DB-backed chạy trên Postgres 18.7 cục bộ vì Neon qua proxy quá chậm hôm đó; cần chạy lại trên Neon ở bước 14.
13. **Dữ liệu mẫu: G1–G6.** Có thể đưa lên ngay sau bước 8 nếu cần dữ liệu thử tìm kiếm (bỏ phần ly đã tick).
   - *Đã làm (2026-12-17).* Ghi chú khi làm: `server/services/ordering/seed-orders.ts` (`seedSampleOrders`, `SAMPLE_ORDERS`, `seedOrderKey`). Cột `idempotency_key` là `uuid` nên khóa `seed-order-01`… được đổi thành UUID cố định (băm SHA-256 của tên khóa); có khóa của đơn 1 là coi như đã có cả bộ. 15 đơn, 6 khách, 3 ngày: đủ `NEW` 2, `PREPARING` 2 (một đơn đã tick ly 1 và 3, 2/3), `READY`, `DELIVERING`, `COMPLETED` 7 (đã thu tiền mặt, có dòng `order_payments`), `CANCELLED` 2 (bếp hủy "Hết nguyên liệu", khách hủy để sửa đơn rồi đặt lại); `0001` có ở cả 3 ngày. Thanh toán luôn là trả khi nhận (đơn chuyển khoản cần tài khoản nhận tiền, không đưa vào mẫu). Ngày trước dùng giờ cố định; đơn hôm nay lùi vài phút so với lúc chạy, co lại nếu mới qua nửa đêm, không bước nào ở tương lai. Lịch sử đơn (`order_events`) ghi đúng các bước của luồng thật, người bấm là chủ tổ chức. Đơn giao hàng chỉ có tên khu vực và địa chỉ mẫu, không gắn khu vực thật; đơn tại bàn chỉ có nhãn bàn. `customers.first_order_at` được lùi về đơn đầu tiên. `seedCatalog` nhận `DbOrTx` để chạy trong cùng transaction. Script `npm run db:seed:orders` dùng chung chốt `assertSeedEnvironment` (cờ `ZENO_SEED_CATALOG=1`). Test: `tests/integration/seed-orders.test.ts` (8 test, gồm chạy script bị từ chối khi thiếu cờ hoặc ở production). Gate G6: lint, typecheck sạch; unit + Nuxt 1779; integration 689 (Postgres cục bộ).
14. **Chốt trước khi merge:** gate đầy đủ, thử `0012` + `0013` trên Neon branch có dữ liệu, chọn cách mở PR (Phase 1 chưa vào `develop`).
   - *Đã kiểm (2026-12-17).* **Không có dữ liệu thật để thử:** nhánh `production` mới ở `0000` (6 bảng, chưa có bảng đơn), `test` đã ở `0013`, `test-manual-transfer` có 0 đơn. Vì vậy dựng hai nhánh tạm tách từ `production` (đã xóa sau khi kiểm):
     - **A. Như lúc deploy:** `0000` → `0013` liền một lần: 6,6 s, không lỗi.
     - **B. Có dữ liệu cũ:** lên `0010`, ghi 20 005 đơn và 39 899 dòng món theo schema cũ (3 cửa hàng, 2 tổ chức, 578 SĐT, đơn sát nửa đêm giờ Việt Nam, đơn trùng giờ tạo, SĐT chưa chuẩn hóa, đơn không tên/tên toàn khoảng trắng, tên NFD/chữ hoa/`Đ`, tên nước ngoài), rồi `0012` + `0013`: 8 s. Kiểm 14 mục: 13 đạt (số đơn đúng dạng, đúng ngày giờ Việt Nam, 1..N không lủng theo cửa hàng/ngày, theo `created_at` rồi `id`, 23:59:59.999 ở ngày cũ và 00:00 sang `0001`, bộ đếm = số lớn nhất và đơn mới tiếp sau đó, một khách mỗi (tổ chức, SĐT) dù khác cửa hàng, SĐT chưa chuẩn hóa không gắn khách, tên khách = tên gần nhất không rỗng, mọi ràng buộc mới đã kiểm). **1 mục lệch:** tên có dấu ngoài tiếng Việt (`Zoë`, `François`, `Muñoz`): SQL của `0012` chỉ đổi chữ tiếng Việt nên giữ `ë/ç/ñ`, còn `customerNameSearch()` bỏ mọi dấu; tìm "zoe" sẽ không ra đơn cũ. Không sửa: chưa có đơn cũ nào (production chưa có bảng đơn), đơn mới đi qua hàm JS nên luôn đúng.
     - **Migration `0011` của nhánh chuyển khoản thủ công bị bỏ qua âm thầm** trên DB đã chạy `0013`: drizzle 0.45.4 chỉ chạy migration có `when` mới hơn migration cuối đã ghi. Đã thử thật: migrate báo xong, cột của `0011` không có. Production (ở `0000`) không bị vì chạy đủ theo thứ tự; bị ở nhánh Neon `test` và DB local. Khi gộp chuyển khoản thủ công sau Phase 2, tạo lại migration của nó thành `0014` (mới nhất) thay cho `0011`; nhánh `test-manual-transfer` khi đó phải dựng lại.
     - **Xung đột** giữa `feat/phase2-order-number` và `feat/manual-bank-transfer`: 19 file (`OrderCard.vue`, `useOrderBoard.ts`, `orders.vue`, `o/[token].vue`, `order-board.ts`, `_journal.json`, `board.ts`, `create-order.ts`, `public-view.ts`, `settings.ts`, `shared/types/order.ts` và test), như đã lường ở phần Rủi ro.
     - **Gate trên Neon (nhánh `test`):** integration 671/689; 18 lỗi đều do mạng qua proxy (14 test và 4 hook quá giờ, 2 lệnh `truncate` mất kết nối), không có lỗi assertion; cả 689 qua trên Postgres cục bộ.
     - **Cách mở PR đề xuất:** PR 1 `feat/phase1-kitchen-flow` → `develop` (4 commit); PR 2 `feat/phase2-order-number` với base `feat/phase1-kitchen-flow` (16 commit), đổi base sang `develop` sau khi PR 1 merge; chuyển khoản thủ công merge sau cùng, rebase lên Phase 2, giải 19 xung đột và đổi migration thành `0014`.

## Ngoài phạm vi (giai đoạn sau)

**Kết nối đối tác giao hàng** (GrabFood, ShopeeFood, shipper; thiết kế tạm hoãn ở file `…-delivery-partner-framework-DEFERRED.md`) · Màn gọi số công khai không cần đăng nhập (token riêng cho TV) · Web Push cho khách khi số được gọi · giờ chốt ngày tùy quán (quán mở qua nửa đêm) · tiền tố theo hình thức · nhân viên order hộ · chốt ca · gộp hai khách trùng người (đổi SĐT) · công cụ xóa/ẩn danh khách theo yêu cầu (cần trước khi quảng bá tính năng khách hàng, xem Quyết định 8).

**Từ đề xuất mã định danh CoffeeFlow (rev 8), để sau:** mã doanh nghiệp trong số đơn (Quyết định 13) · `stores.time_zone` và giờ chốt ngày (Quyết định 14) · tìm số đơn trên cả chuỗi và báo cáo gộp chi nhánh (Giai đoạn 3) · mã hóa SĐT, tra cứu bằng HMAC, phân biệt SĐT đã xác minh (cùng lúc với công cụ xóa dữ liệu khách; lưu ý HMAC làm mất tìm theo số cuối SĐT) · idempotency trả `409` khi cùng key khác nội dung (thêm `request_hash`) · bỏ dần `public_code` khỏi giao diện · UUIDv7 · SKU, mã thiết bị, mã nhân viên, nhãn người nhận cho đơn nhóm.

## Rủi ro và lưu ý

- **Tranh chấp dòng đếm/khách:** mỗi đơn giữ khóa dòng đếm của quán và dòng khách đến lúc commit. Quy mô một quán vài đơn/phút không đáng kể; kiểm bằng test đồng thời.
- **Quán mở qua nửa đêm:** đơn 00:30 lấy `0001` của ngày mới dù ca chưa hết. Chấp nhận ở V1.
- **Một SĐT, nhiều người** (gia đình, SĐT của quán/shipper): hồ sơ khách sẽ gộp. Chấp nhận; tên gần nhất ghi đè.
- **Khách đổi số:** thành khách mới (gộp thủ công để giai đoạn sau).
- **Đổi mã cửa hàng sau khi có đơn mang mã** sẽ làm số đơn đã in/đã gửi khách lệch với mã mới: vì vậy mã bị khóa từ đơn đầu tiên mang mã (E2). Đổi tên cửa hàng không ảnh hưởng mã.
- **Cửa hàng quên nhập mã** vẫn chạy với số `YYMMDD-NNNN`; số trùng giữa hai chi nhánh chưa có mã chỉ gây nhầm khi tra cứu chéo chi nhánh (Giai đoạn 3). Trang cài đặt nhắc chủ quán nhập mã (E3).
- **Tự sang "Sẵn sàng" khi tick ly cuối** có thể làm bếp lỡ tay gọi khách sớm: ô tick cần vùng chạm lớn và tách xa nút "Xong cả đơn"; bỏ tick được cho tới khi đơn `READY`. Nếu lỡ sang `READY`, nhân viên vẫn thấy đơn ở tab "Sẵn sàng" và xử lý như hiện tại.
- **Tem đi theo ly ra khỏi quán:** chỉ in số gọi, mã ly, món và số đơn; không in tên, SĐT, địa chỉ khách (Quyết định 8, 18).
- **In đúp tem/phiếu** khi mở nhiều tab hoặc bật tự in trên nhiều máy: một tab in nhờ Web Locks, danh sách đã in ở `localStorage`, nhắc chỉ bật tự in trên một máy (F8).
- **Máy in giấy cuộn không có dao cắt:** tem in liền nhau, nhân viên xé tay theo đường gạch; bật "Cắt giấy giữa các tem" chỉ khi máy có dao cắt (F8).
- **Số đơn dài hơn** (`Q7-261214-0042`): khó đọc qua điện thoại hơn, nhưng tại quầy vẫn gọi bằng số ngắn `0042`; số đầy đủ chỉ dùng tra cứu.
- **Migration backfill** là phần rủi ro nhất của plan: viết thành SQL thuần, kiểm trên bản sao dữ liệu thật (Neon branch) trước khi áp dụng lên dev/prod, và chuẩn bị đường lui (migration chỉ thêm cột/bảng nên rollback = bỏ cột/bảng mới).
- **Xung đột file với chuyển khoản thủ công:** cùng sửa `board.ts`, `public-view.ts`, `create-order.ts`, `OrderCard.vue`, `o/[token].vue`; các trường DTO chỉ cộng thêm nên chỉ là xung đột văn bản.

## Quyết định (chốt 2026-12-14; bổ sung rev 8–12 ngày 2026-12-16)

| # | Quyết định | Kết quả |
|---|---|---|
| 1 | Màn gọi số | Nhân viên đăng nhập; TV công khai để sau. |
| 2 | Định dạng | **Đổi ở rev 8 (2026-12-16, chủ quán yêu cầu mở cho nhiều chi nhánh):** đầy đủ `{MÃ_CỬA_HÀNG}-YYMMDD-NNNN` (`Q7-261214-0042`, khóa tra cứu, duy nhất trong tổ chức), số gọi `NNNN` giữ nguyên. Cửa hàng chưa nhập mã và đơn cấp trước khi có mã: `YYMMDD-NNNN` (rev 10). |
| 3 | Hình thức lên màn gọi số | **Chỉ Mang đi** (sửa rev 5: bản trước có cả Tại bàn, mâu thuẫn với thông báo Phase 1 "Nhân viên đang mang món ra bàn" làm khách tại bàn chạy ra quầy). Hiện đơn Tại bàn kèm số bàn cần cài đặt riêng của quán, để giai đoạn sau. |
| 4 | Số migration | **`0012`** = số đơn + khách (migration duy nhất của Giai đoạn 2). **Đổi 2026-12-16:** `0011` để lại cho chuyển khoản thủ công (`0011_manual_bank_transfer.sql` trên `feat/manual-bank-transfer`), để hai tính năng không đụng nhau. Xem ghi chú đổi số ở Nhật ký điều chỉnh. |
| 5 | Đọc số bằng giọng nói | Có nút, mặc định tắt. |
| 6 | Backfill đơn cũ | Có; thử trên bản sao dữ liệu trước. |
| 7 | Phạm vi khách hàng | Theo tổ chức; nhân viên một quán chỉ thấy số liệu quán đó. |
| 8 | Dữ liệu cá nhân | **Lưu trong quán, không dùng cho mục đích thương mại.** Giữ dòng thông báo ở checkout (B4); không làm tiếp thị/xuất dữ liệu ra ngoài. Chủ quán chịu trách nhiệm nội dung thông báo; nên rà lại với quy định bảo vệ dữ liệu cá nhân hiện hành trước khi mở rộng sang mục đích khác. |
| 9 | Ranh giới phase | Giai đoạn 2 như mục Goal; hồ sơ khách, sở thích, báo cáo, gợi ý là Giai đoạn 3. |
| 10 | Kết nối đối tác giao hàng (GrabFood, ShopeeFood, shipper) | **Tạm hoãn, không nằm trong Giai đoạn 2** (chủ quán yêu cầu 2026-12-14). Thiết kế đã soạn được giữ ở [2026-12-14-delivery-partner-framework-DEFERRED.md](./2026-12-14-delivery-partner-framework-DEFERRED.md). |
| 11 | Chuẩn hóa tên để tìm kiếm (`customer_name_search`) | **Chốt rev 11:** app đang phát triển, không có dữ liệu thật cũ/mới nên không cần xử lý đơn cũ. Giữ nguyên câu backfill đã có trong `0012` (không sửa migration đã chạy; trên DB trống không làm gì) và test đối chiếu `name-search-backfill.test.ts`. **Tạo bộ dữ liệu mẫu chuẩn hóa** đi qua đúng hàm của app (phần G). |
| 12 | Mã cửa hàng | **Chốt rev 10: không có mã mặc định, chủ quán tự nhập.** Mã 2–6 ký tự, chữ cái đầu, duy nhất trong tổ chức; bắt buộc khi tạo cửa hàng mới (onboarding). Cửa hàng đã có trước khi deploy để trống mã, nhập ở trang cài đặt; trước đó số đơn giữ `YYMMDD-NNNN`, số đã cấp không ghi lại. **Khóa từ đơn đầu tiên mang mã.** (Rev 8 đề xuất mặc định `CN01`, `CN02`, …, đã bỏ.) |
| 13 | Mã doanh nghiệp trong số đơn | Không (rev 8). Lý do: tra cứu luôn trong phạm vi một tổ chức; mã toàn nền tảng cần cơ chế chống trùng khi tự đăng ký và làm số đơn dài thêm. |
| 14 | Múi giờ theo cửa hàng, giờ chốt ngày | Để sau (rev 8): mọi quán ở Việt Nam; giờ chốt ngày chỉ làm khi chủ quán yêu cầu và không đổi định dạng số. |
| 15 | Migration cho mã cửa hàng | Migration riêng `0013_store_codes_cup_progress.sql` (gộp thêm trạng thái từng ly) thay vì sửa `0012`, vì DB dev/test đã chạy `0012` (Drizzle không chạy lại migration đã ghi nhận). Production chạy `0012` + `0013` trong cùng một lần deploy. |
| 16 | Luồng "Thêm chi nhánh" | **Chốt rev 11: không làm.** Chủ quán xem mỗi chi nhánh là một cửa hàng; không cần luồng thêm chi nhánh hay sao chép menu. Mã cửa hàng (phần E) vẫn giữ để số đơn phân biệt cửa hàng. (Rev 10 từng ghi "giai đoạn riêng có sao chép", đã bỏ.) |
| 17 | Đơn vị tick của bếp | **Chốt rev 10: theo từng ly.** Mỗi ly có mã `0042-3` và ô tick riêng; lưu ly đã xong ở bảng `order_cup_progress` (F1). (Rev 9 đề xuất theo dòng món, đã bỏ.) |
| 18 | Nội dung tem ly | **Chốt rev 10: không in tên khách, dùng số đơn.** Tem gồm số gọi, mã ly, `K/N`, tên món, tùy chọn, ghi chú món, nơi nhận, giờ, số đơn đầy đủ; **không** tên/SĐT/địa chỉ khách. |
| 19 | Máy in tem | **Chốt rev 10: máy in giấy cuộn đang có** (58/80 mm), qua trình duyệt và Bluetooth ESC/POS; cắt giấy giữa các tem là tùy chọn. Không làm khổ tem dán 40×30/50×30 và TSPL. |
| 20 | Tick ly đầu tiên của đơn mới | Đơn tự sang `PREPARING` (không cần bấm "Bắt đầu làm" trước). Tick ly cuối → `READY`; đơn 1 ly ghi hai sự kiện. Bỏ tick về `0/N` giữ `PREPARING`, không lùi về `NEW` (rev 12). |

## Nhật ký điều chỉnh

**Rev 13 (2026-12-16): in lại tem.** Theo yêu cầu chủ quán: "bấm in lại nếu bếp lỡ làm rách tem, in cho từng món hoặc in tất cả". Thêm vào F8: nút "In lại tem" trên thẻ bếp và chi tiết đơn, bảng chọn ba mức (tất cả, theo món, theo ly), dòng "In lại HH:mm" trên tem, không bị chống in đúp chặn, không cần thay đổi DB hay API. Thêm test ở F9.

**Rev 12 (2026-12-16): lưu ý kỹ thuật trước khi làm E, F, G.** Nguồn: `~/Downloads/l_u_k_thu_t_tri_n_khai_e_f_g_plan_rev_11.md`, đã đối chiếu với code.
- **Test helper (E7):** helper dùng chung ghi thẳng DB nên không vỡ; sửa các test gọi API onboarding và helper e2e, dùng mã cố định thay vì ngẫu nhiên. Sửa lỗi plan: cửa hàng e2e tạo qua onboarding sẽ có mã.
- **Sắp xếp ly (F2):** truy vấn hiện có đã `ORDER BY position`; thêm yêu cầu `expandCups` tự sắp theo `position`.
- **Sự kiện trạng thái (F3):** tách lõi `transitionInTx` dùng chung với `changeOrderStatus`; đơn 1 ly ghi hai sự kiện (sửa ý "luôn từ `PREPARING`" của tài liệu nguồn); bỏ tick về `0/N` giữ `PREPARING`; thêm test tranh chấp với khách hủy.
- **Chống in đúp (F8):** Web Locks + `localStorage` thay cho `sessionStorage` (mỗi tab có `sessionStorage` riêng nên không chống được); tự in đặt ở composable dùng chung chạy được trên màn bếp, không dựa vào tab đang mở; sửa luôn lỗi có sẵn: tự in phiếu bếp bỏ sót đơn mới khi không ở tab "Mới".
- **Tìm số đơn không mã (E5):** xác nhận code hiện so cả chuỗi; ghi rõ cách đổi sang khớp `(store_id, order_date, daily_number)` và xử lý ngày không hợp lệ.
- **Seed (G2):** cả bộ trong một transaction, có advisory lock, kiểm key trước khi cấp số. Ghi chú: rollback không làm nhảy số (khác nhận định của tài liệu nguồn).

**Rev 11 (2026-12-16): chốt Quyết định 11 và 16.**
- **11:** không có dữ liệu thật nên không cần xử lý đơn cũ. Giữ backfill trong `0012` như hiện tại. Thêm phần G: service + script tạo dữ liệu mẫu chuẩn hóa (tên có dấu/NFD/Đ/hoa/thừa khoảng trắng, SĐT nhiều cách nhập), chỉ chạy trên branch test/development.
- **16:** bỏ mục "Giai đoạn riêng: Thêm chi nhánh". Mỗi chi nhánh là một cửa hàng; sửa E3 và Quyết định 12 cho khớp.

**Rev 10 (2026-12-16): chốt Quyết định 12, 16–19.**
- **12:** bỏ mã mặc định `CN01`. Chủ quán tự nhập; `stores.code` cho phép `NULL`; không ghi lại số đơn cũ; CHECK nhận cả hai dạng; unique toàn tổ chức chỉ cho số có mã; khóa `FOR SHARE`/`FOR UPDATE` giữa cấp số và đổi mã (E1–E7).
- **16:** "Thêm chi nhánh" là giai đoạn riêng có sao chép (mục mới).
- **17:** tick theo từng ly. "Mã món `NNNN-L`" đổi thành "mã ly `NNNN-K`"; thay cột `order_items.done_at` bằng bảng `order_cup_progress`, không backfill; route đổi thành `/cups/:cupNo`; migration đổi tên `0013_store_codes_cup_progress.sql` (F1–F9).
- **18:** tem không in tên khách, thêm số đơn đầy đủ (F7).
- **19:** in tem trên máy in giấy cuộn đang có; bỏ khổ 40×30/50×30 và TSPL (F8).

**Rev 9 (2026-12-16): mã từng món, tem ly, bếp tick từng món.** Theo yêu cầu chủ quán: "thêm mã cho từng món của đơn, mã đó dùng để in tem luôn, trạng thái bếp có thể tick done từng món hoặc tick done cho cả đơn để phục vụ biết để đưa đơn cho khách". Thêm phần F, dòng "Mã món" và "Tem ly" ở Định dạng số đơn, Quyết định 17–20, Rủi ro; gộp migration với phần E thành `0013_store_codes_item_progress.sql`. Hiện trạng trước rev 9: `order_items` chỉ có `id` UUID và `position`; bếp chỉ chuyển trạng thái cả đơn; phiếu in một phiếu cho cả đơn; không có tem.

**Rev 8 (2026-12-16): mở cho nhiều chi nhánh.** Nguồn: `~/Downloads/CoffeeFlow_MultiStore_Identifier_Design.md`, đã đối chiếu với code.
- **Áp dụng:** mã cửa hàng trong số đơn (Goal, Định dạng, Architecture, phần E mới, Quyết định 2, 12, 15, Rủi ro).
- **Đã đáp ứng sẵn, không cần làm:** UUID làm khóa chính; bộ đếm theo (cửa hàng, ngày) cấp trong transaction; `UNIQUE (store, ngày, số)` và `UNIQUE (store, order_number)`; tối thiểu 4 chữ số, không trần; một số đơn duy nhất, số gọi suy ra từ cùng bộ đếm; không tự hoàn tất đơn READY; FK ghép org/store; push sau khi commit; khách theo tổ chức, SĐT không bắt buộc, đơn vãng lai; mã thanh toán ngẫu nhiên riêng từng lần thanh toán; tracking token 32 byte lưu hash, có rate limit; snapshot tên/giá món; kiểm tra quyền theo cửa hàng.
- **Không áp dụng / để sau:** mã doanh nghiệp (Quyết định 13), múi giờ và giờ chốt ngày (Quyết định 14), các mục còn lại ghi ở "Ngoài phạm vi". Đề xuất viết cho stack ASP.NET/React/SignalR nên chỉ lấy nguyên tắc và cấu trúc dữ liệu.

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

**Tạm hoãn (rev 6, theo yêu cầu 2026-12-14):** toàn bộ khung kết nối đối tác giao hàng (cũ là phần E, kèm Quyết định 10–13) đã **gỡ khỏi plan này** và chuyển sang `2026-12-14-delivery-partner-framework-DEFERRED.md`. Hai lỗi 3.1 (`verifyWebhook` của stub) và 3.2 (vòng đời PII của sự kiện thô) vì thế không còn thuộc Giai đoạn 2; cả hai đã được sửa sẵn trong file hoãn. Mục lục các phần còn lại: A, B, C, D (Test). Migration Giai đoạn 2 khi đó chỉ còn một (`0011`, sau đổi thành `0012`; rev 8 thêm `0013`).

**Sửa sau review nhánh gộp phase 1 + 2 (2026-12-23):**
- **Giới hạn đơn mỗi bàn/SĐT.**
  - Không đếm đơn đã xong (READY/DELIVERING) mà đã thu tiền. Nhờ vậy bàn vừa "Thu cả bàn" mà chưa "Hoàn tất" vẫn gọi món tiếp được ngay.
  - Chỉ đếm đơn đặt trong 12 giờ qua (`ACTIVE_ORDER_MAX_AGE_MS`).
- **Màn gọi số.**
  - Lấy đơn của hôm nay, cộng đơn đặt trong 4 giờ qua (đơn đặt trước nửa đêm), xếp theo giờ đặt.
  - Không dùng cửa sổ dài hơn, để số hôm qua bị bỏ quên không trùng với số cùng giá trị của hôm nay.
  - Mỗi cột là một container riêng; số thẻ một hàng dùng `auto-fill` theo bề ngang cột. Trước đây số tràn khỏi thẻ, kể cả ở 360px.
- **TV bảng món.** Chỉ đơn trong 12 giờ qua, mới nhất trước. Đơn xong chỉ hiện 15 phút sau lúc xong.
- **TV bếp mở bằng link.**
  - Lấy 60 đơn mới nhất mỗi nhóm rồi xếp cũ nhất trước.
  - Trả `KitchenDisplayOrder`, chỉ gồm các trường TV hiện: không tiền, thanh toán, phường/khu giao, mã tra cứu hay số đơn đầy đủ.
- **Danh sách ID.**
  - `newOrderIds` / `preparingOrderIds` / `readyOrderIds` (mới) chỉ lấy đơn trong 12 giờ, mới nhất trước.
  - `readyOrderIds` xếp theo `updated_at`, nên đơn đặt từ trước mà vừa xong vẫn có mặt.
- **Bỏ giới hạn "không tự in tem" ở F.** Đơn lần polling trước còn là đơn mới mà lần này đã ở `readyOrderIds` thì tự in tem.
- **Còn mở.** Màn bếp tablet tải 30 đơn cũ nhất mỗi cột (thiết kế phase 1). Quán tồn hơn 30 đơn xong chưa "Hoàn tất" thì đơn vừa xong không hiện ở cột "Xong". Chưa đổi, chờ chốt UX.
