# CA-DI02 — Kiểm toán Catalogue, độ phủ 48 loại, bộ lọc Listing và biến thể (#647)

**Trạng thái:** bản kiểm toán Claude ghi nhận snapshot batch 166. Codex tiếp quản triển khai và tự kiểm thử theo [chỉ thị Owner](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/647#issuecomment-7417923806). Các đề xuất nguyên bản bên dưới là bối cảnh của snapshot. Chỉ thị Owner cho phép nhóm biến thể có căn cứ DPG và bổ sung loại có lý do trong 10 nhóm hiện hữu.
**Phạm vi:** chỉ đọc (SELECT). Không ghi TEST/Production, không đổi schema/runtime, không deploy, không crawl, không nhập lại dữ liệu, chi phí phát sinh $0.

| Mốc | Giá trị |
|---|---|
| Snapshot TEST | `uybumsnyqpwcidjxmfsv` · `dpg_catalog` · batch **166** (applied) · change_log max **131774** · chụp lúc 2026-12-04T15:38:15Z |
| Legacy Production | `bonxyxluzlxfkdetryoo` · `dpg_app` (chỉ SELECT) |
| Web `main` | `f9da5bf6` (#646) |
| Catalogue riêng | checkpoint `a1648a3` (chỉ đọc chỉ mục bằng chứng đã làm sạch) |
| Thiết kế | `dongphugia-design@edb09d2` · Listing v1.0.1 (Owner UAT PASS) · `uatFacetPlan` (48 loại, 155 ô facet) |

---

## 1. Tóm tắt điều hành

1. **Baseline của PM đã được tái lập đầy đủ.** Các số khớp gồm:
   - 6.394 Product vệ sinh (TOTO 4.257 / INAX 2.137), trong đó 5.985 current.
   - 6.861 SKU (không tính 26 SKU bếp).
   - 2.139 Card (TOTO 1.578 / INAX 561) và 2.184 option (1.903 mua được / 281 chỉ báo giá).
   - 3.846 Product current không công khai và 2.534 Product chưa có loại.
   - 30/48 loại công khai, 10/10 nhóm, 38 loại có dữ liệu.
   - Slot facet thiết yếu lọc được: **2.264/2.297**. Vật liệu: **1.330/2.184**.
2. **Đã giải thích toàn bộ 3.846 Product không công khai.** Mỗi Product có đúng một lý do chính:

   | Lý do chính | Số Product | Tỷ lệ |
   |---|---|---|
   | Chưa có loại | 2.534 | 66% |
   | Chờ kích hoạt (dữ liệu đã đạt nhưng SKU còn `held`) | 962 | 25% |
   | Thiếu media có thể giao | 285 | |
   | Chặn danh tính | 49 | |
   | Lý do khác | 16 | |

   Đây là chẩn đoán vì sao Product chưa hiện, không phải lỗi dữ liệu tuỳ chọn.
3. **Đòn bẩy lớn nhất là kích hoạt (P0-A).**
   - Có 1.323 SKU đã qua mọi cổng nhưng còn `held`: lớp A mua được 742, lớp B báo giá 445, R 111, X 25.
   - Nguyên nhân: bulk builder chỉ kích hoạt các dòng đang công khai trên legacy.
   - Trong 1.030 ID legacy liên kết với các SKU này, **874 có `is_active=false` nhưng 1.029 vẫn `publication=public`**. Điều này khớp nguyên tắc "legacy inactive ≠ discontinued" (Roadmap 4.14/6.8).
   - Kết quả nếu kích hoạt: **+829 Card**, +290 option trên Card cũ, thêm 6 loại, nâng lên **36/48 loại**.
4. **Rủi ro chính: trùng Card do biến thể hoàn thiện.**
   - 646/829 Card mới là "anh em" khác hoàn thiện của cùng một mẫu (ví dụ `TBG02302BA#*` đang hiện thành 7 Card riêng).
   - Nếu không gom: 2.968 Card. Nếu gom: 2.257 mẫu. Hiện tại là 2.139 Card trên 2.024 mẫu.
   - Vì vậy **P0-A phải đi cùng quyết định gom biến thể hoàn thiện chính hãng (P2-A, theo D16)**.
5. **Gán loại (P0-B và P0-C).**
   - Luật tên R2 cộng crosswalk subtype S đề xuất loại cho **1.338** Product: 548 thành phẩm và 790 linh kiện T10.
   - Tiềm năng **+1.211 Card** sau khi kích hoạt, nâng lên **40/48 loại**.
   - Còn 1.196 Product chưa giải quyết, phần lớn là linh kiện. Luật R3 sẽ đưa T10.12 lên, đạt **41/41 loại có trong nguồn**.
   - 7 loại không có Product nào trong nguồn TOTO/INAX (Z1). Việc hãng có bán các loại này hay không là **UNKNOWN**, vì phiên này không truy cập được catalogue chính hãng.
6. **Bộ lọc.**
   - Trên các loại đang công khai có 34 ô facet "quan trọng". Hiện chỉ **4 ô** đạt mức sẵn sàng (≥90% và ≥2 giá trị).
   - Chuẩn hoá giá trị TEST (P1-A) nâng lên 9 ô. Nhập facet legacy làm bằng chứng `dpg_legacy` (P1-B) nâng lên **16 ô**. Đây là con số dự kiến.
   - Các ô còn thiếu nguồn sẽ tự ẩn theo hợp đồng thiết kế (facet có ít hơn 2 giá trị thì ẩn), nên không cần đổi UI.
7. **Màu và hoàn thiện.**
   - Chỉ TOTO có Product nhiều SKU: 118 Product, 591 SKU.
   - Chỉ 13 Card có hơn 1 option, và chỉ 1 trong số đó có nhãn đầy đủ.
   - **Không có mã hex màu nào đã được xác minh.** Card thiết kế cần `màu nền` cho mỗi option. Ánh xạ tối thiểu để hiển thị trung thực là: mã hoàn thiện chính hãng → tên chính hãng → token màu do thiết kế sở hữu (khoảng 16 mã). Không dùng hex riêng cho từng SKU.

**Kế hoạch tối ưu:** P0-A+B (kèm P2-A) → P0-C/E → P1-A/B → P2-B/C → P3. Toàn bộ chạy trên pipeline patch-batch hiện có, chi phí $0, đảo ngược được.
**Dự kiến** (không cộng trùng): từ 30 lên **40–41 loại**, 10/10 nhóm, Card từ 2.139 lên khoảng 4.179 (chưa gom) hoặc ít hơn sau khi gom P2-A.

---

## 2. Kết quả A–E

| Mục | Tiêu chí | Kết quả | Bằng chứng |
|---|---|---|---|
| A1 | Snapshot được ghim, có ref/commit/batch, SQL tái lập | **PASS** | [01](../../../scripts/audit/ca-di02/sql/01-snapshot.sql) · [out/01](out/01-snapshot.json) |
| A2 | Đối soát Product/SKU/legacy/link theo brand, nhóm, 48 loại, trạng thái | **PASS** | [out/01](out/01-snapshot.json) · [matrix-48](matrix-48-type-brand.csv) · [out/01b](out/01b-legacy-baseline.json) |
| A2b | Đối chiếu 3.710 active của bộ 6.531 ID đã đóng băng | **UNKNOWN** | Danh sách ID nằm trong kho bằng chứng riêng. Nguồn hiện có 6.843 dòng (= 6.531 + 312), trong đó 3.846 active |
| A3 | 3.846 Product: một lý do chính và các lý do phụ chồng lấn, xếp theo giá trị thương mại | **PASS** | [02](../../../scripts/audit/ca-di02/sql/02-not-public-reasons.sql) · digest `0ba82183…` |
| A4 | Kiểm tra toàn quần thể trên mọi miền dữ liệu | **PASS** | [09](out/09-domain-checks.json) · [12](out/12-essential-slots.json) · [08a](out/08a-finish-config.json) |
| A5 | Kiểm tra ngữ nghĩa theo mẫu phân tầng | **PASS (giới hạn)** | Khoảng 70 mẫu phân loại theo tên, 0 lỗi (cận trên 95% ≈ 4,3%). S khớp 103/105 Product đã có loại. Đối chiếu với tài liệu chính hãng VN là **UNKNOWN** vì chưa truy cập được nội dung |
| B1 | Ma trận 48 loại × brand, tổng theo nhóm | **PASS** | [matrix-48-type-brand.csv](matrix-48-type-brand.csv) |
| B2 | Phân loại các loại có 0 Card | **PASS** | PUBLIC 30 · S1 6 · S2 4 · S3 1 · Z1 7 ([MANIFEST](MANIFEST.json)) |
| B3 | Kiểm tra catalogue chính hãng trước khi kết luận "không có" | **UNKNOWN** | Z1 chỉ có nghĩa "không có trong nguồn", không khẳng định hãng không bán |
| B4 | Luật gán loại, xung đột, mẫu số toàn bộ và thương mại | **PASS** | [05](out/05-untyped-r2-subtype.json) · [05b](out/05b-unresolved-profile.json) · [06](out/06-type-brand-matrix.json) |
| C1 | Ánh xạ ngược thiết kế → schema/dữ liệu, ma trận field/facet | **PASS** | [facet-matrix.csv](facet-matrix.csv) (155 ô) · [design-facet-plan.json](../../../scripts/audit/ca-di02/design-facet-plan.json) |
| C2 | Độ phủ, số giá trị, dữ liệu ngoài phần công khai, nguồn legacy | **PASS** | [07a](out/07a-attribute-dictionary.json) · [07b](out/07b-facet-coverage.json) · [07c](out/07c-legacy-spec-inventory.json) · [07d](out/07d-legacy-facet-candidates-toto-inax.json) |
| C3 | Hợp đồng OR trong một facet / AND giữa các facet, số Card riêng biệt, ô cho 0 kết quả | **PASS** | [11](out/11-facet-simulation.json): OR(1 khối, 2 khối) = 421; AND 305 = 299; T01 có 28/40 cặp giá trị cho 0 kết quả |
| C4 | Mô phỏng tác động hiện tại và dự kiến | **PASS** (T01, T04.x) / **DEFERRED** (các loại khác) | [11](out/11-facet-simulation.json) · [11b](out/11b-split-coverage.json) |
| C5 | Sắp xếp/phân trang và tích hợp Listing thật | **DEFERRED** | Không khẳng định tích hợp thật từ prototype. Hợp đồng sắp xếp do thiết kế quy định |
| D1 | Product↔SKU, nhãn, hoàn thiện, giá, ảnh, option held | **PASS** | [08a](out/08a-finish-config.json) · [08b](out/08b-finish-siblings-examples.json) · [09](out/09-domain-checks.json) |
| D2 | Ca mẫu TOTO/INAX (đơn, nhiều hoàn thiện, bộ, cấu hình, held) | **PASS** | `TLG09303V` · `TBG02302BA#*` · `TBG01001B` · `AC-G216VN/BKG↔/BW1` · `CS302DE2` |
| D3 | Ánh xạ tối thiểu để vẽ swatch trung thực | **PASS** (đề xuất) · hex đã xác minh: **0** | §4.3 |
| E | Kế hoạch hợp nhất, ma trận, backlog, SQL và digest | **PASS** | §3 · [backlog.csv](backlog.csv) · [MANIFEST.json](MANIFEST.json) |

---

## 3. Kế hoạch tối ưu hợp nhất

Chi tiết đầy đủ (baseline, mục tiêu, mẫu số, nguồn, phép biến đổi, QA, phụ thuộc, owner, rollback) nằm trong [backlog.csv](backlog.csv). Các nguyên tắc:

- Số dự kiến **chưa phải số thực**.
- Không cộng trùng: P0-B tính riêng phần Product chưa có loại. P2-A làm *giảm* số Card nhưng tăng option trên mỗi Card.

| Gói | Việc | Baseline → Mục tiêu (mẫu số) | Dự kiến | Công | Phụ thuộc |
|---|---|---|---|---|---|
| **P0-A** | Kích hoạt SKU lớp A/B đã đạt mọi cổng | 1.323 SKU ready nhưng held | +829 Card (chỉ lớp A: +385), +290 option, 30→36 loại | 1–1,5 ngày | **D-1**, đi cùng **D-2** |
| **P0-B** | Gán loại R2+S (sửa luật 63 trước khi áp) | 2.534 chưa có loại → 1.338 có loại | +1.211 Card, 36→40 loại | 2 ngày | P0-A |
| **P0-C** | Luật R3 cho linh kiện còn lại | 1.196 chưa giải quyết (942 có giá) | T10.12 lên công khai → 41/41 loại có trong nguồn; số Card UNKNOWN | 2–3 ngày | P0-B |
| **P0-E** | Xung đột danh tính và ngoại lệ mở | 49 Product + 67 ngoại lệ | tối đa +49 Card | 1–2 ngày | — |
| **P0-D/F** | Media đã có; dọn 16 ca lẻ | 285 + 16 | tối đa +285 (chỉ 11 có giá) | 1,5–2,5 ngày | — |
| **P1-A** | Chuẩn hoá giá trị TEST thành enum | 4/34 ô quan trọng đạt | 9/34 · bổ trợ 10/67 | 2 ngày | — |
| **P1-B** | Nhập facet legacy làm bằng chứng `dpg_legacy` | 28 ô LEGACY_CANDIDATE | 16/34 · bổ trợ 21/67 | 3–4 ngày | **D-6** |
| **P1-D** | Ngưỡng sizeClass | 3 ô | +3 ô | 0,5 ngày | **D-5** |
| **P1-C** | 36 ô thiếu nguồn: lấy từ tài liệu chính hãng đã lưu | — | UNKNOWN | UNKNOWN | quyền truy cập evidence lane · **DEFERRED** |
| **P2-A** | Gom biến thể hoàn thiện chính hãng (D16), giữ nguyên SKU/mã/giá, slug cũ chuyển 301 | 228 nhóm ứng viên, 268 Card | Sau P0-A: 2.968 → 2.257 Card (chỉ những nhóm có bằng chứng) | 3–5 ngày | **D-2**, đánh giá rủi ro D02 |
| **P2-B** | Nhãn hoàn thiện mặc định | 12/13 Card nhiều option thiếu nhãn; 100/591 SKU | 100% có nhãn | 2 ngày | P2-A |
| **P2-C** | Token swatch theo mã hoàn thiện | 0 swatch đã xác minh | khoảng 16 mã | 1–2 ngày | **D-3** |
| **P2-D** | Cấu hình là điều hướng, không đặt trên Card | 516 nhóm legacy | relation có bằng chứng | 2 ngày | P3-C |
| **P3** | Nội dung, ảnh hero, series, quan hệ, tài liệu | 167 Card có nội dung approved; hero = 0; series/relation = 0 | tuỳ năng lực duyệt | ≥ 5 ngày | không thuộc cổng trước 05 |

**Chung cho mọi gói:**
- Chi phí **$0**.
- Chạy qua patch batch và change_log hiện có. Replay phải là no-op.
- Rollback bằng patch nghịch, không phá huỷ dữ liệu. P2-A giữ Product gốc ở trạng thái archived.
- Phân công hiện hành là Codex triển khai và tự QA, PM nghiệm thu độc lập.
- Không thêm cổng công khai bắt buộc mới.

**Thay đổi hợp đồng tối thiểu (chỉ đề xuất, D-6):**
- Bổ sung khoảng 15 key vào từ điển thuộc tính (`attributes.mjs` và các dòng `attribute_def`) cho các facet legacy như Kiểu thoát, Loại nắp, Vị trí lắp vòi, Kiểu dáng…
- Không đổi schema bảng.

---

## 4. Phát hiện chính theo miền

### 4.1 Loại và độ phủ (B)

| Lớp | Loại |
|---|---|
| PUBLIC (30) | T01, T02, T03.01, T04.01–04, T04.06–07, T05, T06.01, T07.01, T08.01–06, T08.10, T09, T10.02, T10.04, T10.05, T10.07–11, T10.14a, T10.16 |
| S1 – có dữ liệu, chỉ bị chặn bởi kích hoạt (6) | T03.02, T08.07, T08.09, T10.06, T10.13, T10.15 |
| S2 – bị chặn bởi gán loại (4) | T10.01, T10.03, T10.14b, T10.14c |
| S3 – cần luật R3 (1) | T10.12 |
| Z1 – không có trong nguồn TOTO/INAX (7) | T03.03, T04.05, T06.02, T07.02, T08.08, T08.11, T08.12 |

- **Mẫu số:** toàn bộ = 48 loại; thương mại = 41 loại có trong nguồn.
- Mục tiêu ≥98% của UPC-D08 trên 48 loại **không đạt được nếu không có nguồn mới** (crawl/nhập mới nằm ngoài phạm vi). Trên 41 loại thì có thể đạt 100%.

### 4.2 Bộ lọc (C)

- **Trạng thái 155 ô facet:**
  - READY 5, NORMALISE 18, LEGACY_CANDIDATE 28, FINISH_P2 11, PARTIAL 4, NEEDS_PM_RULE 3 và NO_SOURCE 32.
  - Còn 54 ô NO_PUBLIC_CARDS: loại chưa có Card, hoặc ô thuộc loại chưa được ánh xạ.
- **Tách trường gộp:** `water_type` và `shower_function` đang gộp nhiều trục. P1-A cần tách chúng thành nhiệt độ / cảm ứng / kiểu lắp ([11b](out/11b-split-coverage.json)).
- **Giá trị ngoại lai:** tâm xả 470 và 280 mỗi giá trị chỉ có 1 Product. Thiết kế giữ "ẩn khi có ít hơn 2 giá trị", nên các giá trị này cần quy tắc gộp hoặc ẩn khi hiển thị theo ngữ cảnh.
- **"Lớp mạ (màu)" trên legacy:** là danh sách theo nhóm, không theo từng SKU, nên **không dùng được** cho facet hoàn thiện. Facet hoàn thiện lấy từ nhãn option (P2-B).

### 4.3 Hoàn thiện, màu và cấu hình (D)

- **Mã hoàn thiện:**
  - TOTO: `#BN #PN #BBR #BFG #PFG #PBR #MBL #XW #W #NW1 #SS`.
  - INAX: `/BW1 /SG9 /BKG`.
  - Có 228 nhóm "anh em" được phát hiện bằng hậu tố mã. Đây **chỉ là ứng viên**. Theo đặc tả, không được gom theo tiền tố mã khi thiếu bằng chứng chính hãng.
- **Option held trên Card công khai:** 78 Card mang 293 SKU hoàn thiện đang held (292 SKU có nhãn). P0-A sẽ đưa các SKU này lên.
- **Card thiết kế** (`edb09d2`, `pl-swatch`) cần cho mỗi option: `code`, `finish`, `price`, `color`.
  - TEST đã có `code` và `price`.
  - `finish` có cho 491/591 SKU.
  - `color`: **không có**.
  - 29 mã hex legacy do DPG tự đặt, chưa được hãng xác minh. Chỉ có thể dùng làm đầu vào cho thiết kế.
- **Cấu hình** (bộ/nắp/kích thước; 398 nhóm cấu hình và 90 nhóm seat_type trên legacy): giữ Card riêng và điều hướng ở PDP (D06), không đặt control trên Card.

### 4.4 Các miền khác (A)

- **Giá:** không có giá ≤ 0, không có sale > list, 1 giá dưới 100k, không có option "mua" mà thiếu giá. Voucher: 1.090 hợp lệ, 0 voucher ≥ giá.
- **Nội dung trên Card công khai:** approved 167, draft 1.354, chưa có 618. `install_guide` đang trống hoàn toàn (0).
- **Ảnh:** Card hero_grade = 0, chỉ 6 Card có từ 3 ảnh trở lên. Legacy CDN còn 17.313 ref chưa xác minh.
- **Series và quan hệ:** cả hai bằng 0 (legacy có 15.093 quan hệ và 22.872 tài liệu).
- **Trùng tiêu đề:** TOTO 347 nhóm, INAX 4 nhóm, phần lớn do biến thể hoàn thiện.

---

## 5. Quyết định cần PM/Owner

| # | Quyết định | Đề xuất |
|---|---|---|
| **D-1** | Chính sách P0-A: kích hoạt lớp A+B (+829) hay chỉ lớp A (+385) | **A+B**, theo UPC-D01/D07 và Roadmap 4.14/6.8. Loại trừ R/X. Đối chiếu 57 ID legacy đang DISCONTINUED trước khi kích hoạt |
| **D-2** | P2-A: gom biến thể hoàn thiện chính hãng thành 1 Card (D16), slug cũ chuyển 301 | **Gom**, chỉ với nhóm có bằng chứng chính hãng, làm trước hoặc cùng P0-A |
| D-3 | Nguồn màu swatch | Token thiết kế theo mã hoàn thiện (dongphugia-design), không dùng hex theo SKU |
| D-4 | Mẫu số cho mục tiêu loại | 41 loại có trong nguồn. 7 loại Z1 ghi là UNKNOWN |
| D-5 | Ngưỡng sizeClass (T02/T07.01/T09) | Có thể hoãn. Facet thiếu dữ liệu sẽ tự ẩn |
| D-6 | Mở rộng từ điển thuộc tính khoảng 15 key cho P1-B | Đồng ý, ở dạng PR riêng nhỏ |

---

## 6. Giới hạn

- **Kho bằng chứng riêng:** trang chính hãng, PDF và danh sách 6.531 ID đã đóng băng không truy cập được từ phiên này. Vì vậy B3, A2b, A5 (phần chính hãng) và P1-C là UNKNOWN hoặc DEFERRED.
- **Luật R2 số 63:** đang gán `bộ tủ chậu` vào T03.02, trong khi taxonomy là T03.03. Luật này khớp 0 dòng trong snapshot, nhưng phải sửa trước khi áp.
- **Độ phủ facet legacy** đo trên quần thể legacy (TOTO+INAX theo loại legacy), không đo trên Card TEST. Đây là con số dự kiến.
- **Crosswalk S** (656 subtype): md5 `4e4ad0dd…`, dạng chuỗi sắp xếp.
- **Phạm vi tích hợp:** không đánh giá tích hợp Listing thật. Các mô phỏng chỉ chạy bằng SQL trên TEST.

## 7. Tái lập

- 22 file SQL trong [`scripts/audit/ca-di02/sql/`](../../../scripts/audit/ca-di02/sql/), mỗi file có header ghi target và output. Tất cả chỉ là SELECT.
- Các tệp output chứa số tổng hợp, digest và một số mã sản phẩm hãng dùng làm ví dụ. Truy vấn 03b nhận danh sách 1.030 ID qua biến psql `ca_di02_legacy_ids`. Hai truy vấn 05 và 06 nhận danh sách `id:type` đã ghim từ kênh riêng qua biến psql `ca_di02_subtype_map`. Đối chiếu số mục và MD5 trong đầu truy vấn trước khi tái lập. Truy vấn 05a sinh danh sách riêng từ nguồn đọc được phép và chỉ được dùng cho phiên bản nguồn phù hợp. Các output lịch sử vẫn giữ nguyên.
- Dựng lại các ma trận ngoại tuyến:

  ```bash
  node scripts/audit/ca-di02/build-matrices.mjs
  ```

  Lệnh này đọc `out/*.json` và taxonomy-48, rồi ghi `matrix-48-type-brand.csv`, `facet-matrix.csv` và `MANIFEST.json` (sha256 của từng SQL và từng output).
