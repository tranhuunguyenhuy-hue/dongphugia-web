# R04 · #697 — Hiện trạng đo lường lượt truy cập và chuyển đổi

Ngày kiểm tra: 17/12/2026 · Chỉ đọc, không thay đổi hệ thống nào · Nguồn: mã Public (`apps/public-clean`), HTML thật của `www.dongphugia.vn`, thống kê vùng Cloudflare (đọc), Supabase Production (bị từ chối quyền ở một hàm, không vượt qua).

## 1. Kết luận ngắn

| Hạng mục | Kết quả | Trạng thái |
|---|---|---|
| Google Analytics 4 / Tag Manager / Meta Pixel / Clarity trong mã và HTML thật | Không có | **PASS** (xác nhận không có) |
| Sự kiện gọi hotline, Zalo, gửi yêu cầu báo giá, giỏ hàng | Chưa có mã ghi nhận sự kiện nào | **FAIL** (thiếu) |
| Cloudflare Web Analytics | Có site đăng ký cho `dongphugia.vn` (tự chèn, tạo 02/11/2026) nhưng chưa thấy đoạn theo dõi trong HTML đã tải | **UNKNOWN** |
| Thống kê vùng Cloudflare (lượt xem trang, mã trạng thái) | Đọc được | **PASS** |
| Google Search Console (hiển thị, nhấp, lập chỉ mục) | Không có quyền truy cập từ phiên này; số liệu chỉ lấy từ báo cáo của Owner | **UNKNOWN** |
| Nguồn đơn hàng/yêu cầu báo giá theo kênh | Chưa có trường nguồn; cần PM xác nhận quy tắc trước khi làm | **DEFERRED** |

## 2. Số liệu Cloudflare (vùng `dongphugia.vn`, 03–17/12/2026, chỉ đọc)

| Chỉ số | Giá trị |
|---|---|
| Lượt xem trang gần đây | khoảng 1,9 nghìn – 3,8 nghìn mỗi ngày |
| Phản hồi 404 mỗi ngày | 1.100 – 1.900 (nhiều ngày) |
| Phản hồi 301 mỗi ngày | 200 – 2.800 |
| Phản hồi 410 | tối đa khoảng 500 mỗi ngày |
| Phản hồi 503 | có đợt tăng, 121 lần trong 17/12 — một phần do lượt kiểm tra của chính phiên này (xem mục 5) |

Số liệu là thô (gồm cả bot). Chưa tách người thật khỏi bot nên **không dùng làm số khách**.

## 3. Việc cần làm để đo được chuyển đổi (đề xuất, chưa triển khai)

Không thêm công cụ đo mới khi chưa có chấp thuận (ngân sách tăng thêm $0, tuân thủ quy tắc riêng tư).

| Bước | Nội dung | Điều kiện |
|---|---|---|
| 1 | Owner cấp quyền đọc Search Console (hoặc xuất báo cáo hằng tuần) cho các URL ưu tiên | Owner |
| 2 | Chọn một công cụ đo duy nhất (Cloudflare Web Analytics đã có sẵn, không cần cookie) | PM chốt |
| 3 | Ghi sự kiện: bấm hotline, bấm Zalo, gửi yêu cầu báo giá, thêm vào giỏ — chỉ đếm số lần và trang, **không** thu số điện thoại/tên | PM chốt + PR riêng |
| 4 | Gắn nguồn (tự nhiên / quảng cáo / trực tiếp) vào yêu cầu báo giá bằng tham số UTM, lưu dạng đã rút gọn | Cần PM xác nhận, không đổi cấu trúc cơ sở dữ liệu trong R04 |

## 4. Giới hạn

- Hàm `read_public_sitemap()` trên Production trả lỗi **không đủ quyền** khi gọi từ phiên này; đã không tìm cách vượt qua. Đối chiếu sitemap với cơ sở dữ liệu vẫn là **UNKNOWN**; đã đối chiếu qua HTTP (xem báo cáo #698).
- Chưa có GA4 nên mọi chỉ tiêu "chuyển đổi" trong bảng giám sát (#716) chỉ dựa vào Search Console + thống kê vùng.

## 5. Ghi nhận trung thực

Lượt kiểm tra toàn bộ sitemap đầu tiên (4.159 URL, 6 luồng song song) làm một trang sản phẩm thật trả 503 / chậm 18 giây. Đã dừng ngay, viết lại công cụ chạy nhẹ (2 luồng, nghỉ 300 ms, lấy mẫu). Lần đối chiếu đầy đủ sẽ chạy trên Staging sau khi PM xác nhận Codex bàn giao.
