# Khu vực giao hàng theo Phường/Xã — Thiết kế

Ngày: 2026-12-09. Phạm vi và phương án đã được người dùng duyệt trong hội thoại; bản spec này chờ bước review văn bản trước khi lập plan triển khai.

## Mục tiêu và phạm vi

Hiện tại owner gõ tay tên khu vực giao và phí ([delivery-zones.ts](../../../server/services/catalog/delivery-zones.ts)). Tên không chuẩn, dễ trùng, khách khó biết mình thuộc khu vực nào. Mục tiêu: owner chọn **nhiều Phường/Xã từ danh sách hành chính mới nhất** vào một khu vực với **một mức phí chung**; khách chọn **Phường/Xã của mình**, phí tự hiện, rồi nhập địa chỉ chi tiết như cũ.

Thành công khi: (1) owner dựng được khu vực mà không gõ tên hành chính; (2) một phường không thể thuộc hai khu vực của cùng quán; (3) khách chọn đúng phường và thấy đúng phí; (4) khu vực cũ gõ tay vẫn hoạt động; (5) đơn cũ không đổi khi dữ liệu hành chính thay đổi.

**Ngoài phạm vi:** kiểm tra địa chỉ gõ tay có nằm trong phường đã chọn (cần geocoding), bản đồ, GPS, tính phí theo quãng đường, bán kính. Đây vẫn là ngoài phạm vi V1 theo [kế hoạch V1](../../ZENO_MINI_ORDER_V1_IMPLEMENTATION_PLAN.md). Quán tự đối chiếu địa chỉ khi nhận đơn như hiện nay.

## Dữ liệu hành chính

Cấu trúc hành chính hiện hành chỉ có hai cấp: tỉnh/thành và phường/xã (sau sáp nhập 07/2025). Dữ liệu cũ ba cấp có quận/huyện không dùng được.

- Dùng **bản chụp tĩnh** lưu trong repo, không gọi API ngoài lúc chạy. Nguồn: danh mục hành chính của Tổng cục Thống kê; bản sao đề xuất là `provinces.open-api.vn` API v2 (sau sáp nhập).
- Một file `shared/vn-admin/wards.json` chứa 34 tỉnh/thành, mỗi tỉnh kèm danh sách phường/xã `{ code, name }` (tên đã gồm tiền tố Phường/Xã/Đặc khu). Server cần toàn bộ dữ liệu để kiểm mã phường nên không tách file theo tỉnh. Chỉ trang cài đặt của chủ quán import file này; trang khách nhận tên phường qua API công khai nên không tải dữ liệu hành chính.
- Mã phường duy nhất trên toàn quốc, nên không cần lưu mã tỉnh trong zone.
- Script `scripts/` nạp lại dữ liệu từ nguồn; ngày nạp và nguồn ghi trong file chỉ mục.
- **Phải làm trước khi commit dữ liệu:** kiểm tra giấy phép của nguồn bản sao và đối chiếu số tỉnh/phường với nguồn chính thức. `dvhcvn` (GPL-3.0, dữ liệu 03/2025 ba cấp) không dùng.

## Mô hình dữ liệu

Giữ `delivery_zones` (tên, phí, active, position). Thêm bảng:

`delivery_zone_wards`: `id`, `org_id`, `store_id`, `zone_id`, `ward_code`, `ward_name`, timestamps.
- Composite FK `(store_id, zone_id)` tới `delivery_zones(store_id, id)` với `ON DELETE CASCADE`; composite FK `(org_id, store_id)` tới store, như các bảng catalog khác.
- `UNIQUE (store_id, ward_code)`: một phường chỉ thuộc một khu vực của cùng quán.
- `ward_name` là bản chụp tên lúc chọn, để hiển thị không phụ thuộc dữ liệu hành chính sau này.

Thêm vào `orders` hai cột nullable `delivery_ward_code`, `delivery_ward_name` (bản chụp lúc đặt). `delivery_zone_name` và `delivery_fee_vnd` giữ nguyên.

Migration `0010_delivery_zone_wards.sql` theo quy ước drizzle hiện có; không đụng dữ liệu cũ.

## API

Owner (staff đọc, owner ghi, như hiện nay):
- `POST/PATCH /api/stores/:id/delivery-zones` nhận thêm `wardCodes?: string[]` (tối đa 200). Server tra `ward_name` từ dữ liệu hành chính; mã không tồn tại trả 400. `PATCH` với `wardCodes` thay toàn bộ tập phường của zone trong một transaction. Phường đã thuộc zone khác của quán trả 409 kèm tên zone đang giữ.
- `name` trở thành tùy chọn khi có `wardCodes`: nếu bỏ trống, tên sinh từ phường (tối đa 3 tên, sau đó "… +N"), cắt theo giới hạn 60 ký tự hiện có. Khi không có `wardCodes`, `name` vẫn bắt buộc như cũ.
- `GET` zones trả thêm `wards: { code, name }[]` trong `DeliveryZoneDTO`.

