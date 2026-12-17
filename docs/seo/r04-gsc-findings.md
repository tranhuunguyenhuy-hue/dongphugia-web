# R04 · #698 — Dữ liệu Google Search Console thật và điểm nghẽn lập chỉ mục

Ngày: 17/12/2026 · Nguồn: Google Search Console qua Markifact (chỉ đọc, thuộc tính `https://www.dongphugia.vn/`) · Khoảng đo: **16/09–15/12/2026** (90 ngày; ngày cuối có dữ liệu là 15/12) · Không gửi/xoá sitemap, không đổi cấu hình. Dữ liệu thô: `docs/evidence/r04/gsc-*.csv`.

## 1. Bức tranh chung

| Chỉ số 90 ngày | Giá trị |
|---|---|
| Nhấp / hiển thị | **56 / 597** (CTR 9,4%) |
| Theo tháng (nhấp · hiển thị · vị trí TB) | 09: 15 · 103 · 8,8 — 10: 16 · 175 · 13,2 — 11: 14 · 152 · 29,4 — 12 (đến 15/12): 11 · 167 · 38,2 |
| Thiết bị | Máy tính 32 nhấp / 298 hiển thị; điện thoại 24 / 299 |
| 7 ngày gần nhất (09–15/12) | 7 nhấp · 81 hiển thị · vị trí 40,8 |
| Trang chủ | 38 nhấp (68% tổng) · 165 hiển thị |
| **Địa chỉ mới của website (`/san-pham`, `/danh-muc`, `/bai-viet`)** | **2 hiển thị** trong 90 ngày (một trang danh mục T05, một sản phẩm) |

Hiểu đúng: khách thấy website qua trang chủ và **địa chỉ của website cũ**. Vị trí trung bình giảm từ 8,8 xuống 38,2 vì các trang cũ đang bị thay bằng trang mới chưa được Google lập chỉ mục.

## 2. Điểm nghẽn lập chỉ mục (bằng chứng)

| # | Phát hiện | Bằng chứng |
|---|---|---|
| 1 | Google **đã tải** sitemap (09/12; khai báo 4.159 URL, 0 lỗi, 0 cảnh báo) nhưng phần lớn URL sản phẩm mới **chưa được biết hoặc mới "phát hiện, chưa lập chỉ mục"** | Kiểm tra 8 URL sản phẩm (đều có trong sitemap): 1 đã lập chỉ mục, 2 "Discovered – currently not indexed", 5 "URL is unknown to Google" (`gsc-url-inspection-baseline.csv`). Cột "đã lập chỉ mục" của sitemap luôn trả 0 qua giao diện lập trình nên **không dùng làm chỉ số** |
| 2 | Trang chủ và nhóm lớn **đã lập chỉ mục**, canonical khớp | Trang chủ, `/danh-muc/T01`, `/danh-muc/T04`: "Submitted and indexed", lần thu thập 15–17/12 |
| 3 | Địa chỉ cũ của sản phẩm TOTO/INAX **đang được Google chuyển sang địa chỉ mới**, chưa xong | 301 đúng (11/11 URL cũ TOTO/INAX đã thử); Google vẫn chọn URL cũ làm canonical (đang hợp nhất). Trang sản phẩm mới `MS857DT10#XW` đã được lập chỉ mục |
| 4 | Trước R04, trang sản phẩm chỉ có nút, không có liên kết; Google chỉ tìm sản phẩm qua sitemap | Đã sửa trong PR #779 (48 liên kết thật mỗi trang danh mục, trang số `?page=N` thật). Chưa thể đo hiệu quả đến khi phát hành |
| 5 | `/bai-viet`: "Discovered – currently not indexed" | Trang danh sách bài viết có trong sitemap, chưa được thu thập |

Kết luận: nghẽn nằm ở **khám phá và thu thập**, không ở lỗi kỹ thuật của trang (canonical, robots, trạng thái 200 đều đúng). Việc kỹ thuật làm được trước phát hành đã nằm trong PR #779; phần còn lại phụ thuộc phát hành và thời gian Google thu thập.

## 3. Nhu cầu tìm kiếm thật (top 40 trang ≈ 71% hiển thị)

