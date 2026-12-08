// Contact & Footer v1.0 (Owner-approved R03.3, design commit 2b754942): the single shared Public closing.
// Built from the pinned approved page, deterministically; every transform is asserted so a design change fails the build.
import { must, readDesign } from './transform.mjs'

const POLICY = ['van-chuyen-giao-nhan', 'thong-tin-hang-hoa', 'thong-tin-gia', 'dieu-kien-giao-dich', 'dieu-kien-kinh-doanh', 'chinh-sach-bao-mat']

export function closingR03(contact) {
  const src = readDesign('patterns/contact-footer-r03/index.html')
  const css = /<style>([\s\S]*?)<\/style>/.exec(src)?.[1]
  const block = /<div class="closing-r03">[\s\S]*<\/footer>\n<\/div>/.exec(src)?.[0]
  if (!css || !block) throw new Error('closing r03: source structure changed')

  // ---- CSS: the page-level resets are scoped to the closing so no other Public rule changes ----
  let style = must(css, '*{box-sizing:border-box}body{margin:0;font:400 15px/1.55 Lato,system-ui,sans-serif;color:#25343a;background:#fff}a{color:inherit;text-decoration:none}a:hover{text-decoration:underline;text-underline-offset:4px}a:focus-visible,summary:focus-visible{outline:2px solid #245fad;outline-offset:4px}h2,p{margin:0}svg{display:block;width:16px;height:16px;flex:none}',
    ':where(.closing-r03),:where(.closing-r03) *{box-sizing:border-box}.closing-r03{font:400 15px/1.55 Lato,system-ui,sans-serif;color:#25343a;background:#fff}:where(.closing-r03) a{color:inherit;text-decoration:none}:where(.closing-r03) a:hover{text-decoration:underline;text-underline-offset:4px}:where(.closing-r03) a:focus-visible,:where(.closing-r03) summary:focus-visible,:where(.closing-r03) input:focus-visible{outline:2px solid #245fad;outline-offset:4px}:where(.closing-r03) h2,:where(.closing-r03) p{margin:0}:where(.closing-r03) svg{display:block;width:16px;height:16px;flex:none}', 1, 'r03 css resets')
  style = must(style, '/patterns/home/assets/typography/', '/d/patterns/home/assets/typography/', 1, 'r03 font path')
  style += '.closing-r03 .contact-actions input{border:0;background:transparent;font:inherit;color:inherit;min-width:0;width:100%;outline:none}.closing-r03 .contact-secondary{cursor:text}#contact-preview-status{max-width:440px;margin:10px auto 0;font-size:13px;line-height:1.5;color:#25343a}#contact-preview-status a{text-decoration:underline;text-underline-offset:3px;font-weight:700}'

  // Release 01 #712: the closing heading uses the approved Homepage heading typography (`.hp-title` section heading: Gentium Plus 200,
  // clamp(28px,3.4vw,46px), line-height 1.16, tracking -.012em; at <=767px 1.18 / -.008em; italic accent in DPG Editorial Italic 500, Glacier 600). Same size at every
  // breakpoint as the Homepage section headings (`:is(#commerce-root,body)` outranks the shell's `#commerce-root h2` size); background, form/CTA and the two-line composition (accent on its own line) are unchanged.
  style += ':is(#commerce-root,body) .closing-r03 .contact-title{font-family:var(--dpg-semantic-typography-section-family,"Gentium Plus",Georgia,serif);font-size:clamp(28px,3.4vw,46px);font-weight:200;line-height:1.16;letter-spacing:-.012em;color:var(--dpg-primitive-color-palette-neutral-800,#282e30)}:is(#commerce-root,body) .closing-r03 .contact-title em{font-family:"DPG Editorial Italic","Gentium Plus",Georgia,serif;font-size:1em;font-weight:500;line-height:inherit;letter-spacing:inherit;margin-top:0;color:var(--dpg-primitive-color-palette-glacier-600,#1f5296)}@media(max-width:767px){:is(#commerce-root,body) .closing-r03 .contact-title{line-height:1.18;letter-spacing:-.008em}}'

  // ---- Markup: real Public routes, byte-exact logo/badge files instead of inline data URIs ----
  let html = block
  html = must(html, '/patterns/home/assets/closing-landscape-v1/', '/d/patterns/home/assets/closing-landscape-v1/', 2, 'r03 landscape')
  html = must(html, /<img src="data:image\/png;base64,[A-Za-z0-9+/=]+" alt="Đông Phú Gia – Đồng hành, Phát triển"/, '<img src="/d/patterns/contact-footer-r03/assets/logo.png" alt="Đông Phú Gia – Đồng hành, Phát triển" decoding="async" loading="lazy"', 1, 'r03 logo')
  html = must(html, /<img src="data:image\/png;base64,[A-Za-z0-9+/=]+" alt="Đã thông báo Bộ Công Thương"/, '<img src="/d/patterns/contact-footer-r03/assets/badge.png" alt="Đã thông báo Bộ Công Thương" decoding="async" loading="lazy"', 1, 'r03 badge')
  html = must(html, '<a href="/patterns/home/index.html">', '<a href="/">', 1, 'r03 home link')
  for (let n = 1; n <= 10; n++) {
    const id = `T${String(n).padStart(2, '0')}`
    html = must(html, `/patterns/unified-listing-uh02-r02/index.html?gn=${id}`, `/danh-muc/${id}`, 1, `r03 ${id}`)
  }
  html = must(html, '/patterns/articles/index.html', '/bai-viet', 1, 'r03 articles')
  for (const slug of POLICY) html = must(html, `https://www.dongphugia.vn/${slug}`, `/${slug}`, 1, `r03 policy ${slug}`)
  html = must(html, '<a href="https://www.dongphugia.vn/lien-he">Thông tin liên hệ</a>', '<a href="#cf-intake">Thông tin liên hệ</a>', 1, 'r03 contact link')
  html = must(html, '<a href="#cf-intake">Liên hệ tư vấn</a>', '<a href="tel:' + contact.hotline.tel + '">Liên hệ tư vấn</a>', 1, 'r03 consult link')
  // /ve-chung-toi has no Public page yet (flagged 302 in the redirect table): keep the approved Production destination, never a fake local page.
  html = must(html, '<div class="closing-r03">', '<div class="closing-r03" id="hp-closing">', 1, 'r03 anchor')
  // The preview form never sent anything. Public has no lead integration (call/Zalo only): the submit validates the number and shows the real channels, nothing is stored or transmitted.
  html = must(html, '<p id="contact-preview-status" role="status" hidden></p>', '<p id="contact-preview-status" role="status" aria-live="polite" hidden></p>', 1, 'r03 status')

  const script = `<script>(()=>{const groups=[...document.querySelectorAll('.closing-r03 .pure-group')],mobile=matchMedia('(max-width:767px)');function layout(){groups.forEach(g=>{g.open=!mobile.matches;g.querySelector('summary').tabIndex=mobile.matches?0:-1})}mobile.addEventListener('change',layout);layout()})();(()=>{const f=document.getElementById('contact-preview-form'),i=document.getElementById('contact-phone'),s=document.getElementById('contact-preview-status');if(!f)return;const call=(t)=>{s.hidden=false;s.textContent='';s.append(t+' ');const a=document.createElement('a');a.href='tel:${contact.hotline.tel}';a.textContent='${contact.hotline.label}';s.append(a)};f.addEventListener('submit',e=>{e.preventDefault();const v=i.value.replace(/[\\s().-]/g,'');if(!/^0[35789]\\d{8}$/.test(v)&&!/^\\+84[35789]\\d{8}$/.test(v)){i.setAttribute('aria-invalid','true');s.hidden=false;s.textContent='Vui lòng nhập số điện thoại di động Việt Nam hợp lệ.';i.focus();return}i.removeAttribute('aria-invalid');call('Chúng tôi chưa nhận thông tin qua biểu mẫu này, số điện thoại của bạn chưa được gửi hay lưu. Vui lòng gọi hotline')});i.addEventListener('input',()=>{i.removeAttribute('aria-invalid');s.hidden=true})})();</script>`
  return { style: `<style id="dpg-closing-r03">${style}</style>`, html: html + script }
}
