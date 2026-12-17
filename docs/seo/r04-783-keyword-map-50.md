# R04 · #783 — Chất lượng dữ liệu SEO và bản đồ 50 từ khoá

Ngày: 17/12/2026 · Mã Public nguồn: dongphugia-public (SHA ở checkpoint) · Dữ liệu GSC: 16/09–15/12/2026 (chỉ đọc).

## 1. Dữ liệu SEO đúng Catalogue (kiểm tra)

Nguyên tắc: mọi chuỗi SEO (tiêu đề, mô tả, canonical, JSON-LD) được dựng từ **cùng đối tượng chi tiết sản phẩm** mà trang dùng để hiển thị (`window.DPGProduct`); không có nguồn thứ hai. Không tạo hãng, giá, mã, thông số, tồn kho, đánh giá hay mô tả.

| Kiểm tra | Cách | Kết quả |
|---|---|---|
| Danh tính: hãng + mã nguyên văn trong tiêu đề, mô tả, JSON-LD (`sku`, `mpn`, `brand`) | Bộ kiểm `tests/e2e/seo-data-check.mjs`: 3 sản phẩm thật (TOTO, 3 nhóm: bồn cầu, lavabo, van sen âm tường) + 6 trạng thái suy ra từ chúng (không giá; có giá nhưng không mua; chỉ xem; không lập chỉ mục) = **9 mẫu** | **9/9 PASS** |
| Giá trong mô tả = giá dữ liệu; "Liên hệ báo giá" khi không giá; "Thông tin tham khảo" khi chỉ xem | như trên | PASS |
| Offer chỉ khi **mua được và có giá**; đúng giá, đơn vị VND; không `availability`, `priceValidUntil`, `aggregateRating`, `review`, `gtin` | như trên | PASS |
| Thông số trong mô tả = đúng nhãn và giá trị trang hiển thị; ≤ 160 ký tự; luôn giữ hotline | như trên + 3 kiểm thử đơn vị | PASS |
| Ảnh trong JSON-LD chỉ lấy từ ảnh của dữ liệu (https) | như trên | PASS |
| Breadcrumb: Trang chủ › nhóm (nhãn danh mục) › mã | như trên | PASS |
| Trang không lập chỉ mục / chỉ xem: không JSON-LD, `noindex` | như trên | PASS |
| Mô tả danh mục: hãng theo dữ liệu, khoảng giá của bộ lọc, số sản phẩm thật | 2 kiểm thử đơn vị + xem mẫu T01: "517 sản phẩm, giá từ 1.996.800 ₫ đến 312.461.600 ₫" | PASS |
| Hãng **INAX** trong mẫu sản phẩm thật | Mẫu thật chỉ có TOTO; INAX được kiểm bằng kiểm thử đơn vị dùng dữ liệu hãng khác | **UNKNOWN** (chưa có mẫu INAX thật ngoại tuyến) |
| Mẫu rộng trên Production (nhiều nhóm/hãng) | Không chạy: Production hiện chưa có mã R04 và đã tránh quét hàng loạt | **UNKNOWN** — chạy trên Staging sau khi PM xác nhận bàn giao |

