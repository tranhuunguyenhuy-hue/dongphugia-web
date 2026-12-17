# R04 · #716 — Kế hoạch theo dõi chỉ mục sau phát hành

Chỉ áp dụng **sau khi** Owner cấp GO-PROD cho đợt SEO. Chưa có thao tác Search Console nào được thực hiện (không có quyền trong phiên này).

## Mốc theo dõi (kế thừa từ kế hoạch #698)

| Chỉ số | Hiện tại | Ngày 7 | Ngày 14 | Ngày 28 |
|---|---|---|---|---|
| Tỉ lệ lập chỉ mục | 1,51% | ≥ 10% | — | ≥ 25% |
| Số URL đã lập chỉ mục | 63 | ≥ 416 | — | ≥ 1.040 |
| URL đang chờ Google | 4.085 | ≤ 3.700 | — | ≤ 3.100 |
| Nhấp chuột tuần vào sản phẩm V1 | 0 | ≥ 1 | — | ≥ 5 |

(Ô "—" là mốc ngày 14 do kế hoạch #698 chưa ghi chỉ tiêu riêng — **UNKNOWN**, PM chốt nếu cần.)

## Cách làm mỗi lần kiểm tra

| Bước | Việc | Ai |
|---|---|---|
| 1 | Chạy `node scripts/seo/audit-sitemap.mjs <origin> <thư-mục> 2 200 300` (mẫu 200 URL, nhẹ) để thấy mã trạng thái, canonical, robots, mô tả, JSON-LD | Agent |
| 2 | Lấy báo cáo Lập chỉ mục từ Search Console (Owner xuất) | Owner |
| 3 | So với bảng mốc, ghi PASS/FAIL/UNKNOWN trên #716 | Agent |
| 4 | Yêu cầu lập chỉ mục lại cho 60 URL ưu tiên (`docs/evidence/r04/priority-recrawl-urls.csv`) — chỉ khi đã được phép | Owner |

## Cảnh báo cần xử lý ngay
- Đột biến 5xx (503) hoặc 404 > 1.900/ngày trên thống kê vùng.
- Canonical lệch URL hoặc trang bỗng có `noindex` trong mẫu kiểm tra.
- Số URL "đã lập chỉ mục" giảm hai tuần liên tiếp.
