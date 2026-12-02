#!/usr/bin/env python3
"""Project CA (#618): manufacturer vs DPG media/PDF comparison on the SAME matched items (metadata only, no network).

Inputs (all local, private working files; nothing here is committed except this script and aggregate outputs):
  --mfr      manufacturer inventory from build-manufacturer-media.mjs (JSON, one entry per official page)
  --images   read-only DPG export of product_images:  [product_id, url('~' = https://dpg-products.b-cdn.net/), type, sort, alt]
  --docs     read-only DPG export of product_documents: [product_id, url('~H' = cdn.hita.com.vn, '~D' = dpg CDN), type, ext, size, name]
  --matched  TSV of trusted exact/adapter links: sku, brand, group, kind, mfr_code, is_option, page_url, legacy_id, match, option_img
Output: aggregate JSON on stdout (no raw URLs beyond a few representative examples).
"""
import argparse, collections, json, re, statistics

SHARED_MIN = 20  # a DPG image URL reused by this many distinct products is treated as shared non-product content


def dpg_class(url):
    n = url.lower()
    if 'dang-cap-nhat' in n or 'no-image' in n or 'placeholder' in n:
        return 'placeholder'
    if re.search(r'-bvkt\b|ban-ve|bvkt', n):
        return 'technical'
    if re.search(r'-avt\b', n):
        return 'primary'
    if re.search(r'-htt-\d+', n):
        return 'real_photo'
    return 'other'


def dpg_doc_class(name, url):
    n = (name or '').lower()
    if 'bảng giá' in n or 'price-list' in url:
        return 'price_list'
    if 'catalog' in n:
        return 'shared_catalog'
    if 'thông số kỹ thuật' in n:
        return 'spec_sheet'
    if 'lắp đặt' in n or 'hdlđ' in n or 'hdld' in n:
        return 'installation'
    if 'hướng dẫn sử dụng' in n or 'hdsd' in n:
        return 'user_manual'
    if 'bản vẽ 3d' in n:
        return 'cad_3d'
    if 'bản vẽ 2d' in n or url.endswith('.dwg'):
        return 'cad_2d'
    return 'other'


def stats(xs):
    xs = list(xs)
    if not xs:
        return {'n': 0}
    return {'n': len(xs), 'mean': round(sum(xs) / len(xs), 2), 'median': statistics.median(xs), 'max': max(xs), 'zero': sum(1 for x in xs if x == 0)}