Giao diện và dữ liệu hiển thị: giá/tên/mã trên trang và trong SEO cùng đọc từ một đối tượng; trình duyệt đã xác nhận giá 6.009.000 ₫ khớp ở 390/820/1440 (QA #779, 80/80).

## 2. Chính sách Google (chất lượng nội dung, chống spam) — cách R04 tuân thủ

| Nguyên tắc (tài liệu Google) | Áp dụng |
|---|---|
| Dữ liệu có cấu trúc phải phản ánh đúng nội dung trang | Offer chỉ khi trang bán (Mua ngay); không đánh giá/tồn kho; nhóm trạng thái ở mục 1 |
| Không tạo hàng loạt trang để thao túng thứ hạng (scaled content abuse) | Không tạo trang hãng×loại, không nội dung AI hàng loạt; trang đích của từ khoá là trang danh mục/sản phẩm có sẵn; mô tả chỉ lặp dữ liệu thật |
| Không ẩn văn bản/liên kết | Không có liên kết hay chữ ẩn; sitemap chỉ liệt kê trang thật |
| Trang riêng tư không vào chỉ mục | Staging/Admin/API/tìm kiếm/giỏ giữ `noindex`; robots chặn `/api/` |
Nguồn: Google Search Central — Spam policies; General structured data guidelines (tra cứu ngày 17/12/2026). Điều khoản cụ thể cho Product/Offer: chưa đối chiếu lại trực tuyến, **UNKNOWN**.

## 3. Bản đồ 50 từ khoá (14 có dữ liệu GSC, 36 chưa ghi nhận)

Lưu ý nguồn: tài liệu "Keyword Visibility Audit" của PM **không có trong GitHub mà phiên này đọc được**. Danh sách dưới đây do tôi dựng lại theo cùng cấu trúc (14 từ khoá có dữ liệu GSC 90 ngày + 36 từ khoá loại/hãng theo danh mục), mọi URL đích đều **có sẵn**. PM thay danh sách gốc vào `docs/evidence/r04/keyword-map-50.csv` nếu khác; mã nguồn không phụ thuộc danh sách này. Vị trí trung bình website 40,8 (7 ngày).

| # | Từ khoá | Nguồn | Nhấp / hiển thị / vị trí (90 ngày) | Trang đích (có sẵn) | Sitemap |
|---|---|---|---|---|---|
| 1 | đông phú gia | GSC | 8 / 33 / 5.55 | `/` | có |
| 2 | ms857dt10 | GSC | 0 / 12 / 81.67 | `/san-pham/MS857DT10%23XW` | có |
| 3 | inax ac504van | GSC | 0 / 7 / 44.86 | `/san-pham/AC-504VAN%2FBW1` | có |
| 4 | bồn cầu inax c 504vwn | GSC | 0 / 6 / 88.17 | `/san-pham/C-504VWN%2FBW1` | có |
| 5 | bồn cầu inax ac-989vn 1 khối | GSC | 0 / 3 / 92.67 | `/san-pham/AC-989VN` | có |
| 6 | bệt c504 inax | GSC | 0 / 3 / 71.0 | `/danh-muc/T01` | có |
| 7 | ac1011vn | GSC | 0 / 2 / 67.5 | `**không có trang**` | — |
| 8 | bệt inax 504van | GSC | 0 / 2 / 89.5 | `/san-pham/AC-504VAN%2FBW1` | có |
| 9 | c-504van | GSC | 0 / 2 / 83.0 | `/san-pham/C-504VAN%2FBW1` | có |
| 10 | cs901vt t53p100vr | GSC | 0 / 2 / 55.0 | `/san-pham/CS901VT%23NW1%2FT53P100VR` | có |
| 11 | ms857de4 | GSC | 0 / 2 / 21.5 | `/san-pham/MS857DE4%23XW` | có |
| 12 | toto tvlc101nsr | GSC | 0 / 2 / 47.0 | `/san-pham/TVLC101NSR` | có |
| 13 | phễu thoát sàn toto | GSC | 0 / 2 / 68.5 | `/san-pham/TVBA407` | có |
| 14 | ms857cdw23 | GSC | 0 / 2 / 37.5 | `/san-pham/MS857CDW23%23XW` | có |
| 15 | bồn cầu toto | kế hoạch | chưa ghi nhận | `/danh-muc/T01` | có |
| 16 | bồn cầu inax | kế hoạch | chưa ghi nhận | `/danh-muc/T01` | có |
| 17 | bồn cầu 1 khối toto | kế hoạch | chưa ghi nhận | `/danh-muc/T01` | có |
| 18 | bồn cầu 2 khối toto | kế hoạch | chưa ghi nhận | `/danh-muc/T01` | có |
| 19 | bồn cầu 1 khối inax | kế hoạch | chưa ghi nhận | `/danh-muc/T01` | có |
| 20 | bồn cầu 2 khối inax | kế hoạch | chưa ghi nhận | `/danh-muc/T01` | có |
| 21 | bồn cầu điện tử toto | kế hoạch | chưa ghi nhận | `/danh-muc/T01` | có |
| 22 | bồn cầu thông minh toto | kế hoạch | chưa ghi nhận | `/danh-muc/T01` | có |
| 23 | nắp rửa điện tử toto | kế hoạch | chưa ghi nhận | `/danh-muc/T02` | có |
| 24 | nắp rửa điện tử inax | kế hoạch | chưa ghi nhận | `/danh-muc/T02` | có |
| 25 | nắp bồn cầu inax | kế hoạch | chưa ghi nhận | `/danh-muc/T02` | có |
| 26 | chậu lavabo toto | kế hoạch | chưa ghi nhận | `/danh-muc/T03` | có |
| 27 | chậu lavabo inax | kế hoạch | chưa ghi nhận | `/danh-muc/T03` | có |
| 28 | tủ lavabo toto | kế hoạch | chưa ghi nhận | `/danh-muc/T03` | có |
| 29 | vòi lavabo toto | kế hoạch | chưa ghi nhận | `/danh-muc/T04.01` | có |
| 30 | vòi lavabo inax | kế hoạch | chưa ghi nhận | `/danh-muc/T04.01` | có |
| 31 | bộ sen tắm toto | kế hoạch | chưa ghi nhận | `/danh-muc/T04.02` | có |
| 32 | sen cây inax | kế hoạch | chưa ghi nhận | `/danh-muc/T04.02` | có |
| 33 | củ sen toto | kế hoạch | chưa ghi nhận | `/danh-muc/T04.03` | có |
| 34 | vòi xả bồn tắm toto | kế hoạch | chưa ghi nhận | `/danh-muc/T04.04` | có |
| 35 | tay sen toto | kế hoạch | chưa ghi nhận | `/danh-muc/T04.07` | có |
| 36 | vòi xịt vệ sinh toto | kế hoạch | chưa ghi nhận | `/danh-muc/T04` | có |
| 37 | bồn tắm toto | kế hoạch | chưa ghi nhận | `/danh-muc/T05` | có |
| 38 | bồn tắm inax | kế hoạch | chưa ghi nhận | `/danh-muc/T05` | có |
| 39 | bồn tiểu toto | kế hoạch | chưa ghi nhận | `/danh-muc/T06` | có |
| 40 | bồn tiểu inax | kế hoạch | chưa ghi nhận | `/danh-muc/T06` | có |
| 41 | gương phòng tắm inax | kế hoạch | chưa ghi nhận | `/danh-muc/T07` | có |
| 42 | phụ kiện phòng tắm toto | kế hoạch | chưa ghi nhận | `/danh-muc/T08` | có |
| 43 | phụ kiện phòng tắm inax | kế hoạch | chưa ghi nhận | `/danh-muc/T08` | có |
| 44 | giá treo khăn toto | kế hoạch | chưa ghi nhận | `/danh-muc/T08` | có |
| 45 | máy sấy tay toto | kế hoạch | chưa ghi nhận | `/danh-muc/T09` | có |
| 46 | két nước bồn cầu toto | kế hoạch | chưa ghi nhận | `/danh-muc/T10` | có |
| 47 | bộ xả bồn cầu inax | kế hoạch | chưa ghi nhận | `/danh-muc/T10.04` | có |
| 48 | nút nhấn xả toto | kế hoạch | chưa ghi nhận | `/danh-muc/T10` | có |
| 49 | van cấp nước toto | kế hoạch | chưa ghi nhận | `/danh-muc/T10.09` | có |
| 50 | thiết bị vệ sinh toto inax | kế hoạch | chưa ghi nhận | `/` | có |

### Nhận xét
- **13/14** từ khoá GSC có trang đích sẵn; **1** (`ac1011vn`) **không có trang** vì mã không có trong danh mục hiện hành — không tạo trang (D01-E); là việc dữ liệu Catalogue (R05).
- 11/14 trang đích là sản phẩm mã model: tiêu đề `Hãng Mã · Tên`, mô tả có giá/thông số, Product + Breadcrumb đã dựng đúng (mục 1); đây là nơi nhu cầu thật xuất hiện.
- 36 từ khoá đầu/loại dùng 10 trang nhóm và 7 trang nhóm con trong sitemap. Từ khoá hãng×loại ("bồn cầu toto" và "bồn cầu inax") **chung một trang** vì không tạo trang hãng×loại; tiêu đề trang liệt kê hãng theo dữ liệu. **Quyết định PM/Owner**: có mở trang hãng×loại (đòi nội dung thật, không làm hàng loạt) ở đợt sau không.
- Đây là bản đồ **trang đích**, không phải cam kết thứ hạng. Vị trí thấp ≠ lỗi lập chỉ mục (xem `r04-782-crawl-discovery.md`).
- Không có lượng tìm kiếm (UNKNOWN); chỉ có hiển thị thật của GSC.