| Nhóm URL Google đang hiển thị | Số trang | Nhấp | Hiển thị | Tỉ lệ | Tình trạng hiện tại trên website |
|---|---|---|---|---|---|
| Trang chủ + điều kiện kinh doanh | 2 | 38 | 169 | 40% | 200 |
| **Viglacera** (URL cũ) | 18 | 7 | 130 | 31% | **302 tạm** về danh mục (sản phẩm không còn trong danh mục) |
| **Caesar, Atmor** (URL cũ) | 3 | 0 | 33 | 8% | **302 tạm** về danh mục |
| Gạch, vật liệu nước (mục đã gỡ) | 6 | 3 | 31 | 7% | 410 (đã gỡ) |
| **TOTO / INAX** (URL cũ) | 11 | 1 | 61 | 14% | **301 đúng** sang sản phẩm mới |

Từ khoá nổi bật (90 ngày): "đông phú gia" (33 hiển thị, 8 nhấp, vị trí 5,6); mã model: `caesar bf605a` (15), `ms857dt10` (12), `inax ac504van` (7), `bồn cầu inax c 504vwn` (6), `vg508`, `v839`, `ac1011vn`…; "giá bồn cầu viglacera v45" (6, vị trí 1). Không có từ khoá chung dạng "bồn cầu toto/inax" nào có hiển thị — **chưa hiện diện ở từ khoá đầu**.

Đối chiếu bản đồ từ khoá: hướng "mã model" **đúng** (đa số truy vấn có hiển thị là mã). Từ khoá đầu "bồn cầu toto/inax" còn trống, phải đợi trang danh mục mới tích luỹ.

## 4. Nhóm URL ưu tiên theo giá trị thương mại

| Ưu tiên | Nhóm | Lý do | Cách làm |
|---|---|---|---|
| 1 | Trang chủ, T01 Bồn cầu (517 sản phẩm, giá tới 312 triệu), T05 Bồn tắm (141, 100% có giá), T03 Lavabo, T04.01–T04.04 | Giá trị đơn lớn, đã có/đang có trang indexed | Đã có liên kết nội bộ; thêm sub-type vào sitemap (R04); Owner "Yêu cầu lập chỉ mục" thủ công cho các trang danh mục ngoài T01/T04 |
| 2 | 11 sản phẩm TOTO/INAX có hiển thị ở URL cũ | Google đã biết URL cũ; chỉ cần hợp nhất sang URL mới | 301 đúng; Owner yêu cầu lập chỉ mục URL mới (danh sách trong `gsc-top-pages-live-status.csv`) |
| 3 | 60 sản phẩm giảm giá sâu (`priority-recrawl-urls.csv`) | Cầu thương mại cao nhất, mỗi nhóm đều có | Theo dõi bằng kiểm tra URL (5 URL cơ sở: 0/5 đã lập chỉ mục) |
| 4 | Phần còn lại (4.131 sản phẩm) | Dài đuôi, mã model | Sitemap + liên kết nội bộ |

## 5. Quyết định cần PM/Owner (ngoài phạm vi kỹ thuật SEO)

| # | Câu hỏi | Dữ liệu |
|---|---|---|
| D1 | Viglacera, Caesar, Atmor: giữ 302 tạm, đổi sang 410 (xác nhận ngừng bán), hay đưa lại vào danh mục? | 163 hiển thị/90 ngày (≈38% top 40), vị trí 1–4 nhiều URL, nhưng 7 nhấp. 302 kéo dài khiến Google giữ URL cũ. Cách xử lý do trạng thái từng sản phẩm cũ trong dữ liệu quyết định (`src/redirects.ts`); đổi sang 410 hay đưa vào danh mục là quyết định kinh doanh |
| D2 | Tên miền cũ `dongphugia.com.vn` có hiển thị (truy vấn `site:`); đã chuyển hướng chưa? | UNKNOWN — chưa kiểm |
| D3 | Gửi lại sitemap sau phát hành | Chỉ Owner làm tay; phiên này không gửi/xoá sitemap |

## 6. Giới hạn
- Không có báo cáo "Lập chỉ mục trang" (Page indexing) qua giao diện lập trình: số "63 đã lập chỉ mục / 4.085 chờ" trong kế hoạch #698 chỉ Owner xuất được. Kiểm tra URL là đo từng URL, mẫu 15 URL (không phải toàn bộ).
- Bảng theo từ khoá/trang bị Google lược truy vấn ẩn danh nên nhỏ hơn tổng.
- Mẫu nhỏ (một lượt 5 URL sản phẩm ưu tiên): chỉ chỉ báo hướng, không phải tỉ lệ. Hai lượt kiểm 10 và 30 URL bị hết thời gian chờ (60 giây); đã chia nhỏ.
