# R04 · #698 — Bằng chứng trước / sau của gói SEO

Ngày: 17/12/2026 · Nhánh `release/r04` · Nền: `main` @ `d5b4758f6d22fa7fe4506827a0a1947b561a5b5a` · Mã Public nguồn: `dongphugia-public` — SHA bàn giao ở checkpoint mới nhất trên #779 (lần đầu `9557a10f…`, nền `65f7e4e1…`; lần 2 xem `r04-catalogue-seo-audit.md`). **Chưa phát hành, chưa kiểm trên Staging chung.**

## 1. Trước và sau (cùng phép đo)

| Hạng mục | Trước (trang thật 17/12) | Sau (bản ứng viên, chạy cục bộ với dữ liệu công khai thật) |
|---|---|---|
| Mô tả trang (meta description) | 0 | Có trên trang chủ, danh mục, sản phẩm, bài viết (≤160 ký tự) |
| Open Graph / Twitter | Không | Có |
| JSON-LD | Không có | Trang chủ: Organization + WebSite; sản phẩm: Product + BreadcrumbList; danh mục: ItemList; bài viết: Article |
| Tiêu đề sản phẩm | Thiếu hãng và mã | `Hãng Mã · Tên — Đông Phú Gia` (trình duyệt cập nhật tiêu đề giống máy chủ) |
| Thẻ sản phẩm trên danh sách | Nút, **0** liên kết `<a>` | **48** liên kết thật mỗi trang 24 sản phẩm × 2 |
| Phân trang | Nút | Liên kết `?page=N` thật (trang 2 và 22 có mặt) |
| Canonical `?offer=sale` | Trỏ `/danh-muc/tat-ca` (trả **404**) | Giữ `offer=sale|voucher` hợp lệ |
| URL sản phẩm viết thường | Canonical tự trỏ chính nó (trùng lặp) | Canonical về dạng mã chuẩn |
| Sản phẩm không được lập chỉ mục (`can_index=false`) | Không noindex | `noindex` *(thay đổi hành vi — cần PM xác nhận)* |
| Sitemap | 4.159 URL | Giữ 4.159 URL; loại trùng không phân biệt hoa/thường; loại mã xung đột (hiện 0 mã); không còn trang hãng gắn cứng |
| Giao diện | — | **0 px khác biệt** ở 18 tổ hợp trang × khổ 390/820/1440 |

Mẫu kiểm tra thật trước thay đổi (60 URL phân bố đều): 60/60 trả 200, 0 canonical lệch, 0 mô tả, 0 JSON-LD, 16 tiêu đề nằm trong nhóm trùng. (`docs/evidence/r04/audit-before-sample60.json`).

## 2. Kết quả kiểm thử

| Kiểm thử | Kết quả | |
|---|---|---|
| Repo Public: `npm test` | 169/169 (153 cũ + 16 mới) | **PASS** |
| Trình duyệt `analytics-local.mjs` (GA4) | 16/16 | **PASS** |
| Repo Public: build, `tsc --noEmit` | Sạch | **PASS** |
| Bộ kiểm trình duyệt `tests/e2e/seo-local.mjs` (Chromium, 390/820/1440, chạm + chuột + bàn phím) | 80/80 | **PASS** |
| Web: `build-clean-public.test.ts` | 5/5 | **PASS** |
| Web: `npm run lint` | 0 lỗi mới (40 lỗi đã biết) | **PASS** |
| Web: `npm run typecheck` | Thoát 0 | **PASS** |
| Web: `npm test` đầy đủ | 2.201 đạt, 2 lỗi trong `environment-worker-wrangler-deploy.test.ts` | **FAIL (đã có sẵn)** — cùng 2 lỗi trên `main` sạch (đã chạy lại với thay đổi được tạm cất) |
| CI `quality` trên đúng SHA đầu PR | Chưa chạy | **UNKNOWN** |
| Kiểm trên Staging chung | Chờ PM xác nhận Codex bàn giao | **DEFERRED** |
| Đối chiếu đầy đủ 4.159 URL | Chưa làm trên Production (xem `r04-measurement-inventory.md` mục 5) | **DEFERRED** |
| Đối chiếu sitemap ↔ cơ sở dữ liệu | Hàm bị từ chối quyền | **UNKNOWN** |

