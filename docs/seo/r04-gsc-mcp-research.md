# R04 · Nghiên cứu công cụ Google Search Console cho Claude Code

Ngày: 17/12/2026 · Chỉ nghiên cứu. **Chưa cài, chưa cấp quyền Google, chưa đăng ký dịch vụ nào.**

## 1. Đề xuất duy nhất

| | |
|---|---|
| **Chọn** | **`acamolese/google-search-console-mcp`** (gói PyPI `mcp-google-search-console`, bản 4.0.0 ngày 14/11/2026) |
| Vì sao | Miễn phí, mã mở (MIT). Chỉ xin quyền **chỉ đọc** (`webmasters.readonly`): không có công cụ ghi nào, nên không thể gửi sitemap, yêu cầu lập chỉ mục hay đổi cài đặt. Kết nối thẳng Google, không qua máy chủ trung gian. 18 công cụ đủ cho từ khoá, lưu lượng, sitemap, kiểm tra lập chỉ mục từng URL. Có lệnh `doctor` kiểm tra cấu hình. Kết quả dạng bảng văn bản gọn (tác giả nêu khoảng 1/3 số token so với JSON; **chưa tự đo**) |
| Cài một dòng | `claude mcp add google-search-console --scope user -- uvx mcp-google-search-console==4.0.0` (cố định phiên bản) |

## 2. So sánh

| Tiêu chí | **acamolese** (chọn) | AminForou/mcp-gsc | LukeRenton | sarahpark | GSC Wizard |
|---|---|---|---|---|---|
| Mã mở / giá | MIT, miễn phí | MIT, miễn phí (có quảng bản trả phí) | MIT, miễn phí | MIT, miễn phí | Dịch vụ lưu trữ ngoài, **không mở**; giá: UNKNOWN |
| Quyền Google | Chỉ đọc, không có công cụ ghi | Mặc định chỉ đọc; bật cờ mới có ghi/xoá | **Bắt buộc quyền ghi** (`webmasters`) vì có `submit_sitemap` | Chỉ đọc | Qua dịch vụ của họ (khoá API) |
| Kết nối | Trực tiếp tới Google, chạy trên máy mình | Trực tiếp, chạy trên máy mình | Trực tiếp | Trực tiếp | **Qua máy chủ của hãng thứ ba** |
| Từ khoá / lưu lượng | Có (truy vấn, trang, thiết bị, quốc gia, so kỳ, so năm) | Có | Có (1 công cụ gộp) | Có | Có |
| Sitemap | Có (đọc) | Có (đọc; ghi cần cờ) | Có (đọc + ghi) | Có (đọc) | Có |
| Trạng thái lập chỉ mục | Có (kiểm từng URL và hàng loạt) | Có | Có | Có (kiểm từng URL) | Có |
| Phân tích sẵn (mất truy vấn, CTR thấp, giảm lưu lượng) | Có, tính ở phía máy chủ MCP — ít tốn token | Một phần | Ít | Ít | Có |
| Cách xác thực | OAuth một lần, tài khoản dịch vụ hoặc ADC | OAuth hoặc tài khoản dịch vụ | OAuth | ADC (cần gcloud) hoặc tài khoản dịch vụ | Khoá API |
| Độ chín (dữ liệu PyPI/npm, 17/12) | bản 3.0.0 từ 22/08/2026, bản mới nhất 4.0.0 ngày 14/11/2026; CI + trên 350 kiểm thử (tác giả nêu) | Bản 0.6.0 ngày 09/12/2026 (gói `mcp-search-console`) | Mới: bản 0.1.0 ngày 04/09/2026 | Bản 1.1.0 ngày 19/09/2026 | UNKNOWN |
| Số sao, lỗi mở, lịch sử bảo mật | **UNKNOWN** (phiên này không đọc được thống kê GitHub) | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN |

