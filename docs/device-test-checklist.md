# Checklist kiểm thử trên thiết bị thật (R-305)

Bộ test tự động (Playwright, kể cả `mobile-safari`) chỉ mô phỏng trình duyệt. Nó không chứng minh được rung, chuông, thông báo đẩy, màn hình luôn sáng, máy in hay app ngân hàng trên máy thật. Các mục dưới đây phải do người cầm máy thật bấm thử. Ô chưa đánh dấu nghĩa là **chưa kiểm**.

Ghi kết quả vào bảng ở cuối file, hoặc vào `docs/pilot-report.md` nếu đang pilot. Không chụp ảnh hay ghi SĐT, tên khách thật, link theo dõi đơn (`/o/...`) hay link TV (`/tv/...`) vào báo cáo.

## 1. Chuẩn bị

- [ ] **Chạy trên tên miền HTTPS thật** (staging hoặc production), không dùng `http://192.168.x.x`. Thiếu HTTPS thì trình duyệt tắt service worker, thông báo đẩy, Bluetooth và khóa màn hình sáng, nên kết quả thử sẽ sai.
- [ ] Đã cấu hình `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` cho môi trường đang thử. Thiếu thì nút "Bật thông báo" không hiện. `VAPID_PUBLIC_KEY` được đọc lúc build; nếu chỉ đặt lúc chạy thì dùng `NUXT_PUBLIC_VAPID_PUBLIC_KEY`.
- [ ] Có một quán thử với: vài món (có món có tùy chọn), ít nhất 1 bàn có mã QR in ra giấy, tài khoản chủ quán và 1 tài khoản nhân viên.
- [ ] Có một link TV bếp và một link TV menu, tạo trong phần cài đặt màn hình của quán.
- [ ] Ghi lại phiên bản đang thử: SHA commit, ngày, tên miền.

### Thiết bị cần có

| Vai trò | Thiết bị tối thiểu | Trình duyệt |
|---|---|---|
| Khách | 1 iPhone (iOS 16.4 trở lên) và 1 điện thoại Android | Safari, Chrome; thêm Zalo/Facebook nếu khách hay quét QR từ app này |
| Chủ quán / nhân viên | 1 iPhone và 1 Android | Cài thành ứng dụng (PWA) từ Safari / Chrome |
| Bếp | 1 máy tính bảng: iPad **hoặc** tablet Android | Safari / Chrome |
| TV | Smart TV, Android TV box hoặc laptop nối HDMI | Trình duyệt sẵn có của TV / Chrome |
| Máy in | Máy in nhiệt 58 mm và/hoặc 80 mm; loại Bluetooth BLE nếu định in Bluetooth | — |

## 2. Giới hạn trình duyệt đã biết (là hành vi mong đợi, không phải lỗi)

- **iPhone/iPad không rung.** Safari không hỗ trợ rung; khách iPhone chỉ nghe chuông khi món xong.
- **iPhone/iPad chỉ nhận thông báo đẩy khi đã "Thêm vào MH chính"** (iOS 16.4 trở lên) và mở app từ biểu tượng đó. Mở bằng Safari thường thì không có nút "Bật thông báo".
- **In Bluetooth không chạy trên iPhone/iPad** (mọi trình duyệt trên iOS) và Firefox. Bluetooth chỉ chạy trên Chrome/Edge của Android, Windows, macOS. Bếp dùng iPad thì chọn cách in "Trình duyệt" (AirPrint/máy in mạng), hoặc để một máy Android lo việc in.
- **In Bluetooth bỏ dấu tiếng Việt** ("Trà sữa" in thành "Tra sua"), vì máy in nhiệt rẻ hiếm khi in được dấu. In qua trình duyệt thì giữ dấu.
- **Âm báo chỉ kêu sau lần chạm đầu tiên** vào màn hình, hoặc sau khi bấm nút bật chuông. Đây là quy định của trình duyệt, nhất là Safari. Mỗi lần mở lại trang bếp, gọi số hoặc theo dõi đơn, phải chạm một lần.
- **Trang theo dõi đơn của khách ngừng cập nhật khi khách khóa màn hình hoặc chuyển app.** Chuông "món xong" sẽ kêu khi khách mở lại trang, không kêu lúc máy đang khóa.

## 3. Khách tại bàn (điện thoại khách)

Thử trên cả iPhone và Android. Dùng camera mặc định, và Zalo nếu có.