Công khai:
- `GET /api/public/stores/:slug/fulfillment` trả mỗi zone active kèm `wards: { code, name }[]`; zone cũ không có phường trả mảng rỗng. Vẫn `no-store`.

Đặt đơn:
- Body checkout giữ `deliveryZoneId`, thêm `deliveryWardCode` tùy chọn. Khi zone có phường, bắt buộc có `deliveryWardCode` và server kiểm nó thuộc đúng zone đó và zone đang active; sai trả `INVALID_ZONE`. Khi zone không có phường (zone cũ), `deliveryWardCode` bị bỏ qua.
- Server lưu `delivery_ward_code` và `delivery_ward_name` lên đơn. Phí tính phía server từ zone như hiện tại; client không gửi phí.

## Giao diện chủ quán

Trong [FulfillmentTab.vue](../../../app/components/settings/FulfillmentTab.vue), form thêm khu vực thay ô "Tên khu vực" gõ tay bằng:
1. Chọn tỉnh/thành (nhớ lựa chọn gần nhất).
2. Chọn nhiều Phường/Xã, có tìm kiếm không dấu. Phường đã thuộc zone khác bị vô hiệu hóa và ghi tên zone đó.
3. Ô "Phí giao" như cũ; nhãn khu vực là tùy chọn, tên tự sinh nếu bỏ trống.

Danh sách zone hiện tên, số phường và phí; sửa phường dùng cùng bộ chọn. Zone cũ (không phường) vẫn hiển thị và sửa tên, phí như hiện nay, kèm nút "Chọn phường" để chuyển sang kiểu mới. Mọi control tối thiểu 44px, có loading, empty, error/retry theo [UI foundation](./2026-10-31-ui-foundation-design.md).

## Giao diện khách

Trong [CheckoutSheet.vue](../../../app/components/order/CheckoutSheet.vue) với chế độ Giao hàng:
- Ô "Phường/Xã" là danh sách có tìm kiếm, gộp phường của mọi zone active. Chọn phường suy ra `deliveryZoneId` và phí; hiện phí ngay. Zone cũ không có phường vẫn hiện như mục riêng "tên · phí" như hôm nay.
- Ô "Địa chỉ chi tiết" giữ nguyên (số nhà, đường).
- Giỏ đã lưu trong localStorage có `deliveryZoneId` cũ vẫn được dùng; thêm `deliveryWardCode` vào trạng thái giỏ và [cart-storage.ts](../../../app/utils/cart-storage.ts) với giá trị mặc định null để tương thích ngược.
- Chi tiết đơn của khách, thẻ đơn owner và hiển thị tóm tắt ([order-labels.ts](../../../app/utils/order-labels.ts)) hiện "Giao hàng · <tên phường>" khi có bản chụp phường, ngược lại dùng tên zone như hiện nay.

## Tương thích ngược và lỗi

- Zone cũ và đơn cũ không cần chuyển đổi hay backfill.
- Nếu owner xóa phường khỏi zone sau khi khách đã chọn, đơn đã đặt giữ nguyên bản chụp; đơn mới chọn phường đó bị `INVALID_ZONE` và client tải lại danh sách kèm thông báo "Khu vực giao hàng không còn được hỗ trợ" đã có sẵn.
- Dữ liệu hành chính thay đổi trong tương lai (sáp nhập): mã cũ trong `delivery_zone_wards` vẫn hợp lệ nhờ `ward_name`; owner thấy phường không còn trong dữ liệu mới được đánh dấu và phải chọn lại khi sửa zone.
- Lỗi mạng khi tải dữ liệu tỉnh: hiện thông báo lỗi và nút thử lại; owner vẫn dùng được zone kiểu cũ.

## Kiểm thử

- Unit: sinh tên zone từ phường; tra tên theo mã; schema `wardCodes` (trùng mã, tối đa 200, mã sai); tương thích cart-storage (giỏ cũ không có `deliveryWardCode`).
- Integration (DB): ràng buộc `UNIQUE (store_id, ward_code)`; thay tập phường trong transaction; cách ly tenant (zone/phường của quán khác trả 404); checkout với phường đúng zone, sai zone, zone inactive, zone cũ không phường; bản chụp phường lưu lên đơn.
- Nuxt component: form zone chọn nhiều phường, phường thuộc zone khác bị vô hiệu hóa; checkout chọn phường suy ra phí; zone cũ vẫn chọn được.
- E2E: owner tạo zone bằng phường, khách đặt đơn giao hàng, thẻ đơn hiện tên phường.

## Rủi ro và câu hỏi mở

- Giấy phép và độ đầy đủ của bản sao dữ liệu hành chính phải xác minh trước khi commit (xem phần Dữ liệu hành chính).
- Danh sách phường của một tỉnh lớn có thể dài; cần ngân sách kích thước tải và kiểm trên điện thoại 360px.
- Chưa có kiểm tra địa chỉ gõ tay nằm trong phường đã chọn; khách vẫn có thể nhập địa chỉ ngoài vùng. Nâng cấp sau (bán kính cộng GPS) được cân nhắc riêng, không thuộc spec này.
