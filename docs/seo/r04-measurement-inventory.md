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

## 3. Phương án đo lường chuyển đổi (hoàn thiện, **chưa triển khai** — chờ PM/Owner duyệt)

Ràng buộc: không tăng ngân sách, không đổi cấu trúc cơ sở dữ liệu, không đổi nghiệp vụ Commerce, không thu thông tin cá nhân.

### 3.1 Chọn công cụ
| Phương án | Sự kiện tuỳ chỉnh | Chi phí | Cookie | Cần đổi hạ tầng | Kết luận |
|---|---|---|---|---|---|
| Cloudflare Web Analytics (đã có site) | **Không** (chỉ lượt xem, tốc độ) | $0 | Không | Không | Giữ làm số lượt xem cơ bản; **không đo được chuyển đổi** |
| **Google Analytics 4** | Có | $0 | Có (cần thông báo) | Chỉ thêm một đoạn mã phía trang; Worker hiện **không đặt CSP** nên không bị chặn | **Đề xuất** |
| Bảng sự kiện tự xây trong cơ sở dữ liệu | Có | $0 | Không | Đổi cấu trúc DB (ngoài phạm vi) | Loại |
| Workers Analytics Engine | Có | Gói trả phí/ràng buộc mới | Không | Đổi cấu hình triển khai (thuộc Codex) | Loại |

Việc của Owner (bắt buộc): tạo thuộc tính GA4 miễn phí và cung cấp mã đo `G-…` (mã đo không phải bí mật); PM xác nhận dòng thông báo quyền riêng tư trên trang chính sách. Cấp quyền đọc GA4 cho báo cáo là quyết định riêng.

### 3.2 Sự kiện cần đo (chỉ đếm, không gửi số điện thoại/tên/địa chỉ/mã đơn)
| Sự kiện | Khi nào | Tham số được gửi |
|---|---|---|
| `call_click` | Bấm liên kết `tel:` (hotline/phòng kinh doanh) | trang (loại trang), nhóm sản phẩm |
| `zalo_click` | Bấm liên kết Zalo | loại trang, nhóm sản phẩm |
| `view_item` | Mở trang sản phẩm | mã sản phẩm, nhóm, trạng thái (mua/báo giá/chỉ xem) |
| `add_to_cart` | "Thêm vào giỏ" | mã sản phẩm, nhóm |
| `begin_checkout` | Mở trang đặt hàng | số dòng hàng |
| `generate_lead` | Gửi yêu cầu báo giá thành công | số dòng hàng, nguồn |
| `purchase` | Đặt hàng thành công | số dòng hàng; **không** gửi tên/số điện thoại/giá chi tiết |

Điểm gắn đã xác định trong mã Public: `data-pdp-action` (order/cart/quote) ở `pdp-runtime.js`, `data-cx` ở `commerce-runtime.js`, các liên kết `tel:`/Zalo. Chỉ cần lắng nghe sự kiện bấm; **không** sửa luồng giỏ hàng/báo giá.

### 3.3 Nguồn đơn hàng/yêu cầu báo giá
| Nguồn | Cách nhận biết | Ghi chú |
|---|---|---|
| Tìm kiếm tự nhiên | GA4 tự phân loại | — |
| Quảng cáo | Tham số `utm_source/utm_medium/utm_campaign` do người chạy quảng cáo đặt | Cần quy ước tên (PM) |
| Trực tiếp / giới thiệu | GA4 tự phân loại | — |
| Đơn đặt qua hotline/Zalo | Chỉ ước lượng bằng `call_click`/`zalo_click`; **không** biết có thành đơn hay không | Cần quy trình ghi tay phía kinh doanh |
Gắn nguồn vào chính bản ghi đơn/báo giá thuộc nghiệp vụ Commerce và cấu trúc dữ liệu → **DEFERRED**, cần PM/Owner quyết.