- [ ] Quét mã QR in trên bàn: trang menu mở ra và hiện đúng tên bàn ở đầu trang.
- [ ] Thêm món (có chọn tùy chọn, ghi chú), sửa số lượng, xóa món trong giỏ. Giỏ hàng vẫn còn sau khi kéo tải lại trang.
- [ ] Đặt đơn trả tiền mặt: chuyển sang trang theo dõi đơn, có số đơn.
- [ ] Đặt đơn chuyển khoản: **ảnh mã QR hiện ra** (không bị ô trắng). Quét mã QR bằng app ngân hàng của máy khác: đúng số tài khoản, số tiền, nội dung.
- [ ] Bàn phím số khi nhập SĐT; ô nhập không bị bàn phím che (nhất là iPhone màn nhỏ).
- [ ] Trên trang theo dõi đơn, chạm một lần vào màn hình, rồi để bếp bấm đơn sang "Xong": **chuông kêu**; Android **rung**.
- [ ] Khóa màn hình điện thoại khách, bếp bấm "Xong", mở khóa lại: trang cập nhật sang trạng thái xong và chuông kêu khi quay lại.
- [ ] Nút "Gọi nhân viên": đổi thành "Đã gọi"; nhân viên thấy yêu cầu và nghe tiếng chuông bàn gọi.
- [ ] Nút "Thanh toán": đổi thành "Đã xin hoá đơn". Hai nút hoạt động **độc lập**: bấm nút này không khóa nút kia.
- [ ] "Gọi thêm món": quay về menu của đúng bàn; đơn mới cũng thuộc bàn đó (khi "Thu tiền cả bàn" thấy cả hai đơn).
- [ ] Hủy đơn / sửa đơn khi đơn còn chưa vào bếp; khi đơn đã vào bếp thì hiện thông báo không tự sửa được.
- [ ] Tắt Wi-Fi/4G trong lúc đang ở trang theo dõi: hiện "Mất kết nối"; bật lại thì tự cập nhật.
- [ ] Xoay ngang màn hình; chữ to trong cài đặt hệ thống (Dynamic Type / cỡ chữ lớn): không vỡ bố cục, nút vẫn bấm được.

## 4. Khách mang đi / giao hàng

- [ ] Mở link quán `/s/<slug>` (không có mã bàn): chọn mang đi, đặt và trả tiền như mục 3.
- [ ] Nếu quán bật giao hàng: chọn khu vực, phí giao đúng, nhập địa chỉ.
- [ ] Quán ngoài giờ mở cửa hoặc đang "Tạm ngưng": khách thấy thông báo, không đặt được.

## 5. Chủ quán / nhân viên trên điện thoại (PWA)

- [ ] **Android:** bấm "Cài đặt ứng dụng" trong menu tài khoản: app xuất hiện ngoài màn hình chính, mở ra toàn màn hình (không có thanh địa chỉ).
- [ ] **iPhone:** bấm "Cài đặt ứng dụng" để xem hướng dẫn; Safari → Chia sẻ → "Thêm vào MH chính"; mở app từ biểu tượng.
- [ ] Đăng nhập trong app vừa cài vẫn giữ sau khi tắt hẳn app và mở lại.
- [ ] Bấm "Bật thông báo", đồng ý quyền: nút đổi thành "Thông báo bật".
- [ ] Đóng hẳn app (vuốt khỏi đa nhiệm), khóa màn hình, đặt một đơn từ máy khác: **có thông báo đẩy** trong vòng vài giây.
- [ ] Chạm vào thông báo: mở app ở trang đơn hàng; nếu app đang mở sẵn thì chuyển tới đúng tab, không mở thêm cửa sổ.
- [ ] Tắt thông báo: không còn nhận thông báo cho đơn tiếp theo.
- [ ] Trang "Đơn hàng": bật âm báo, chạm màn hình một lần; đơn mới tới thì có chuông; yêu cầu từ bàn có tiếng chuông riêng.
- [ ] Bật chế độ máy bay rồi mở một trang: hiện trang báo mất mạng (offline), không phải trang trắng.
- [ ] Bấm "Thu tiền cả bàn" từ điện thoại: tổng tiền bằng tổng các đơn chưa trả của bàn; thu xong thì các đơn đó chuyển sang đã trả.

## 6. Màn hình bếp trên máy tính bảng (`/app/kitchen`)