Loại: GSC Wizard (dữ liệu đi qua hãng thứ ba, không mở, chi phí chưa rõ) và LukeRenton (đòi quyền ghi). AminForou đủ tốt nhưng lớn hơn nhu cầu, có đường ghi/xoá và quảng cáo bản trả phí. sarahpark ít công cụ phân tích hơn.

## 3. Rủi ro còn lại và cách giảm
| Rủi ro | Giảm |
|---|---|
| Mã bên thứ ba chạy cùng thông tin Google | Quyền chỉ đọc do Google áp, dù mã xấu cũng không sửa được gì; cố định bản `==4.0.0`; trước khi cài, PM/Dev đọc nhanh mã nguồn bản đó |
| Khoá Google rò rỉ | Dùng **tài khoản dịch vụ** chỉ có quyền "Hạn chế" (Restricted) trên đúng một thuộc tính; thu hồi được bất kỳ lúc nào; không đưa khoá vào GitHub/trò chuyện |
| Dữ liệu Search Console có độ trễ 2–3 ngày, hàng tối đa theo giới hạn API | Ghi `data_through` (công cụ có sẵn) vào mỗi báo cáo |
| Phiên đám mây không có `uv`/mạng tới Google | Cần Owner mở mạng (mục 4, bước 5) hoặc chạy trên máy cá nhân |

## 4. Hướng dẫn tích hợp và việc Owner bắt buộc làm (một lần)

| # | Việc | Ai | Thời gian |
|---|---|---|---|
| 1 | **Duyệt** phương án này (chưa duyệt thì tôi không cài gì) | Owner | — |
| 2 | Vào Google Cloud Console, tạo dự án miễn phí, bật **Google Search Console API** | Owner (tài khoản Google đang sở hữu thuộc tính) | ~5 phút |
| 3 | Tạo **tài khoản dịch vụ**, tải khoá JSON | Owner | ~5 phút |
| 4 | Trong Search Console → Cài đặt → Người dùng và quyền, thêm email tài khoản dịch vụ với quyền **Hạn chế** cho `dongphugia.vn` (thuộc tính miền hoặc tiền tố URL) | Owner | ~2 phút |
| 5 | Lưu khoá JSON vào **bí mật của môi trường** Claude Code (không dán vào trò chuyện) và cho phép mạng tới `searchconsole.googleapis.com`, `oauth2.googleapis.com`, `www.googleapis.com`, `pypi.org`, `files.pythonhosted.org` | Owner (cài đặt môi trường) | ~5 phút |
| 6 | Bảo tôi chạy `claude mcp add …` ở trên và `gsc_doctor` để kiểm tra | Owner ra lệnh, tôi thực hiện | ~2 phút |
| (thay thế) | Nếu không thêm được tài khoản dịch vụ vào Search Console: dùng OAuth một lần trên máy cá nhân (nhớ **xuất bản** màn hình đồng ý, nếu để "Thử nghiệm" token hết hạn sau 7 ngày) | Owner | ~10 phút |

Sau khi xong: hỏi tôi "báo cáo SEO tuần này" — tôi lấy từ khoá, nhấp/hiển thị, sitemap, trạng thái lập chỉ mục của 60 URL ưu tiên và điền vào bảng giám sát #716. Mọi thao tác gửi sitemap hoặc yêu cầu lập chỉ mục vẫn do Owner làm tay trong Search Console (công cụ này không có quyền đó, và việc xuất bản SEO phải được cho phép riêng).

## 5. Nguồn (công khai, đọc ngày 17/12/2026)
README và trang gói của từng dự án: acamolese/google-search-console-mcp, AminForou/mcp-gsc, LukeRenton/google-search-console-mcp, sarahpark/google-search-console-mcp (GitHub); gói `mcp-google-search-console`, `mcp-search-console` (PyPI); `@sarahpark/…`, `@lukerent/…` (npm); danh bạ mcpservers.org cho GSC Wizard. Các nhận định về hiệu năng/token là lời của tác giả, chưa kiểm chứng. Không đọc được số sao/lỗi mở (GitHub API bị chặn trong phiên này).