def main():
    ap = argparse.ArgumentParser()
    for k in ('mfr', 'images', 'docs', 'matched'):
        ap.add_argument('--' + k, required=True)
    a = ap.parse_args()
    pages = json.load(open(a.mfr))
    by_url = {}
    for p in pages:
        by_url[p['canonical_url']] = p
        by_url[p['url']] = p
    imgs = json.load(open(a.images))
    docs = json.load(open(a.docs))
    rows = [l.rstrip('\n').split('\t') for l in open(a.matched)]
    rows = [dict(zip(['sku', 'brand', 'grp', 'kind', 'code', 'is_option', 'page', 'legacy', 'match', 'option_img'], r)) for r in rows]

    d_img = collections.defaultdict(list)
    use = collections.defaultdict(set)
    for pid, u, t, _s, _alt in imgs:
        d_img[pid].append((u, t))
        use[u].add(pid)
    d_doc = collections.defaultdict(list)
    for pid, u, t, ext, size, name in docs:
        d_doc[pid].append((u, t, name))

    per = []
    for r in rows:
        pg = by_url.get(r['page'])
        if pg is None:
            continue
        main = [i['url'] for i in pg['main']]
        placeholder_main = [u for u in main if re.search(r'no-image|dang-cap-nhat|placeholder', u, re.I)]
        main = [u for u in main if u not in placeholder_main]
        gallery = [i['url'] for i in pg.get('gallery', [])]
        opt = [r['option_img']] if r['option_img'] else []
        tech = [i['url'] for i in pg['description'] if i['role'] == 'technical']
        other = [i['url'] for i in pg['description'] if i['role'] != 'technical']
        m_photo = list(dict.fromkeys(main + gallery + opt))
        m = {'photo': m_photo, 'technical': list(dict.fromkeys(tech)), 'description': list(dict.fromkeys(other)), 'placeholder_only': bool(placeholder_main) and not m_photo,
             'option_exact': bool(opt) if r['is_option'] == 't' else True}
        lid = int(r['legacy'])
        d = collections.defaultdict(list)
        for u, t in d_img.get(lid, []):
            c = dpg_class(u)
            if c == 'other' and len(use[u]) >= SHARED_MIN:
                c = 'shared_nonproduct'
            if c == 'other' and t == 'primary':
                c = 'primary'
            d[c].append(u)
        d_photo = d['primary'] + d['real_photo'] + d['other']
        dd = collections.defaultdict(list)
        for u, t, name in d_doc.get(lid, []):
            dd[dpg_doc_class(name, u)].append(u)
        md = collections.defaultdict(list)
        for x in pg['documents']:
            if x.get('url'):
                md[x['type']].append(x['url'])
        per.append({'brand': r['brand'], 'grp': r['grp'], 'kind': r['kind'], 'is_option': r['is_option'] == 't', 'match': r['match'], 'm': m, 'd': dict(d), 'd_photo': d_photo, 'dd': dict(dd), 'md': dict(md)})

    out = {'denominator': {'matched_rows': len(rows), 'with_page': len(per)}}
    for scope, f in (('ALL', lambda x: True), ('TOTO', lambda x: x['brand'] == 'TOTO'), ('INAX', lambda x: x['brand'] == 'INAX'), ('items_not_parts', lambda x: x['kind'] != 'part'), ('parts', lambda x: x['kind'] == 'part')):
        s = [x for x in per if f(x)]
        if not s:
            continue
        o = {'n': len(s), 'options': sum(1 for x in s if x['is_option'])}
        mp = [len(x['m']['photo']) for x in s]
        dp = [len(x['d_photo']) for x in s]
        o['mfr_photos_per_item'] = stats(mp)
        o['dpg_photos_per_item'] = stats(dp)
        o['mfr_photos_incl_description'] = stats(len(x['m']['photo']) + len(x['m']['description']) for x in s)
        o['dpg_primary_only_items'] = sum(1 for x in s if len(x['d'].get('primary', [])) >= 1)
        o['dpg_real_photo_items'] = sum(1 for x in s if x['d'].get('real_photo'))
        o['mfr_items_with_photo'] = sum(1 for x in s if x['m']['photo'])
        o['dpg_items_with_photo'] = sum(1 for x in s if x['d_photo'])
        o['mfr_items_placeholder_only'] = sum(1 for x in s if x['m']['placeholder_only'])
        o['dpg_items_placeholder_or_none'] = sum(1 for x in s if not x['d_photo'])
        o['dpg_items_with_placeholder_row'] = sum(1 for x in s if x['d'].get('placeholder'))
        o['dpg_items_with_shared_nonproduct_row'] = sum(1 for x in s if x['d'].get('shared_nonproduct'))
        o['mfr_items_with_technical_drawing'] = sum(1 for x in s if x['m']['technical'])
        o['dpg_items_with_technical_drawing'] = sum(1 for x in s if x['d'].get('technical'))
        o['mfr_items_with_description_image'] = sum(1 for x in s if x['m']['description'])
        o['option_items_without_exact_option_image'] = sum(1 for x in s if x['is_option'] and not x['m']['option_exact'])
        o['both_have_photo'] = sum(1 for x in s if x['m']['photo'] and x['d_photo'])
        o['only_mfr_photo'] = sum(1 for x in s if x['m']['photo'] and not x['d_photo'])
        o['only_dpg_photo'] = sum(1 for x in s if not x['m']['photo'] and x['d_photo'])
        o['neither_photo'] = sum(1 for x in s if not x['m']['photo'] and not x['d_photo'])
        o['dpg_more_photos'] = sum(1 for x in s if len(x['d_photo']) > len(x['m']['photo']))
        o['mfr_more_photos'] = sum(1 for x in s if len(x['m']['photo']) > len(x['d_photo']))
        # unique URLs over the denominator
        o['unique_urls'] = {'mfr_photo': len({u for x in s for u in x['m']['photo']}), 'mfr_technical': len({u for x in s for u in x['m']['technical']}), 'mfr_description': len({u for x in s for u in x['m']['description']}),
                            'dpg_photo': len({u for x in s for u in x['d_photo']}), 'dpg_technical': len({u for x in s for u in x['d'].get('technical', [])})}
        o['mfr_photo_urls_shared_by_several_items'] = sum(1 for u, n in collections.Counter(u for x in s for u in x['m']['photo']).items() if n > 1)
        o['dpg_photo_urls_shared_by_several_items'] = sum(1 for u, n in collections.Counter(u for x in s for u in x['d_photo']).items() if n > 1)
        # documents (items with at least one of the type)
        types = ['spec_sheet', 'installation', 'user_manual', 'cad_2d', 'cad_3d']
        o['docs_items_with_type'] = {t: {'mfr': sum(1 for x in s if x['md'].get(t)), 'dpg': sum(1 for x in s if x['dd'].get(t))} for t in types}
        o['docs_items_with_any_core'] = {'mfr': sum(1 for x in s if any(x['md'].get(t) for t in types)), 'dpg': sum(1 for x in s if any(x['dd'].get(t) for t in types))}
        o['dpg_items_with_shared_catalog'] = sum(1 for x in s if x['dd'].get('shared_catalog'))
        o['dpg_items_with_price_list_pdf'] = sum(1 for x in s if x['dd'].get('price_list'))
        o['docs_unique_urls'] = {'mfr': len({u for x in s for t in types for u in x['md'].get(t, [])}), 'dpg': len({u for x in s for t in types for u in x['dd'].get(t, [])})}
        o['dpg_core_doc_hosts'] = dict(collections.Counter(('hita' if u.startswith('~H') else 'dpg_cdn' if u.startswith('~D') else 'other') for x in s for t in types for u in x['dd'].get(t, [])))
        out[scope] = o
    by = collections.defaultdict(list)
    for x in per:
        by[(x['brand'], x['grp'])].append(x)
    out['by_group'] = {f'{b}|{g}': {'n': len(v), 'mfr_photo_mean': round(sum(len(x['m']['photo']) for x in v) / len(v), 2), 'dpg_photo_mean': round(sum(len(x['d_photo']) for x in v) / len(v), 2),
                                    'mfr_zero': sum(1 for x in v if not x['m']['photo']), 'dpg_zero': sum(1 for x in v if not x['d_photo']),
                                    'mfr_tech': sum(1 for x in v if x['m']['technical']), 'dpg_tech': sum(1 for x in v if x['d'].get('technical'))} for (b, g), v in sorted(by.items())}
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