- [ ] Ba cột "Chờ làm", "Đang làm", "Xong" hiển thị đủ; xoay ngang và dọc đều dùng được.
- [ ] Bật âm báo, chạm màn hình một lần. Đơn mới tới: **chuông đơn mới**. Khách hủy đơn: **chuông khác** (tiếng đi xuống).
- [ ] Để màn hình bếp yên **15 phút** không chạm: màn hình **không tự tắt** (iPad cần iPadOS 16.4 trở lên).
- [ ] Chuyển đơn qua các bước bằng ngón tay, bấm nhanh liên tiếp: không chuyển nhầm hai bước, không bấm trúng đơn bên cạnh.
- [ ] Đánh dấu từng ly xong (nếu đơn có nhiều ly).
- [ ] Nút xem gọn / xem đầy đủ hoạt động; chữ đọc được từ khoảng cách 1 m.
- [ ] **Cột "Xong" khi đông:** có hơn 30 đơn đã xong chưa giao, làm xong thêm một đơn: đơn vừa xong **vẫn hiện** trong cột "Xong" (sửa ở PR #12).
- [ ] Bật "Hết món" cho một món: khách không đặt được món đó nữa. Bật "Tạm ngưng": khách không đặt được đơn mới.
- [ ] Tắt Wi-Fi 1 phút rồi bật lại: hiện "Không cập nhật được, đang thử lại…", sau đó tự tải lại, không mất đơn.
- [ ] Để màn hình bếp chạy liên tục **2 giờ** (hoặc cả ca pilot): không treo, không chậm dần, không nóng máy bất thường.

## 7. Máy in

Chỉ bật "Tự động in khi có đơn mới" trên **một** máy nối với máy in, để không in hai lần.

### In qua trình duyệt (iPad, Android, máy tính)

- [ ] Chọn cách in "Trình duyệt", khổ giấy 80 mm: in phiếu bếp, phiếu vừa khổ giấy, **có dấu tiếng Việt**, không bị cắt chữ bên phải.
- [ ] Đổi khổ 58 mm và in lại: vừa khổ.
- [ ] iPad: in qua AirPrint (hoặc máy in mạng) ra được.

### In qua Bluetooth (chỉ Chrome trên Android hoặc máy tính)

- [ ] Chọn "Bluetooth", bấm kết nối: thấy máy in trong danh sách, kết nối được, hiện "Đã kết nối: <tên máy in>".
- [ ] In phiếu bếp: ra giấy, chữ không dấu, không bị mất dòng giữa phiếu dài (đơn 10 món trở lên).
- [ ] Bật "Tự động in khi có đơn mới": mỗi đơn in **đúng một** phiếu, kể cả khi mở trang bếp ở hai tab.
- [ ] Tem ly: "In tem" in đủ mỗi ly một tem; "In lại tem" cho ly đã chọn có dòng giờ in lại; "Tự in tem khi bắt đầu làm" chỉ in một lần.
- [ ] "Cắt giấy giữa các tem": máy có dao cắt thì cắt đúng; máy 58 mm không có dao thì tắt mục này.
- [ ] Tắt máy in rồi bật lại: app báo chưa in được; kết nối lại rồi in tiếp được.

## 8. TV

Thử trên đúng thiết bị TV quán sẽ dùng.

- [ ] Mở link TV bếp trên TV: ba cột đọc rõ từ **3–5 m**; đơn mới tự hiện, không cần chạm.
- [ ] Mở link TV menu: món và giá đọc rõ; món đang hết bị gạch ngang và có nhãn "Hết" (cập nhật trong khoảng 1 phút).
- [ ] Để TV chạy **2 giờ**: không tự tắt màn hình, không hiện bảo vệ màn hình, không treo. Nếu TV tự tắt, tắt chế độ tiết kiệm điện trong cài đặt TV.
- [ ] Rút dây mạng / tắt Wi-Fi của TV 1 phút rồi cắm lại: màn hình tự cập nhật lại.

## 9. Màn hình gọi số (`/app/call`)

- [ ] Mở trên TV hoặc máy tính bảng hướng ra khách; bấm "Toàn màn hình".
- [ ] Bấm "Chuông tắt" để bật chuông (nút đổi thành "Chuông bật", kêu thử một tiếng). Bếp bấm đơn sang "Xong": số hiện lên và có chuông.
- [ ] Bấm "Đọc số tắt" để bật đọc số: máy **đọc số đơn bằng tiếng Việt**. Nhiều máy (TV, Android rẻ) không có giọng tiếng Việt, sẽ đọc giọng nước ngoài hoặc không đọc. Ghi lại máy nào đọc được. Nút này không hiện nếu trình duyệt không hỗ trợ đọc.
- [ ] Trên màn bếp, ở cột "Xong", bấm "Gọi lại số" của một đơn: màn gọi số gọi lại số đó.
- [ ] Số đọc rõ từ chỗ khách đứng chờ.
- [ ] Để chạy 2 giờ: màn hình không tự tắt, vẫn cập nhật.

## 10. Ghi kết quả

| Ngày | Thiết bị (model, hệ điều hành, trình duyệt) | Mục | Đạt / Không đạt | Ghi chú (lỗi, ảnh chụp không có dữ liệu khách) |
|---|---|---|---|---|
| | | | | |

Mục "Không đạt" thì ghi rõ cách làm lại được lỗi, để sửa trước khi pilot. Mục nào thuộc phần "Giới hạn trình duyệt đã biết" ở trên thì ghi "Giới hạn đã biết", không tính là lỗi.
