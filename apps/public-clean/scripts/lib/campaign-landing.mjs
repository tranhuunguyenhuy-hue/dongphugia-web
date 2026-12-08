// Standalone campaign landing /uudaicuoinam2026/ (Design Lab preview source, commit 40346382) for Combined Staging.
// Original imagery is bundled locally (byte-identical to the Production campaign directory); the page is noindex and its form never submits.
import { must, readDesign } from './transform.mjs'

export function campaignLanding() {
  let html = readDesign('uudaicuoinam2026/index.html')
  const refs = html.split('https://www.dongphugia.vn/uudaicuoinam2026/img/').length - 1
  if (refs !== 33) throw new Error(`campaign landing: expected 33 image references, found ${refs}`)
  html = html.split('https://www.dongphugia.vn/uudaicuoinam2026/img/').join('/images/campaign-2026/')
  html = must(html, 'href="/components/cl05-r02/fonts.css"', 'href="/d/components/cl05-r02/fonts.css"', 1, 'campaign fonts')
  // The preview has no lead endpoint, and neither does Staging: assert it stays empty so a submission can never be sent from here.
  html = must(html, "SHEET_ENDPOINT: '',", "SHEET_ENDPOINT: '',", 1, 'campaign endpoint empty')
  html = must(html, 'Bản xem trước Design Lab: thông tin chưa được gửi.', 'Bản xem trước: thông tin chưa được gửi và không được lưu. Vui lòng gọi hotline 0913 865 685 hoặc 094 9349 949 để được tư vấn.', 1, 'campaign preview message')
  html = must(html, '<meta name="robots" content="noindex,nofollow">', '<meta name="robots" content="noindex,nofollow">', 1, 'campaign noindex')
  return html
}
