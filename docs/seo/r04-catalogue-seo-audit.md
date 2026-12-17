# R04 · Danh mục là nguồn dữ liệu duy nhất cho SEO — kiểm kê và kết quả

Ngày: 17/12/2026 · Mã Public nguồn `dongphugia-public` @ `4df99f0a5762d2709f6cb6e26f2164eb76cadfaf` · Chỉ đọc trên Production (khoảng 70 lượt đọc công khai, nghỉ 1,2 giây giữa các lượt, không quét hàng loạt).

## 1. Thương hiệu không còn gắn cứng trong danh mục

| Nơi | Trước | Sau |
|---|---|---|
| Tiêu đề/mô tả trang danh mục | "TOTO, INAX" viết cố định cho mọi nhóm | Lấy từ dữ liệu: mỗi lần đọc danh mục đã tính sẵn số sản phẩm theo hãng (dùng lại đúng lượt đọc cũ, **không thêm truy vấn**); hãng nhiều sản phẩm nhất đứng trước, tối đa 3 hãng |
| Trang lọc theo hãng | Hãng chọn | Hãng chọn (không đổi) |
| Trang khuyến mãi / ưu đãi | Liệt kê hãng của 24 thẻ đầu | Không nêu hãng (tập con, không chứng minh được) |
| Sitemap | Thêm cố định `/thuong-hieu/TOTO`, `/thuong-hieu/INAX` | **Bỏ**: không có dữ liệu hãng để suy ra, trang đó vốn là khung tĩnh |
| Trang chủ, trang Bài viết | Gõ cứng | Lấy từ một tệp cấu hình cửa hàng (`src/config/site.json`: hãng phân phối do doanh nghiệp quyết định, không phải dữ liệu danh mục) |

Phần còn gắn cứng nhưng **thuộc thiết kế/lõi giao diện, không đụng trong R04** (cần PM quyết nếu muốn mở hãng thứ ba): danh sách hãng cho phép của bộ lọc (`src/data/query.ts`), đường dẫn `/thuong-hieu/(TOTO|INAX)`, thẻ lọc hãng trên giao diện, `brandItems` của trang chủ, quy tắc rút gọn tên hiển thị (cùng quy tắc với giao diện).

## 2. Ba trạng thái sản phẩm: mua – báo giá – chỉ xem

Mô tả SEO bám đúng câu khách đọc trên trang.

| Trạng thái | Khách thấy | Mô tả SEO | Dữ liệu Offer |
|---|---|---|---|
| Mua được (có giá, `can_buy`) | Giá + "Mua ngay" | "Giá … ₫." | Có |
| Có giá nhưng không mua trực tuyến | Giá + yêu cầu báo giá | "Giá … ₫." | **Không** |
| Chưa có giá | "Liên hệ báo giá" | "Liên hệ báo giá." | Không |
| Chỉ hiển thị thông tin | "Thông tin tham khảo" | "Thông tin tham khảo." (và `noindex`) | Không |

Trước đây mọi sản phẩm không mua được đều bị ghi "Liên hệ báo giá", kể cả sản phẩm chỉ-xem (lệch với trang).

Số lượng thật (đọc ngày 17/12 qua danh mục công khai):

| Nhóm | Tổng | Có giá | Chưa có giá |
|---|---|---|---|
| T01 | 517 | 479 | 38 |
| T02 | 43 | 42 | 1 |
| T03 | 155 | 142 | 13 |
| T04 | 2.102 | 1.379 | 723 |
| T05 | 141 | 141 | 0 |
| T06 | 40 | 39 | 1 |
| T07 | 14 | 14 | 0 |
| T08 | 126 | 119 | 7 |
| T09 | 10 | 10 | 0 |
| T10 | 983 | 917 | 66 |
| **Cộng** | **4.131** | **3.282** | **849** |

- Kiểm mẫu: trang đầu mỗi nhóm (216 thẻ có giá) đều ở trạng thái "mua được"; trang cuối nhóm (69 thẻ chưa giá) đều là "chỉ xem chi tiết/báo giá". Tổng số sản phẩm mua được trên toàn danh mục: **UNKNOWN** (danh mục công khai không lọc theo quyền mua; không chạy 173 trang để đếm).
- Sản phẩm **chỉ hiển thị thông tin** nằm ngoài danh mục và sitemap; số lượng: **UNKNOWN** (không có thống kê công khai; không đọc cơ sở dữ liệu).

