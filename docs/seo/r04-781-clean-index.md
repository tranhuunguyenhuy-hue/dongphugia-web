# R04 · #781 — Clean Index (D01-E): thanh lọc URL và Sitemap

Ngày: 17/12/2026 · Mã Public nguồn: dongphugia-public `branch claude/friendly-mayer-ltoihp` (SHA ghi ở checkpoint) · Chỉ đọc Production; mọi thay đổi chưa phát hành.

## 1. Kiểm kê 4.159 URL của Sitemap Production (17/12, giống bản sáng cùng ngày)

| Nhóm | Số URL | Kiểm tra | Kết quả |
|---|---|---|---|
| Sản phẩm | 4.131 | Toàn bộ 4.131 bằng logic ngoại tuyến: duy nhất; mã hoá đúng một lần (khớp `encodeURIComponent`); không khoảng trắng thừa; **0** nhóm mã trùng không phân biệt hoa/thường/khoảng trắng; 2.299 mã chứa `#` hoặc `/`. Mẫu trực tiếp trước đó: 60/60 trả 200 | PASS |
| Danh mục T01–T10 | 10 | Trực tiếp: 200, canonical = chính URL, không noindex | PASS |
| Bài viết | 10 + danh sách `/bai-viet` | Trực tiếp: 200, canonical = chính URL | PASS |
| Trang khác | 7 (trang chủ + 6 chính sách) | Trực tiếp: 200, canonical = chính URL | PASS |
| URL "báo 404" trong GSC (14/12) | 1 | **Không tái hiện**: cả 28 URL không phải sản phẩm đều 200; mẫu sản phẩm 60/60 đều 200. URL cụ thể: **UNKNOWN** (cần Owner xuất báo cáo Page indexing) | UNKNOWN |
| Số sản phẩm trong danh mục công khai | 4.131 = số URL sản phẩm trong sitemap | Số lượng khớp (không so từng mã) → 0 sản phẩm bị loại vì `can_index` | PASS (theo số lượng) |

Không kiểm tra từng URL sản phẩm trên Production (tránh tải); phần còn lại dùng logic dữ liệu đã có.

## 2. D01-E đã áp dụng trong mã

| URL cũ | Trước | Sau (D01-E) | Ghi chú |
|---|---|---|---|
| Sản phẩm TOTO/INAX có trang thay thế thật (liên kết `exact`/`adapter_rule` + có trang công khai) | 301 | **301 (giữ nguyên)** | 11/11 URL cũ đã thử đúng |
| Sản phẩm thương hiệu không còn kinh doanh (Viglacera, Caesar, Atmor…) — không có liên kết | **302 tạm** về danh mục | **404** | Không về trang chủ/danh mục; không chặn robots để Google đọc được 404 |
| Sản phẩm có liên kết nhưng chưa công khai (held) | 302 tạm | **404** | Khi sản phẩm được công khai lại, **cùng URL tự thành 301** (dữ liệu giữ nguyên) |
| Sản phẩm đã lưu trữ (archived) | 410 | **404** | Giữ khả năng khôi phục |
| Mục không còn bán (bếp, gạch, vật liệu nước) | 410 | **404** | Bài viết (Blog) không thuộc nhóm này, giữ nguyên |
| Danh mục cũ có đối ứng thật (`/thiet-bi-ve-sinh/bon-cau` → T01…) | 301 | 301 (giữ nguyên) | |
| Không đọc được danh mục dữ liệu | 302 | **503 + Retry-After** | Lỗi tạm thời không bị coi là "đã gỡ" |
| `/ve-chung-toi` | 302 về `/` | **404** (Owner gỡ, mục 6) | |

- **Không xoá dữ liệu**, không đụng DB. Khôi phục: đưa sản phẩm về trạng thái công khai trong dữ liệu → URL cũ tự 301; hoàn tác mã: đảo thay đổi `src/worker.ts`/`src/redirects.ts`.
- Tác động theo GSC (90 ngày): URL cũ Viglacera/Caesar/Atmor 163 hiển thị / 7 nhấp, mục đã gỡ 31 hiển thị / 3 nhấp sẽ dần rời chỉ mục (kết quả này của Google, không phải điều kiện PASS).
- Bài viết "xu hướng gạch ốp lát 2026" và `/ve-chung-toi`: **Owner quyết gỡ (17/12)** — xem mục 6.

