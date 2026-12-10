# Chuyển khoản xác nhận tay (không cần SePay) — Design

Ngày: 2026-12-10 · Trạng thái: chờ duyệt spec

## Mục tiêu

Quán chưa có hoặc không muốn dùng SePay vẫn nhận được chuyển khoản. Khách thấy QR VietQR theo đơn (đúng số tiền, nội dung `ZO…`); chủ quán hoặc nhân viên được chủ quán cấp quyền xác nhận "Đã nhận tiền" sau khi thấy tiền trong app ngân hàng. SePay trở thành phần nâng cấp tuỳ chọn để tự động xác nhận.

Tiêu chí thành công:

- Chủ quán bật được chuyển khoản chỉ bằng bước kiểm tra tài khoản hiện có (không thêm thao tác).
- Đơn chuyển khoản thủ công chỉ vào bếp sau khi người có quyền xác nhận.
- Không có đơn nào bị hệ thống tự huỷ khi chưa biết tiền đã về hay chưa.
- Không ghi nhận tiền hai lần khi có xác nhận tay và webhook SePay cùng lúc.

## Quyết định đã chốt

| # | Quyết định |
|---|---|
| 1 | Đơn chờ xác nhận tiền rồi mới vào bếp (`AWAITING_PAYMENT` → `NEW`). |
| 2 | Chủ quán luôn được xác nhận; nhân viên chỉ khi chủ quán bật quyền cho từng người (mặc định tắt). |
| 3 | Không tự huỷ đơn thủ công; quá 15 phút gắn nhãn "Quá hạn", đẩy lên đầu, có nút huỷ nhanh; thông báo đẩy cho người có quyền. |
| 4 | Dùng lại phương thức `BANK_QR`, `payment_attempts`, QR theo đơn; không thêm phương thức thanh toán mới. |
| 5 | Xác nhận tài khoản (quét QR kiểm tra → "Đúng tên, xác nhận") tự bật chế độ thủ công; công tắc chỉ để tắt. |
| 6 | Không lưu chế độ trên đơn; tính lúc đọc từ trạng thái hiện tại của quán. |
| 7 | Khách có nút "Tôi đã chuyển khoản" để báo quán (chỉ báo, không đổi trạng thái thanh toán). |
| — | Không làm: tải ảnh QR tĩnh, nút xác nhận trên thông báo đẩy, bỏ hộp xác nhận. |

## Dữ liệu

Một migration bổ sung (`0011_manual_bank_transfer.sql`), chỉ thêm cột:

- `stores.manual_transfer_enabled boolean not null default false` — cửa hàng hiện có giữ tắt; tự đặt `true` khi chủ quán xác nhận QR tài khoản.
- `store_members.can_confirm_transfers boolean not null default false`.
- `orders.transfer_reported_at timestamptz null` — lần đầu khách bấm "Tôi đã chuyển khoản".

## Chế độ chuyển khoản của cửa hàng

`findBankQrReceiver` (server/services/payments/attempts.ts) trả thêm `verification: 'AUTO' | 'MANUAL'`:

- `AUTO`: tài khoản active, đã `qrCheckedAt` + `verifiedAt`, liên kết SePay `live` + `ACTIVE` (điều kiện hiện tại; được ưu tiên).
- `MANUAL`: không có SePay đang chạy, tài khoản active đã `qrCheckedAt`, và `stores.manual_transfer_enabled = true`.
- Không thoả: `null` → `bankQrEnabled: false`, đặt đơn chuyển khoản trả `PAYMENT_METHOD_UNAVAILABLE` như hiện tại.

Một hàm dùng chung `storeTransferMode(db, scope)` trả `'AUTO' | 'MANUAL' | null` cho thực đơn, trang đơn của khách, bảng đơn và API xác nhận.

Một đơn được coi là **chờ xác nhận tay** khi: `payment_method = 'BANK_QR'`, `status = 'AWAITING_PAYMENT'`, `payment_status = 'PENDING'`, và cửa hàng hiện **không** ở chế độ `AUTO`. (Tắt công tắc khi còn đơn chờ vẫn xác nhận được các đơn đó; bật SePay thì đơn chờ tự khớp qua mã `ZO…`.)

## Luồng

1. **Bật:** `confirmAccountQr` đặt `stores.manual_transfer_enabled = true` trong cùng transaction. Công tắc trong thẻ "Tài khoản nhận tiền" bật/tắt qua `PATCH /api/stores/:storeId` hiện có (owner-only, `updateStoreInputSchema` thêm `manualTransferEnabled`); bật chỉ hợp lệ khi tài khoản active đã `qrCheckedAt` (ngược lại `VALIDATION_FAILED`).
2. **Khách đặt đơn:** không đổi (đơn `AWAITING_PAYMENT`/`PENDING`, attempt 15 phút, tạo lại được). Trang đơn của khách ở chế độ thủ công hiện "Quán sẽ xác nhận khi nhận được tiền" và nút "Tôi đã chuyển khoản".
3. **Thông báo:** tạo đơn ở chế độ `MANUAL` gửi push "Đơn #ABC chờ xác nhận chuyển khoản · 70.000đ" tới chủ quán và nhân viên `ACTIVE` có `can_confirm_transfers`. Best-effort như `notifyNewOrder`.
4. **Khách báo đã chuyển:** `POST /api/public/orders/:token/transfer-reported` (guest token). Chỉ nhận khi đơn đang chờ xác nhận tay; đặt `transfer_reported_at` nếu đang null rồi push lần nữa; gọi lại idempotent (200, không push lại). Rate limit chung khoá `repay:${orderId}` (10/10 phút).
5. **Xác nhận:** `POST /api/stores/:storeId/orders/:orderId/confirm-transfer` body `{ expectedPaymentStatus: 'PENDING' }`. Trong `lockOrgPayments` + `lockOrderGraph`: kiểm tra quyền, đơn đang chờ xác nhận tay, rồi `confirmOrderPayment({ method: 'BANK_MANUAL', eventType: 'PAYMENT_MANUAL_BANK', actorUserId, note: null, late: !attempts.some(PENDING) })` → `NEW`/`PAID`. Sau commit gọi `notifyNewOrder` (bếp nhận như đơn COD).
6. **Huỷ:** luật hiện có (`canCancel`): chủ quán và nhân viên đều huỷ được đơn `PENDING`.
7. **Tự huỷ:** không đổi code. `cancelOrderIfStillUnpaid` đòi checkpoint đối soát SePay nên tự loại đơn thủ công.

