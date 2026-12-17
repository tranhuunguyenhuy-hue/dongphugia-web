# R04 · Đối thủ và bản đồ từ khoá TOTO / INAX

Ngày: 17/12/2026 · Đối thủ do Owner chỉ định: **tdm.vn** và **hita.com.vn**. Nghiên cứu chỉ dùng trang công khai, tốc độ thấp.

## 1. Đối thủ

| Đối thủ | Đã xác minh được | Chưa xác minh |
|---|---|---|
| **tdm.vn** (Tuấn Đức, TDM) | Sitemap: 951 URL danh mục, 12.019 URL sản phẩm (khoảng 3.020 có toto/inax). robots chặn `?page=`, sắp xếp, lọc. Trang sản phẩm: ~2.360 từ, 334 liên kết, có JSON-LD Product (có đánh giá sao) + BreadcrumbList. Trang danh mục: ~6.600 từ, 522 liên kết, JSON-LD ItemList. Có tag Google (GTM/gtag). Thẻ canonical **không có**. | Thứ hạng, lưu lượng, từ khoá thật |
| **hita.com.vn** | Bị Cloudflare chặn bằng màn hình xác thực "Just a moment…". **Không vượt qua** (không phù hợp quy tắc làm việc). Qua tìm kiếm công khai: là Công ty TNHH nội thất Hita, có trang TOTO cho khu vực TP.HCM. | Toàn bộ nội dung trang, thẻ, sitemap — **UNKNOWN** |
| meta.vn (dẫn đầu kết quả tìm kiếm mã model, ngoài danh sách Owner) | Trang sản phẩm ~1.700 từ, 206 liên kết, Offer, BreadcrumbList. Tiêu đề kiểu "Bồn cầu Toto CS302DE2 2 khối nắp cơ TCW07S - META.vn" | Lưu lượng |

### Điểm tdm.vn làm được mà ta thiếu / khác ta
| Điểm | tdm.vn | Đông Phú Gia (sau R04) |
|---|---|---|
| Trang danh mục theo hãng × loại (vd. `bon-cau-toto-2-khoi`, `bon-cau-inax`) | Có, rất nhiều | Chưa có trang riêng theo hãng; có lọc nhưng canonical trỏ về danh mục sạch |
| Nội dung dài trên danh mục | ~6.600 từ | Ít chữ; không chạy theo số lượng (nguyên tắc: không viết hàng loạt nội dung thấp giá trị) |
| Mô tả/tiêu đề | Có, kiểu "đại lý … TPHCM, Hà Nội" | Có (mới), dùng hãng + mã + tên + hotline |
| Dữ liệu giá cũ | Offer ghi "hết hàng" và hạn giá 01/01/2025 (lỗi thời) | Chỉ ghi giá khi mua được, không ghi tồn kho/đánh giá |
| Canonical | Không có | Có, sạch |

## 2. Bản đồ từ khoá (khung — số tìm kiếm là UNKNOWN)

Không có công cụ đo **lượng tìm kiếm** (số tìm trên Google). Đã đối chiếu với **dữ liệu hiển thị thật** của Search Console 90 ngày (`r04-gsc-findings.md`): truy vấn có hiển thị hầu hết là **mã model** (vd. `ms857dt10`, `caesar bf605a`, `inax ac504van`), thương hiệu "đông phú gia" (33 hiển thị) và **chưa có** từ khoá đầu như "bồn cầu toto". Mọi số "lượng tìm" khác: UNKNOWN.

| Nhóm từ khoá | Ví dụ | Trang đích | TOTO · INAX (17/12) | Ưu tiên |
|---|---|---|---|---|
| Từ đầu: hãng + loại | bồn cầu toto, bồn cầu inax, bệt toto | `/danh-muc/T01` (bồn cầu) | 297 · 220 | Cao |
| Từ đồng nghĩa | xí bệt, bàn cầu | Danh mục T01 (tiêu đề đã có "TOTO, INAX") | — | Cao |
| Nắp rửa điện tử | nắp rửa điện tử toto/inax | `/danh-muc/T02` | 21 · 22 | Trung bình |
| Lavabo, tủ chậu | chậu lavabo toto, tủ lavabo inax | `/danh-muc/T03` | 86 · 69 | Trung bình |
| Vòi, sen tắm | sen tắm toto, vòi lavabo inax | `/danh-muc/T04` | 1.916 · 186 | Cao (nhiều URL nhất) |
| Bồn tiểu, bidet | bồn tiểu toto | `/danh-muc/T06` | 22 · 18 | Thấp–TB |
| Gương, tủ gương | gương phòng tắm | `/danh-muc/T07` | 6 · 8 | Thấp |
| Phụ kiện phòng tắm | giá treo khăn toto | `/danh-muc/T08` | 81 · 45 | Trung bình |
| Phụ tùng thay thế | két nước, bộ xả toto | `/danh-muc/T10` | 398 · 585 | Cao (nhiều mã) |
| Nhóm T05, T09 | (chưa xác định nhãn nhóm trong phiên này) | T05, T09 | 131 · 10 / 7 · 3 | **UNKNOWN** |
| Đuôi dài: mã model | "CS351DT2", "CS302DE2" — **đã có hiển thị thật**: ms857dt10, caesar bf605a, inax ac504van, vg508, v839 | Trang sản phẩm (tiêu đề có hãng + mã) | 4.131 URL | **Cao nhất** — nơi meta.vn đang dẫn; dữ liệu Search Console xác nhận |
| Khuyến mãi | "toto giảm giá" | `/danh-muc/tat-ca?offer=sale` | 2.443 sản phẩm | Theo mùa |

Nhãn nhóm lấy từ dữ liệu công khai đã chụp (17/12); số lượng lấy từ API công khai đọc-chỉ.

## 3. Việc nên làm (xếp theo giá trị, không đổi URL tuỳ tiện)

1. **Mã model** (đã làm trong R04): tiêu đề `Hãng Mã · Tên — Đông Phú Gia`, mô tả có giá/thông số, Product + Breadcrumb. 
2. Quyết định có mở trang **hãng × loại** (vd. "Bồn cầu TOTO") bằng URL mới hay không — cần PM/Owner chốt, không tự đổi URL.
3. Mỗi danh mục đầu: một khối tư vấn ngắn có thật (cách chọn bồn cầu, so sánh TOTO/INAX), không viết hàng loạt.
4. Dùng danh sách ưu tiên recrawl (`docs/evidence/r04/priority-recrawl-urls.csv`, 60 URL giảm giá sâu, chia đều các nhóm).