## 3. Mã sản phẩm xung đột bị loại khỏi sitemap

| Đo trên sitemap thật (17/12) | Kết quả |
|---|---|
| URL sản phẩm | 4.131 |
| Nhóm mã trùng nhau khi bỏ khoảng trắng và phân biệt hoa/thường | **0** (không mã nào bị loại) |
| Mã chứa `#` hoặc `/` (mã hoá đúng một lần trong URL) | 2.299 |
| Mã thừa khoảng trắng | 0 |

Quy tắc loại mã xung đột vẫn giữ làm lớp bảo vệ nhưng hiện **không ảnh hưởng URL nào**; mọi sản phẩm hợp lệ giữ nguyên mã, đường dẫn và khả năng lập chỉ mục. Mã dùng chung giữa nhiều sản phẩm *ngoài* sitemap: **UNKNOWN**.

## 4. `can_index` / `noindex` so với chính sách đã duyệt

- Chính sách: `MASTER_ROADMAP.md` mục 4.14 B — quyền xuất bản, hiển thị, bán, báo giá và **lập chỉ mục được định nghĩa riêng**; "Active" một mình không cấp quyền nào. Cơ sở dữ liệu (`release/plans/prod-ca-catalogue/021-views-functions.sql`): `can_index = không bị khoá định danh VÀ (dữ liệu đủ HOẶC có ngoại lệ "index")`, và sitemap chỉ lấy `can_index`.
- Kết luận: quy tắc "`can_index=false` → `noindex`" **khớp chính sách**; trang chỉ-xem đã `noindex` từ trước R04 (không đổi).
- Số bị ảnh hưởng: số sản phẩm trong danh mục (4.131) **bằng** số URL sản phẩm trong sitemap (4.131) → **0** sản phẩm hiện bị noindex bởi quy tắc này (so khớp theo số lượng, không so từng mã).

## 5. Chất lượng mô tả SEO

Nguyên tắc: chỉ lặp lại dữ liệu đã xác minh mà trang đang hiển thị; không sáng tác. Ưu tiên thông số quan trọng theo nhóm (nhãn đúng như trang), tối đa 3 thông số, tổng ≤160 ký tự, luôn giữ câu "Tư vấn: hotline". Nội dung viết tay chỉ dùng khi đã duyệt (`approved`); bản cũ (`legacy`) không dùng.

| Nhóm | Thông số ưu tiên (thứ tự) |
|---|---|
| T01 | Kiểu lắp đặt, Tâm xả, Hệ thống xả, Lượng nước xả |
| T02 | Loại nắp, Chất liệu |
| T03 | Kiểu lắp chậu, Chất liệu, Kích thước |
| T04 | Chức năng sen, Nguồn nước, Áp lực nước, Chất liệu, Kiểu dáng |
| T05 | Dung tích, Chất liệu, Tính năng, Kích thước |
| T06 | Kích thước |
| T07 | Chất liệu |
| T08 | Chất liệu, Kích thước |
| T09 | Nguồn điện, Chất liệu |
| T10 | Chất liệu |

Màu sắc/hoàn thiện chỉ dùng khi không còn thông số nào khác. Nhãn lấy từ trang sản phẩm thật của từng nhóm (2 sản phẩm mỗi nhóm, 17/12); nhóm có nhiều loại con (T04, T08, T10) có thể còn nhãn khác — khi đó thông số theo thứ tự hiển thị của trang.

Ví dụ sau thay đổi (dữ liệu công khai thật):

> **TOTO CS302DE2W** — Bàn cầu hai khối kèm nắp rửa ECOWASHER TCW07S. Giá 6.009.000 ₫. Kiểu lắp đặt: Hai khối; Tâm xả: 305 mm. Tư vấn: 0913 865 685.

## 6. Kiểm thử
Public `npm test` 166/166 (thêm 3 kiểm thử: hãng theo dữ liệu, bốn trạng thái, thông số theo nhóm) · `tsc` sạch · build đạt · bộ trình duyệt 80/80 (giao diện 0 px khác biệt).