## 3. Việc cho PM quyết

| # | Nội dung |
|---|---|
| 1 | `can_index=false` → `noindex`: đã đối chiếu **khớp** chính sách 4.14 B, 0 sản phẩm bị ảnh hưởng hiện tại (xem kiểm kê); chỉ cần PM ghi nhận |
| 2 | ~~Tiêu đề nhóm "TOTO, INAX"~~ — đã chuyển sang lấy hãng từ dữ liệu (xem `r04-catalogue-seo-audit.md`) |
| 3 | Sau khi PR Public hợp nhất, cần đồng bộ lại mã vendored (SHA cố định đổi) |
| 4 | Sau khi R03 hợp nhất: đồng bộ `release/r04` với `main` mới, chạy lại kiểm thử |
| 5 | Staging chung phải giữ `noindex`; không đặt canonical trên Staging |

## 4. Phạm vi không đụng
CI/CD, Backup, cấu trúc cơ sở dữ liệu, nghiệp vụ Commerce, `release/r03`, TEST DB. Không GO-PROD. R05 giữ HOLD.

## 5. Tệp thay đổi
`apps/public-clean/**` (đồng bộ từ nguồn, kể cả `src/render/seo.ts` mới) · `scripts/seo/audit-sitemap.mjs` · `docs/seo/*` · `docs/evidence/r04/*`.

## 6. Đợt tiếp theo (Year-End Plan, 17/12)
Thêm: sitemap có trang loại con (nhóm có ≥ 2 loại con, mỗi loại ≥ 8 sản phẩm; số lượng đọc từ danh mục, bộ nhớ đệm cùng sitemap), mô tả danh mục có khoảng giá của bộ lọc, runtime GA4 (chỉ nạp khi có mã đo). Bằng chứng GSC: `r04-gsc-findings.md`; số liệu nền và tiêu chí: `r04-indexing-monitoring.md`. QA kế thừa: Public 166/166 và trình duyệt 80/80 chạy lại sau thay đổi (80/80), chỉ thêm kiểm thử cho phần mới.

## 7. Hoàn thiện R04 (#781–#783, 17/12/2026)
- **#781**: D01-E áp dụng (404 thay cho 302/410 khi không có trang thay thế; 301 TOTO/INAX giữ nguyên; lỗi danh mục tạm → 503), cổng Clean Index, sitemap 4.339 URL — `r04-781-clean-index.md`.
- **#782**: điểm nghẽn độ sâu phân trang (72% sản phẩm sâu > 5 bước) xử lý bằng sitemap; rủi ro còn lại: liên kết sản phẩm cần JavaScript, tốc độ máy chủ — `r04-782-crawl-discovery.md`.
- **#783**: kiểm tra dữ liệu SEO 9/9, bản đồ 50 từ khoá — `r04-783-keyword-map-50.md`.
- **GA4 tách khỏi R04** (`r04-measurement-inventory.md` §3.3b). Public `npm test` 171/171 sau khi bỏ GA4 và thêm kiểm thử #781/#782; trình duyệt 80/80 kế thừa (kiểm tra lại ở SHA bàn giao).

## 8. Quyết định Owner bổ sung (17/12/2026): S1, danh mục hãng, gỡ nội dung
- **#781**: gỡ `/ve-chung-toi` và bài viết gạch ốp lát (404, bản lưu giữ trong `docs/evidence/r04/retired-content/`); sitemap **4.360** URL; mẫu số lập chỉ mục 4.131 sản phẩm.
- **#782 S1**: 24 liên kết sản phẩm + liên kết phân trang thật trong HTML gốc (trình duyệt tắt JavaScript PASS).
- **#783**: hệ thống danh mục TOTO/INAX (2 trang thương hiệu + 20 trang hãng × loại, ≥ 10 sản phẩm); đúng danh sách 50 từ khoá cố định của Owner, 14/15 mã có trang sản phẩm, 1 ngoại lệ (`ac1011vn`).
- QA: Public `npm test` 175/175 · trình duyệt 80/80 (so sánh ảnh; hàng liên kết thương hiệu được ẩn khi so để chứng minh phần còn lại 0 px) · `brand-local` 27/27 (tắt/bật JavaScript, 390/820/1440, phân trang, ô nhóm) · web lint/typecheck/vitest nhóm Public.