## Phân quyền

`canConfirmTransfer(ctx)`: `OWNER` của store, hoặc `STAFF` `ACTIVE` có `can_confirm_transfers = true`. Kiểm tra trên server ở mỗi request; giao diện chỉ ẩn/hiện nút.

Quản lý quyền: mở rộng `PATCH /api/stores/:storeId/team/:userId` (owner-only, đang dùng cho `status`) nhận thêm `canConfirmTransfers: boolean`; `listTeam` trả thêm trường này. Thao tác `BANK_MANUAL` hiện có của trang đối soát (owner-only, bắt buộc ghi chú) giữ nguyên.

## Giao diện

- **Cài đặt → Thanh toán:** công tắc "Nhận chuyển khoản, tôi tự xác nhận" trong thẻ tài khoản (hiện sau khi đã xác nhận QR). Thẻ SePay đổi tiêu đề "Tự động xác nhận (SePay, tuỳ chọn)". Dải trạng thái: "Đang nhận chuyển khoản · tự động" / "· xác nhận tay" / "Chưa bật chuyển khoản".
- **Nhân viên (`/app/team`):** công tắc "Được xác nhận chuyển khoản" cho mỗi nhân viên (chỉ chủ quán thấy).
- **Bảng đơn, tab "Chờ thanh toán":** thẻ đơn chờ xác nhận tay có nhãn "Chờ xác nhận chuyển khoản", số tiền, mã `ZO…`; nhãn "Khách báo đã chuyển" khi có `transfer_reported_at`; nhãn đỏ "Quá hạn · N phút" khi chờ > 15 phút. Sắp xếp: khách đã báo trước, rồi quá hạn, rồi mới nhất. Nút "Đã nhận tiền" (chỉ người có quyền) mở hộp xác nhận "Đã thấy 70.000đ, nội dung ZO… trong app ngân hàng?". Lịch sử đơn: "Xác nhận chuyển khoản bởi {tên} · {giờ}".
- **Trang đơn của khách:** dòng chú thích chế độ thủ công và nút "Tôi đã chuyển khoản" → sau khi bấm hiện "Đã báo quán, vui lòng chờ xác nhận".

Board DTO bổ sung cho đơn chuyển khoản đang chờ: `transferPending: { manual: boolean, reportedAt: string | null, paymentCode: string | null }`, và `canConfirmTransfers` cho người xem.

## Xử lý lỗi

| Tình huống | Kết quả |
|---|---|
| Bấm hai lần / hai người / webhook về cùng lúc | Khoá đơn + `expectedPaymentStatus`; người sau nhận `STATUS_CONFLICT` "Trạng thái thanh toán đã thay đổi", UI tải lại. |
| Webhook SePay về sau khi đã xác nhận tay | Logic khớp hiện có đưa giao dịch vào hàng xem xét; không ghi tiền hai lần. |
| Nhân viên không có/vừa bị tắt quyền | 403 "Bạn chưa được cấp quyền xác nhận chuyển khoản". |
| Đơn đã huỷ/đã trả/cửa hàng đang `AUTO` | `STATUS_CONFLICT`, không ghi gì. |
| Khách báo đã chuyển khi đơn không chờ xác nhận tay | `STATUS_CONFLICT`; vượt giới hạn → `RATE_LIMITED`. |
| Push lỗi | Log, không ảnh hưởng đơn. |
| Đơn 0đ | Vẫn chặn chuyển khoản. |

## Kiểm thử

- **Unit:** `storeTransferMode` (AUTO/MANUAL/null), `canConfirmTransfer` (owner, staff có/không quyền, staff DISABLED), nhãn/sắp xếp quá hạn.
- **Integration (DB):** tạo đơn ở chế độ MANUAL; xác nhận → NEW/PAID + `BANK_MANUAL` + event có actor; hai xác nhận đồng thời chỉ một thắng; webhook sau xác nhận tay → review, không trùng tiền; `cancelStaleAwaitingOrders` bỏ qua đơn thủ công; `transfer-reported` idempotent; `confirmAccountQr` bật `manual_transfer_enabled`; tắt công tắc vẫn xác nhận được đơn đang chờ.
- **API:** ma trận quyền `confirm-transfer` (owner, staff có/không quyền, store khác, org khác); `PATCH team` với `canConfirmTransfers` (owner-only); `transfer-reported` (token đúng/sai, rate limit).
- **Nuxt component:** công tắc thanh toán, công tắc nhân viên, thẻ đơn (nút theo quyền, nhãn quá hạn/khách báo), trang đơn của khách.
- **E2E:** chủ quán xác nhận tài khoản → khách đặt đơn chuyển khoản, bấm "Tôi đã chuyển khoản" → nhân viên được cấp quyền bấm "Đã nhận tiền" → đơn vào tab "Mới".

## Ngoài phạm vi

Ảnh QR tĩnh tải lên; nút hành động trên thông báo đẩy; tự huỷ đơn thủ công; cài đặt mốc quá hạn (cố định 15 phút); đổi luồng SePay hiện có.