## 3. Cổng "Clean Index" trong mã
`sitemapIssues()` bắt: query/fragment (chỉ cho phép `?page=N` của danh mục), dấu `/` cuối, mã hoá kép, URL trùng, mã sản phẩm trùng, URL cũ chuyển hướng/404. Sitemap tự bỏ mục vi phạm; kiểm thử khẳng định sitemap sinh ra không có lỗi. Rà liên kết nội bộ trên trang chủ, danh mục, sản phẩm, bài viết, chính sách: **0** liên kết trỏ tới URL cũ chuyển hướng hoặc 404 (48 đường dẫn khác nhau).

## 4. Số URL đủ điều kiện SEO sau thanh lọc (checkpoint trước; số cuối ở mục 7)

| Nhóm | Số URL |
|---|---|
| Sản phẩm (mẫu số đánh giá lập chỉ mục) | **4.131** |
| Danh mục nhóm T01–T10 | 10 |
| Nhóm con có ≥ 50 sản phẩm lập chỉ mục (T04: 5, T10: 9; nhóm đủ điều kiện ≥ 2 nhóm con) | 14 |
| Trang 2..N của danh mục nhóm (T01 21, T02 1, T03 6, T04 87, T05 5, T06 1, T08 5, T10 40) | 166 |
| Bài viết + trang danh sách | 11 |
| Trang chủ + 6 chính sách | 7 |
| **Tổng sitemap sau R04** | **4.339** (so với 4.159 baseline) |

Không bỏ URL kinh doanh đủ điều kiện để tăng tỉ lệ. Số nhóm con/trang phân trang tính từ số lượng trong danh mục khi sinh sitemap (đệm 1 giờ), không cố định. Ước tính trên dữ liệu 17/12 (số danh mục công khai coi như số lập chỉ mục).

## 5. Việc không làm
Không gửi/xoá sitemap, không yêu cầu lập chỉ mục, không đụng DB; chưa kiểm Staging chung.

## 6. Owner gỡ `/ve-chung-toi` và bài viết gạch ốp lát (17/12/2026)

| Mục | Xử lý | Khôi phục |
|---|---|---|
| `/ve-chung-toi` (trang giới thiệu cũ) | 404 (noindex, không chặn robots, không về trang chủ); không còn liên kết nội bộ (đã rà); không có trong sitemap | Bỏ khỏi `src/config/retired.json`; ghi chú lưu: `docs/evidence/r04/retired-content/ve-chung-toi.json` |
| Bài viết "Xu hướng gạch ốp lát 2026" (`/bai-viet/xu-huong/…`) | 404; **ẩn khỏi danh sách bài viết, trang chủ, sitemap**; đường dẫn cũ `/blog/xu-huong/…` cũng 404 (không chuyển về trang đã gỡ) | Dòng dữ liệu **không bị xoá**; bản lưu nội dung đã phục vụ: `docs/evidence/r04/retired-content/xu-huong-gach-op-lat-2026.json`; khôi phục = bỏ slug khỏi `src/config/retired.json` |

Kiểm thử: 2 URL trên trả 404 + noindex (bộ kiểm thử #781); sitemap không chứa; hàm danh sách/bài viết bỏ slug đã gỡ.

## 7. Số URL SEO hợp lệ sau thay đổi (cập nhật)

| Nhóm | Số URL |
|---|---|
| Sản phẩm | 4.131 |
| Danh mục T01–T10 | 10 |
| Nhóm con ≥ 50 sản phẩm | 14 |
| Trang 2..N của danh mục nhóm | 166 |
| **Trang thương hiệu mới (#783)**: 2 trang thương hiệu + 20 trang hãng × loại | 22 |
| Bài viết (10 → **9** sau khi gỡ bài gạch) + trang danh sách | 10 |
| Trang chủ + 6 chính sách | 7 |
| **Tổng sitemap** | **4.360** (baseline 4.159; 4.339 ở checkpoint trước) |

Mẫu số đánh giá lập chỉ mục: **4.131 sản phẩm**; baseline lịch sử 63/4.159 (1,51%) giữ nguyên làm mốc so sánh, không trộn với mẫu số mới. Số trang thương hiệu/phân trang/nhóm con sinh tự động từ số liệu Catalogue lúc tạo sitemap.
