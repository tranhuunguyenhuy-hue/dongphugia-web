# R04 · #782 — Crawl & Discovery: vì sao Google chưa thu thập 4.085 URL

Ngày: 17/12/2026 · Mục tiêu kỹ thuật là gỡ nút thắt; **không** cam kết Google lập chỉ mục, không dùng lập chỉ mục làm điều kiện PASS.

## 1. Phân biệt các nguyên nhân (dữ liệu thật)

| Hiện tượng | Ý nghĩa | Bằng chứng |
|---|---|---|
| "Discovered – currently not indexed" / "URL is unknown to Google" | Google biết hoặc chưa biết URL nhưng **chưa thu thập** — không phải lỗi trang | Mẫu 8 sản phẩm: 1 đã lập chỉ mục, 2 phát hiện chưa thu thập, 5 chưa biết. Sitemap được Google tải 09/12 (4.159, 0 lỗi) |
| Trang đã thu thập đúng | Kỹ thuật trang đúng | Trang chủ, T01, T04: indexed, canonical Google = khai báo |
| Thứ hạng thấp (vị trí TB 40,8) | Khác với lỗi lập chỉ mục | Phần lớn hiển thị là mã model ở vị trí 40–95 |

## 2. Nút thắt kỹ thuật tìm được và đã xử lý

