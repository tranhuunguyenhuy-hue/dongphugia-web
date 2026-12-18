# R04 · #716 — Số liệu nền và tiêu chí theo dõi sau phát hành

Ngày: 17/12/2026 · Số liệu nền lấy từ Google Search Console (chỉ đọc, qua Markifact) ngày 17/12, dữ liệu đến 15/12. Chỉ theo dõi **sau khi** Owner cấp GO-PROD cho đợt SEO. Không gửi/xoá sitemap, không đổi cấu hình GSC (việc đó do Owner làm tay).

## 1. Số liệu nền (trước phát hành)

| Chỉ số | Giá trị nền | Cách lấy |
|---|---|---|
| Nhấp / hiển thị 90 ngày (16/09–15/12) | 56 / 597 | `gsc_get_report` |
| Nhấp / hiển thị 7 ngày (09–15/12) | 7 / 81, vị trí 40,8 | `gsc_get_report` |
| Nhấp theo tháng 09/10/11/12 | 15 / 16 / 14 / 11 | `gsc_get_report`, chiều "tháng" |
| **Hiển thị ở địa chỉ mới** (`/san-pham`, `/danh-muc`, `/bai-viet`) 90 ngày | **2** | `gsc_get_report`, lọc trang |
| Sitemap | 4.159 URL khai báo; Google tải lần cuối 09/12; 0 lỗi, 0 cảnh báo | `gsc_list_sitemaps` |
| Mẫu kiểm tra URL (sản phẩm, 8 URL, tất cả trong sitemap) | **1** đã lập chỉ mục · 2 phát hiện chưa lập chỉ mục · 5 chưa biết | `gsc_inspect_url` (file `gsc-url-inspection-baseline.csv`) |
| Danh mục / trang chủ | T01, T04, trang chủ: đã lập chỉ mục | `gsc_inspect_url` |
| Số trang đã lập chỉ mục toàn site (báo cáo Page indexing) | Kế hoạch #698 ghi 63 đã lập chỉ mục / 4.085 chờ (do Owner xuất) — **API không có** | Owner xuất báo cáo |

## 1b. Mẫu số sau thanh lọc (#781)
Mẫu số đánh giá lập chỉ mục = **4.131 URL sản phẩm** (URL cũ không dùng để tính tỉ lệ). Sitemap sau R04: **4.360 URL** (gồm 10 danh mục, 14 nhóm con, 166 trang phân trang, 22 trang thương hiệu, 10 bài viết/danh sách, 7 trang khác). Baseline 4.159 giữ làm mốc so sánh; ghi rõ khi báo cáo tỉ lệ nào dùng mẫu số nào.

## 2. Tiêu chí theo dõi (đề xuất, PM chốt)

Mốc tính từ ngày phát hành. Chỉ tiêu "toàn site" lấy từ báo cáo Page indexing do Owner xuất; các chỉ tiêu còn lại agent đo được bằng công cụ chỉ đọc.

| Chỉ số | Nền | Ngày 7 | Ngày 14 | Ngày 28 | Ai đo |
|---|---|---|---|---|---|
| Tỉ lệ lập chỉ mục toàn site | 1,51% (kế hoạch #698) | ≥ 10% | (PM chốt) | ≥ 25% | Owner xuất báo cáo |
| URL đã lập chỉ mục toàn site | 63 | ≥ 416 | (PM chốt) | ≥ 1.040 | Owner xuất báo cáo |
| URL chờ Google toàn site | 4.085 | ≤ 3.700 | (PM chốt) | ≤ 3.100 | Owner xuất báo cáo |
| Mẫu 8 sản phẩm cơ sở "đã lập chỉ mục" | 1/8 | ≥ 3/8 | ≥ 4/8 | ≥ 6/8 | Agent (`gsc_inspect_url`, 5 URL mỗi lượt) |
| Hiển thị địa chỉ mới (7 ngày) | ~0 | ≥ 10 | ≥ 30 | ≥ 100 | Agent (`gsc_get_report`) |
| Nhấp sản phẩm V1 mỗi tuần | 0 | ≥ 1 | ≥ 3 | ≥ 5 | Agent (`gsc_get_report`) |
| 11 URL cũ TOTO/INAX: Google chọn canonical mới | 0/11 (đã thử 1: chưa) | ≥ 3 | ≥ 6 | ≥ 9 | Agent (`gsc_inspect_url`) |
| Trả 5xx/404 bất thường trên mẫu | — | 0 | 0 | 0 | Agent (`scripts/seo/audit-sitemap.mjs`) |

Các ngưỡng "Hiển thị địa chỉ mới", "mẫu 8 URL" và "canonical mới" là đề xuất của agent (chưa có chuẩn trước đó); cần PM chốt. Ngưỡng toàn site kế thừa từ #698.

## 3. Cách thực hiện mỗi mốc (tiết kiệm hạn mức Markifact)
Mỗi mốc: 2 lệnh báo cáo (tổng + địa chỉ mới) + 2 lệnh kiểm tra URL (5 URL mỗi lệnh) + 1 lệnh xem sitemap = 5 lệnh. Không kiểm tra hàng loạt. Danh sách URL: `gsc-url-inspection-baseline.csv` (nền) và `priority-recrawl-urls.csv` (60 URL ưu tiên, 30 URL dùng cho kiểm tra xoay vòng).

## 4. Cảnh báo cần xử lý ngay
- Sitemap có lỗi hoặc cảnh báo; Google không tải sitemap quá 14 ngày.
- Trang mới có `noindex` ngoài ý muốn, canonical Google chọn khác canonical khai báo.
- Hiển thị ở địa chỉ mới giảm hai tuần liên tiếp; 5xx/404 tăng trên thống kê vùng.
