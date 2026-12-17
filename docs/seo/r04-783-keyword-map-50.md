# R04 · #783 — Dữ liệu SEO đúng Catalogue, danh mục TOTO/INAX và bản đồ 50 từ khoá

Ngày: 17/12/2026 · Mã Public nguồn: dongphugia-public (SHA ở checkpoint #779) · Danh sách 50 từ khoá: **đúng bản cố định của Owner/PM tại #783**, baseline GSC 09–15/12/2026 (không dùng danh sách dựng lại trước đó).

## 1. Dữ liệu SEO đúng Catalogue (kiểm tra)

Mọi chuỗi SEO được dựng từ **cùng đối tượng chi tiết sản phẩm/danh mục** mà trang dùng để hiển thị; không có nguồn thứ hai. Không tạo hãng, giá, mã, thông số, tồn kho, đánh giá hay mô tả.

| Kiểm tra | Cách | Kết quả |
|---|---|---|
| Danh tính hãng + mã trong tiêu đề, mô tả, JSON-LD (`sku`, `mpn`, `brand`); canonical = mã mã hoá đúng một lần | `tests/e2e/seo-data-check.mjs`: 3 sản phẩm TOTO thật (3 nhóm) + 6 trạng thái suy ra (không giá; có giá không mua; chỉ xem; không lập chỉ mục) = 9 mẫu | **9/9 PASS** |
| Giá trong mô tả = giá dữ liệu; "Liên hệ báo giá" / "Thông tin tham khảo"; Offer chỉ khi mua được và có giá; không availability/rating/gtin; ảnh từ dữ liệu; Breadcrumb; `noindex` | như trên | PASS |
| Thông số trong mô tả = đúng nhãn/giá trị trang hiển thị; ≤ 160 ký tự | như trên + kiểm thử đơn vị | PASS |
| Mô tả danh mục: hãng theo dữ liệu, số sản phẩm và khoảng giá thật (không nêu khoảng giá khi lọc theo hãng hoặc ở trang hãng) | kiểm thử đơn vị + mẫu T01 | PASS |
| Mẫu INAX thật ngoại tuyến | Mẫu thật chỉ có TOTO. INAX kiểm bằng kiểm thử đơn vị và bằng dữ liệu danh mục công khai (đếm, tên hãng) | **UNKNOWN** (chưa có chi tiết sản phẩm INAX thật để chạy bộ kiểm 9 mẫu; làm trên Staging) |
| Mẫu rộng trên Production | Không chạy (không quét tải) | **UNKNOWN** — làm trên Staging sau khi PM xác nhận R03 bàn giao |
| Chính sách Google (nội dung hữu ích, chống spam, dữ liệu có cấu trúc đúng nội dung) | Không tạo trang mỏng/rỗng/hàng loạt; mỗi trang thương hiệu có tiêu chí tối thiểu 10 sản phẩm; Offer chỉ khi trang bán; không liên kết/chữ ẩn (danh sách liên kết gốc là phần của trang, được runtime thay bằng đúng các thẻ đó) | PASS (Google Search Central — Spam policies, General structured data guidelines; điều khoản Product/Offer chưa đối chiếu trực tuyến: UNKNOWN) |

## 2. Hệ thống danh mục TOTO / INAX (triển khai trong R04)

| Loại trang | URL | Nội dung |
|---|---|---|
| Trang thương hiệu | `/thuong-hieu/TOTO`, `/thuong-hieu/INAX` | Trang thiết kế sẵn có; các ô nhóm trỏ thẳng tới trang hãng × nhóm khi đủ điều kiện (còn lại về danh mục), title/description có số sản phẩm thật, Breadcrumb + ItemList |
| Hãng × nhóm/loại | `/thuong-hieu/<HÃNG>/<loại>` (vd. `/thuong-hieu/TOTO/bon-cau`) | **Dùng lại trang danh mục**: cùng Catalogue, bộ lọc, giao diện và runtime; hãng là một phần của trang (không phải bộ lọc). Canonical tự chuẩn (`?page=N` khi không lọc, mọi bộ lọc/sắp xếp → URL sạch); title `Bồn cầu TOTO — Đông Phú Gia`; H1 cùng nhãn; Breadcrumb Trang chủ › Hãng › Nhóm; ItemList |
| Liên kết nội bộ | Trang hãng ↔ trang hãng × nhóm ↔ trang hãng khác cùng nhóm ↔ nhóm con (Vòi lavabo, Bộ sen tắm) | Hàng liên kết văn bản dưới phân trang ("Xem theo thương hiệu" ở danh mục; "Xem thêm" ở trang hãng); ô nhóm của trang thương hiệu; liên kết sẵn có từ trang chủ tới trang TOTO; trang INAX được liên kết từ các trang hãng × nhóm |
| Sitemap | 2 trang thương hiệu + 20 trang hãng × loại (trang 1) | Sinh từ số liệu Catalogue; trang phân trang của trang hãng có liên kết HTML nhưng không đưa vào sitemap (tránh thêm danh sách trùng sản phẩm) |

**Tiêu chí chọn/loại (không cần Owner duyệt trung gian):**
1. Hãng có thiết kế trang thương hiệu (TOTO, INAX); việc hãng có trang hay không do dữ liệu quyết định.
2. Loại có đường dẫn (nhóm T01–T10; nhóm con Vòi lavabo T04.01 và Bộ sen tắm T04.02 vì có từ khoá riêng).
3. Hãng có **≥ 10 sản phẩm lập chỉ mục** trong loại đó; dưới ngưỡng → trang không tồn tại (404), không vào sitemap, không được liên kết.
4. Không tạo trang cho biến thể lọc (1 khối/2 khối, đặt bàn/âm bàn…), không ma trận hãng × mọi nhóm con.

**Kết quả theo dữ liệu 17/12/2026:**

| Nhóm | TOTO | INAX | Trang |
|---|---:|---:|---|
| T01 Bồn cầu | 297 | 220 | 2 |
| T02 Nắp bồn cầu | 21 | 22 | 2 |
| T03 Chậu rửa & tủ lavabo | 86 | 69 | 2 |
| T04 Vòi & sen | 1.916 | 186 | 2 |
| ↳ T04.01 Vòi lavabo | 432 | 67 | 2 |
| ↳ T04.02 Bộ sen tắm | 245 | 30 | 2 |
| T05 Bồn tắm | 131 | 10 | 2 |
| T06 Bồn tiểu & bidet | 22 | 18 | 2 |
| T07 Gương & tủ gương | 6 | 8 | **loại** (< 10) |
| T08 Phụ kiện phòng tắm | 81 | 45 | 2 |
| T09 Máy sấy tay | 7 | 3 | **loại** (< 10) |
| T10 Phụ tùng & lắp đặt | 398 | 585 | 2 |
| **Hãng × loại** | | | **20 trang** (+ 2 trang thương hiệu = **22 trang mới**) |

INAX × Bồn tắm có đúng 10 sản phẩm (mức tối thiểu); nếu dữ liệu giảm dưới 10 trang tự biến mất khỏi sitemap và trả 404.

## 3. Bản đồ 50 từ khoá cố định → URL đích

Baseline GSC 09–15/12: 81 hiển thị, 7 nhấp, CTR 8,6%, vị trí TB 40,8. **14** từ khoá có dữ liệu (18 hiển thị, 0 nhấp, không có vị trí Top 10); **36** chưa ghi nhận trong bảng truy vấn GSC (**không** coi là 36 URL chưa index hay không có thứ hạng). 34 + 1 từ khoá danh mục/dòng sản phẩm đều có trang đích; 14/15 từ khoá mã sản phẩm có trang sản phẩm sẵn có; **1** ngoại lệ.

| # | Từ khoá (nguyên văn #783) | Nhóm | GSC 09–15/12 (hiển thị / vị trí) | URL đích | Ghi chú |
|---|---|---|---|---|---|
| 1 | thiết bị vệ sinh toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO` |  |
| 2 | thiết bị vệ sinh inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX` |  |
| 3 | bồn cầu toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/bon-cau` |  |
| 4 | bồn cầu inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/bon-cau` |  |
| 5 | bồn cầu 1 khối toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/bon-cau` | lọc theo kiểu 1 khối trong trang; không tạo trang riêng cho biến thể lọc |
| 6 | bồn cầu 1 khối inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/bon-cau` | lọc theo kiểu 1 khối trong trang; không tạo trang riêng cho biến thể lọc |
| 7 | bồn cầu 2 khối toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/bon-cau` | lọc theo kiểu 2 khối trong trang; không tạo trang riêng |
| 8 | bồn cầu 2 khối inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/bon-cau` | lọc theo kiểu 2 khối trong trang; không tạo trang riêng |
| 9 | bồn cầu thông minh toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/bon-cau` | nhóm Bồn cầu gồm bồn cầu điện tử; không có nhóm con riêng trong Catalogue |
| 10 | bồn cầu thông minh inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/bon-cau` | nhóm Bồn cầu gồm bồn cầu điện tử; không có nhóm con riêng trong Catalogue |
| 11 | nắp rửa điện tử toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/nap-bon-cau` | nắp rửa điện tử nằm trong nhóm Nắp bồn cầu |
| 12 | nắp rửa điện tử inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/nap-bon-cau` | nắp rửa điện tử nằm trong nhóm Nắp bồn cầu |
| 13 | lavabo toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/lavabo` |  |
| 14 | lavabo inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/lavabo` |  |
| 15 | lavabo toto đặt bàn | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/lavabo` | kiểu lắp là thuộc tính lọc, không tạo trang riêng |
| 16 | lavabo inax đặt bàn | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/lavabo` | kiểu lắp là thuộc tính lọc, không tạo trang riêng |
| 17 | lavabo toto âm bàn | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/lavabo` | kiểu lắp là thuộc tính lọc, không tạo trang riêng |
| 18 | lavabo inax âm bàn | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/lavabo` | kiểu lắp là thuộc tính lọc, không tạo trang riêng |
| 19 | vòi lavabo toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/voi-lavabo` | nhóm con Vòi lavabo |
| 20 | vòi lavabo inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/voi-lavabo` | nhóm con Vòi lavabo |
| 21 | sen tắm toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/bo-sen-tam` | nhóm con Bộ sen tắm |
| 22 | sen tắm inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/bo-sen-tam` | nhóm con Bộ sen tắm |
| 23 | sen cây toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/voi-sen` | không có nhóm con "sen cây" trong Catalogue; về nhóm Vòi & sen |
| 24 | sen cây inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/voi-sen` | không có nhóm con "sen cây" trong Catalogue; về nhóm Vòi & sen |
| 25 | sen nhiệt độ toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/voi-sen` | không có nhóm con riêng; về nhóm Vòi & sen |
| 26 | sen nhiệt độ inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/voi-sen` | không có nhóm con riêng; về nhóm Vòi & sen |
| 27 | bồn tắm toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/bon-tam` |  |
| 28 | bồn tắm inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/bon-tam` |  |
| 29 | bồn tiểu toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/bon-tieu-bidet` | nhóm Bồn tiểu & bidet |
| 30 | bồn tiểu inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/bon-tieu-bidet` | nhóm Bồn tiểu & bidet |
| 31 | phụ kiện phòng tắm toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO/phu-kien-phong-tam` |  |
| 32 | phụ kiện phòng tắm inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX/phu-kien-phong-tam` |  |
| 33 | giá thiết bị vệ sinh toto | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/TOTO` | ý định xem giá: trang thương hiệu hiển thị giá từng sản phẩm; không có trang "giá" riêng |
| 34 | giá thiết bị vệ sinh inax | cụm danh mục × hãng | chưa ghi nhận | `/thuong-hieu/INAX` | ý định xem giá: trang thương hiệu hiển thị giá từng sản phẩm; không có trang "giá" riêng |
| 35 | toto washlet | hãng + dòng sản phẩm | chưa ghi nhận | `/thuong-hieu/TOTO/nap-bon-cau` | Washlet là nắp rửa điện tử TOTO, nằm trong nhóm Nắp bồn cầu |
| 36 | ms857de4 | mã sản phẩm | 1 / 18 | `/san-pham/MS857DE4%23XW` |  |
| 37 | ms885cdw23 | mã sản phẩm | 1 / 25 | `/san-pham/MS885CDW23%23XW` |  |
| 38 | ms857cdw23 | mã sản phẩm | 1 / 59 | `/san-pham/MS857CDW23%23XW` |  |
| 39 | ms855de4 | mã sản phẩm | 1 / 68 | `/san-pham/MS855DE4%23XW` |  |
| 40 | ms857dt10 | mã sản phẩm | 2 / 86 | `/san-pham/MS857DT10%23XW` | URL mới đã được Google lập chỉ mục (17/12) |
| 41 | ms857dt8 | mã sản phẩm | 1 / 88 | `/san-pham/MS857DT8%23XW` |  |
| 42 | ms625cdw15 | mã sản phẩm | chưa ghi nhận | `/san-pham/MS625CDW15%23XW` |  |
| 43 | bfv1115s3c | mã sản phẩm | 1 / 31 | `/san-pham/BFV-1115S-3C` | có thêm biến thể BFV-1115S-3C-2 cùng sản phẩm |
| 44 | ac832vn | mã sản phẩm | 1 / 41 | `/san-pham/AC-832VN%2FBW1` |  |
| 45 | inax ac504van | mã sản phẩm | 1 / 50 | `/san-pham/AC-504VAN%2FBW1` | họ AC-504 có biến thể -2 |
| 46 | ac1011vn | mã sản phẩm | 2 / 67,5 | **không có trang** | KHÔNG có trang: mã không có trong Catalogue hiện hành (D01-E: không tạo trang thiếu dữ liệu) |
| 47 | c-504van | mã sản phẩm | 1 / 84 | `/san-pham/C-504VAN%2FBW1` | họ C-504 có biến thể -2 |
| 48 | bồn cầu inax c 504vwn | mã sản phẩm | 3 / 92,7 | `/san-pham/C-504VWN%2FBW1` | họ C-504 có biến thể -2 |
| 49 | al2398vfc | mã sản phẩm | 1 / 98 | `/san-pham/AL-2398VFC%2FBW1` |  |
| 50 | ac989vn | mã sản phẩm | 1 / 100 | `/san-pham/AC-989VN` |  |

### Ngoại lệ và nhận xét
- **`ac1011vn`** (2 hiển thị, vị trí 67,5): không có trang đích vì mã không có trong Catalogue; không tạo trang chỉ để phủ từ khoá (việc dữ liệu Catalogue, R05).
- Từ khoá kiểu lọc (1 khối/2 khối, thông minh, đặt bàn/âm bàn, sen cây, sen nhiệt độ) gộp theo cùng ý định vào trang hãng × nhóm gần nhất; ghi trong cột ghi chú.
- Từ khoá mã sản phẩm có biến thể (`C-504VAN`, `AC-504VAN`, `C-504VWN`, `BFV-1115S-3C`): đích là trang đại diện trong sitemap; biến thể là cùng sản phẩm.
- Trạng thái lập chỉ mục chỉ xác nhận khi có bằng chứng GSC: `ms857dt10` (URL sản phẩm mới) đã lập chỉ mục 17/12; các URL khác **UNKNOWN** hoặc đã kiểm "chưa biết/đã phát hiện chưa lập chỉ mục" (xem `r04-gsc-findings.md`). Phân biệt: trang đích chưa index ≠ trang đã index nhưng thứ hạng thấp ≠ chưa đủ dữ liệu.
- Không cam kết thứ hạng hay lập chỉ mục trước khi Google cập nhật; đo lại cùng 50 từ khoá sau phát hành theo mốc đã duyệt.
