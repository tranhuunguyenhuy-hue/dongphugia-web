/* Public shell — approved contact/policy fixture, no actual writes. */
(()=>{'use strict';const pdpSkus=new Set(["TLG11201B","TLG11307BA","TBG11303V","TBG11304VA","CF-37AKV/BW1","CW-S15VN/BW1","TCW07S#W","CW-H17VN/BW1","TCF23410AAA#NW1","AC-2700VN/BW1","AL-2094VFC/BW1","CS302DE2#W","FBY1756PTGE#W","LT523S#XW"]);window.DPGPreviewRoutes=Object.freeze({pdpUrl:sku=>pdpSkus.has(sku)?'../product-detail/index.html?sku='+encodeURIComponent(sku):null});const $=id=>document.getElementById(id),footer=$('hp-closing');if(!footer)return;
const phone=$('hp-phone'),intake=$('cf-intake'),status=$('hp-contact-status');
function openIntake(){if(!phone||!intake)return;intake.open=true;phone.focus({preventScroll:true});intake.scrollIntoView({block:'center',behavior:'auto'})}
function followHash(){if(location.hash==='#cf-intake')requestAnimationFrame(()=>{intake.open=true;intake.scrollIntoView({block:'center',behavior:'auto'})})}
followHash();window.addEventListener('hashchange',followHash);
document.querySelectorAll('#review-header a[data-dpg-consult]').forEach(a=>{if(a.getAttribute('href')==='#cf-intake')a.addEventListener('click',e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();openIntake()})});
if(!footer.classList.contains('dpg-shared-footer'))return;
const policies=[["Chính hãng","Thông tin nguồn gốc và nhận diện sản phẩm."],["Bảo hành","Điều kiện bảo hành theo chính sách được xác nhận."],["Giao hàng","Phạm vi và chi phí giao hàng được xác nhận khi xử lý đơn."],["Lắp đặt","Thông tin dịch vụ lắp đặt và điều kiện áp dụng."],["Đổi trả","Điều kiện và quy trình đổi trả theo chính sách thực tế."],["Tư vấn","Hỗ trợ lựa chọn sản phẩm phù hợp."]],dialog=$('hp-policy-dialog');let origin=null;
window.DPGHomeClosing?.mount(footer);
footer.addEventListener('click',e=>{const p=e.target.closest('[data-hp-policy]');if(p){const v=policies[Number(p.dataset.hpPolicy)];if(!v)return;origin=p;$('hp-policy-name').textContent=v[0];$('hp-policy-text').textContent=v[1];dialog.showModal()}if(e.target.closest('[data-hp-consult]'))openIntake()});
$('hp-policy-close').addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>origin?.focus());
function contactDemo(){const value=phone.value.replace(/[\s().-]/g,'');if(!/^0[35789]\d{8}$/.test(value)&&!/^\+84[35789]\d{8}$/.test(value)){phone.setAttribute('aria-invalid','true');status.textContent='Vui lòng nhập số điện thoại di động Việt Nam hợp lệ.';phone.focus();return}phone.removeAttribute('aria-invalid');phone.value='';status.textContent='Kiểm tra định dạng thành công. Không gửi, lưu hoặc tiếp nhận thông tin thật.'}
$('hp-contact-send').addEventListener('click',contactDemo);phone.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();contactDemo()}});
})();