| # | Phát hiện | Đo | Xử lý trong R04 |
|---|---|---|---|
| 1 | Thẻ sản phẩm là nút, không có liên kết | Baseline: 0 liên kết sản phẩm ở danh mục | **Đã làm (#779)**: 48 liên kết thật mỗi trang, trang số `?page=N` thật |
| 2 | **Độ sâu phân trang**: bộ chọn trang chỉ có trang đầu, cuối, hai bên → muốn tới trang giữa phải bấm nhiều lần | T04 (88 trang): tối đa **44** bước; T10 (41 trang): 20; T01 (22 trang): 11. **2.976/4.131 sản phẩm (72%)** nằm sâu hơn 5 bước tính từ trang đầu của danh mục | **Mới**: sitemap liệt kê trang 2..N của 10 nhóm (**166 URL**, số trang tính từ số sản phẩm lập chỉ mục, không vượt số trang thật, tối đa 99). Googlebot vào thẳng trang nào cũng ≤ 2 bước tới sản phẩm. Không đổi giao diện |
| 3 | Nhóm con (vd. vòi lavabo, bộ sen) không có liên kết HTML | 14 nhóm con ≥ 50 sản phẩm | **Mới**: đưa vào sitemap (không thêm liên kết, giữ giao diện) |
| 4 | Liên kết sản phẩm chỉ xuất hiện sau khi chạy JavaScript | HTML gốc của danh mục: **0** liên kết sản phẩm (24 URL nằm trong JSON-LD ItemList) | **Đã xử lý (Owner duyệt S1, mục 7)**: liên kết sản phẩm và phân trang có href thật ngay trong HTML gốc |
| 5 | Biến thể (màu, cấu hình) | Đổi bằng nút trong trang, mỗi biến thể có URL tự chuẩn nhưng không có trong sitemap | **Giữ nguyên có chủ đích**: sitemap giữ một URL đại diện cho mỗi sản phẩm; không đưa biến thể thành liên kết để tránh nhân bản trang gần trùng |
| 6 | robots.txt | `Allow: /`, chỉ chặn `/api/`; `/a/*.js` và ảnh không bị chặn; Staging/Admin vẫn noindex | PASS, không đổi |
| 7 | Canonical, mã phản hồi, lọc | Bộ lọc/sắp xếp/tìm kiếm → canonical về danh mục sạch; trang ngoài phạm vi → noindex; 28/28 URL không phải sản phẩm: 200 | PASS (QA #779 kế thừa) |

## 3. Tốc độ phản hồi của máy chủ (rủi ro, chưa chứng minh)
Trong khi kiểm kê tôi gặp nhiều trang sản phẩm trả chậm (một lượt kiểm 18 giây, vài lượt hết thời gian chờ 60–75 giây) và thống kê vùng ngày 17/12 có đợt 503 (một phần do chính lượt kiểm của tôi). Máy chủ chậm khiến Google **giảm tốc độ thu thập** — có thể góp phần vào 4.085 URL chờ. Không đo diện rộng trên Production (chặn tải); cần đối chiếu tỉ lệ bộ nhớ đệm và thời gian phản hồi bằng công cụ giám sát (thuộc R02.1/Codex). **UNKNOWN**.

## 4. Quyết định cho PM
| # | Câu hỏi |
|---|---|
| S1 | **Đã được Owner duyệt và triển khai (mục 7)** |
| S2 | Đo thời gian phản hồi và tỉ lệ bộ nhớ đệm của `/san-pham/*` do Codex/R02.1 (không thuộc R04) |

## 5. Ưu tiên theo bộ 50 từ khoá
Trang đích của 50 từ khoá (`r04-783-keyword-map-50.md`) đều nằm trong sitemap, 14 mã model đã có đường tới từ trang danh mục; thứ tự yêu cầu lập chỉ mục thủ công (Owner, sau GO-PROD): trang chủ → T01 → T04.01–T04.04 → 11 sản phẩm TOTO/INAX có URL cũ đang hiển thị → còn lại.

## 6. Kiểm thử
Public `npm test`: 171/171 (thêm: trang phân trang trong sitemap, cổng Clean Index). Trình duyệt 80/80 kế thừa. Hiệu năng/giao diện không đổi (chỉ sitemap và mã trạng thái URL cũ).

## 7. S1 — liên kết sản phẩm và phân trang trong HTML gốc (Owner duyệt 17/12/2026, đã triển khai)

| Hạng mục | Trước | Sau | Bằng chứng |
|---|---|---|---|
| Liên kết sản phẩm trong HTML gốc của danh mục/danh mục hãng/hãng × nhóm | 0 | **24 mỗi trang** (một liên kết cho mỗi sản phẩm của trang), không trùng | Kiểm thử đơn vị + trình duyệt tắt JavaScript (4/4 PASS) |
| Liên kết phân trang trong HTML gốc | 0 (chỉ sinh bằng JavaScript) | `?page=N` thật theo đúng quy tắc của bộ chọn trang (trang đầu, cuối, hai bên, trước/sau), giữ `offer` | Kiểm thử đơn vị + trình duyệt |
| Liên kết sang trang hãng × nhóm | không có | Hàng liên kết văn bản dưới phân trang | Kiểm thử + trình duyệt |
| Giao diện sau khi runtime chạy | — | Danh sách thô được thay đúng bằng thẻ sản phẩm; bộ chọn trang cùng markup nên không đổi; 80/80 so sánh ảnh (390/820/1440) với hàng liên kết thương hiệu ẩn | `tests/e2e/seo-local.mjs` |
| Trang lọc/sắp xếp/tìm kiếm/ngoài phạm vi | — | Không gắn danh sách (canonical về trang sạch hoặc noindex) | Kiểm thử đơn vị |

Cách làm: hai điểm gắn (`<!--DPG:GRID-->`, `<!--DPG:PAGER-->`) trong khung trang danh mục; máy chủ điền danh sách liên kết tối giản và bộ chọn trang, runtime ghi đè khi khởi động (nó đã gán lại lưới và bộ chọn trang). Không SSR thẻ sản phẩm, không đổi Commerce.
Chi phí: khoảng 4–5 KB HTML thêm cho mỗi trang danh mục (24 liên kết), không truy vấn dữ liệu thêm; hiệu năng R02.1 **chưa đo Lighthouse** (chờ Staging) — **UNKNOWN**.
Phân trang sâu (mục 2, #2) vẫn được sitemap giải quyết; liên kết HTML nay là đường thứ hai.
