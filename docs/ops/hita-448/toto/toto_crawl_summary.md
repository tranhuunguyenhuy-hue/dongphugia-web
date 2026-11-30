# #448 · Giá Hita cho TOTO

> **HISTORICAL EVIDENCE** (kept for provenance; not an instruction). Current policy: [AGENTS.md](../../../../AGENTS.md); technical handbook: [PROJECT.md](../../../PROJECT.md); status of every document: [docs index](../../../README.md). Classified under Governance v2.0 ([#535](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535)): Hita price work (#448/#466/#470): decision and release evidence kept for provenance.

Báo cáo cập nhật lúc 2026-11-23T21:40:16.321Z. Phạm vi: đọc nguồn công khai và xuất dữ liệu để Owner duyệt.

## Kết quả

| Mục | Số SKU |
|---|---:|
| Inventory thiết bị vệ sinh TOTO trên DPG | 4.441 |
| DPG active, đưa vào danh sách ưu tiên | 2.057 |
| DPG inactive, crawl sau nhóm active | 2.384 |
| Có kết quả kiểm trong đợt này (active / inactive) | 4.441 (2.057 / 2.384) |
| SKU khớp đúng mã trên PDP, kể cả trang không công bố giá | 4.332 |
| SKU có giá đủ bằng chứng | 2.469 |
| Trong số giá mới, có giá gốc / khuyến mãi / voucher | 2.469 / 2.469 / 774 |
| SKU chưa có giá đủ bằng chứng | 1.972 |
| SKU chưa kiểm trong đợt crawl | 0 |

- `AMBIGUOUS`: 48
- `CONTACT`: 960
- `DISCONTINUED`: 307
- `EXACT`: 2.469
- `NOT_FOUND`: 2
- `UNKNOWN`: 655

Pilot #450: 7 requests, không bị chặn
Batch #461: 4441 SKU có checkpoint, hoàn tất

## Bằng chứng và phạm vi

- Inventory từ SELECT catalogue DPG Production, brand ID 1, danh mục `thiet-bi-ve-sinh`; các dòng theo trạng thái active. Không đọc khách hàng hay đơn hàng.
- Crawler Node fetch + Cheerio tái sử dụng #450 và batch #461, tuần tự, khoảng cách tối thiểu 1 giây. Kiểm SKU trên PDP, giá HTML và Offer JSON-LD. Dòng khớp ghi URL, giờ UTC, hạn Offer và điều kiện voucher nếu có.
- CSV chính có đủ 4.441 dòng inventory active và inactive. Tình trạng crawl theo từng SKU được ghi riêng. File inactive chỉ phục vụ đối soát trạng thái sản phẩm.
- Giá pilot cũ, nếu có, giữ giờ gốc và nhãn `STALE_PILOT_2026-11-22`. Giá rỗng, lỗi kỹ thuật và các SKU chưa xử lý được phân biệt trong CSV. Giá Hita có đủ bằng chứng vẫn chờ Owner duyệt.
- Không ghi cơ sở dữ liệu, không triển khai Production hoặc Staging. Offline crawler regression: 37/37.

## Tải file

- [CSV giá và trạng thái toàn bộ TOTO](toto_prices_review.csv)
- [CSV ngoại lệ](toto_exceptions.csv)
- [CSV inventory TOTO inactive](toto_inactive_inventory.csv)