### 3.3b Phần kỹ thuật đã làm (PR #779, mã Public `4eef1986`)
| Hạng mục | Trạng thái |
|---|---|
| Runtime đo `scripts/runtime/analytics.js` (GA4, 7 sự kiện) | **PASS** — kiểm trình duyệt 16/16 (`tests/e2e/analytics-local.mjs`) |
| Chỉ nạp khi có mã đo: Worker đọc biến `GA4_MEASUREMENT_ID` (định dạng `G-XXXXXXXX`); không có/sai định dạng = **không thêm gì vào trang**, không phát sinh yêu cầu tới Google | **PASS** (kiểm thử đơn vị, 5 giá trị sai bị từ chối) |
| Không đọc dữ liệu cá nhân: chỉ lắng nghe bấm liên kết, thay đổi số lượng giỏ, điều hướng, và **trạng thái** của hai lệnh gửi (`/api/v2/rfqs`, `/api/v2/orders`); không đọc nội dung gửi | **PASS** (không có tên/số điện thoại nào trong dữ liệu gửi đi) |
| Tắt cho khách bật Do Not Track / Global Privacy Control; tắt tín hiệu quảng cáo Google | **PASS** |
| Mã Commerce không sửa; hiệu năng R02.1: tệp chỉ nạp khi có mã đo và tải `gtag.js` lúc trình duyệt rảnh | **PASS** theo thiết kế; đo Lighthouse khi có mã đo: **DEFERRED** |
| Mã đo GA4 thật (`G-…`) | **BLOCKER (Owner)**: chưa có; không chặn các việc SEO khác |
| Đặt biến `GA4_MEASUREMENT_ID` ở môi trường triển khai (Staging và Production dùng mã khác nhau) | **DEFERRED**: cấu hình triển khai thuộc Codex/Owner, R04 không sửa |
Ghi chú: sự kiện `generate_lead`/`purchase` không gửi số dòng hàng (muốn đếm phải đọc nội dung gửi có chứa thông tin cá nhân); chỉ gửi trạng thái thành công, mỗi khoá chống trùng đếm một lần.

### 3.4 Tiêu chí nghiệm thu khi triển khai
1. Mỗi sự kiện bấm thử trên bản Staging xuất hiện đúng một lần trong GA4 DebugView (**PASS/FAIL** từng sự kiện).
2. Không có số điện thoại, tên, email, địa chỉ trong bất kỳ yêu cầu gửi đi (kiểm bằng nhật ký mạng).
3. Hiệu năng R02.1 không giảm (kiểm Lighthouse trước/sau).
4. Staging giữ `noindex`; GA4 dùng luồng dữ liệu tách riêng cho Staging.
5. Có thể tắt toàn bộ đo lường bằng một cờ cấu hình.

### 3.5 Đối chiếu từ khoá với dữ liệu Search Console thật
**UNKNOWN**: phiên này chưa có quyền đọc Search Console (xem `r04-gsc-mcp-research.md`). Bản đồ từ khoá chỉ dựa trên cấu trúc danh mục và đối thủ; mọi nhận định về lượng tìm kiếm cần kiểm lại khi có dữ liệu.

## 4. Giới hạn

- Hàm `read_public_sitemap()` trên Production trả lỗi **không đủ quyền** khi gọi từ phiên này; đã không tìm cách vượt qua. Đối chiếu sitemap với cơ sở dữ liệu vẫn là **UNKNOWN**; đã đối chiếu qua HTTP (xem báo cáo #698).
- Chưa có GA4 nên mọi chỉ tiêu "chuyển đổi" trong bảng giám sát (#716) chỉ dựa vào Search Console + thống kê vùng.

## 5. Ghi nhận trung thực

Lượt kiểm tra toàn bộ sitemap đầu tiên (4.159 URL, 6 luồng song song) làm một trang sản phẩm thật trả 503 / chậm 18 giây. Đã dừng ngay, viết lại công cụ chạy nhẹ (2 luồng, nghỉ 300 ms, lấy mẫu). Lần đối chiếu đầy đủ sẽ chạy trên Staging sau khi PM xác nhận Codex bàn giao.
