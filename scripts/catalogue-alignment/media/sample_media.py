#!/usr/bin/env python3
"""Project CA (#618): representative FILE checks for the manufacturer-vs-DPG media audit.

Plans a seeded, stratified sample from the same matched items, downloads ONLY the sampled files (sequential; >= 1.2 s
between requests to a manufacturer host), measures them with Pillow (format, pixel size, bytes, alpha, border
whiteness, content fill, exact hash, 64-bit difference hash) and writes contact sheets for a human visual check
(watermarks, framing, background). Files are untrusted data: they go to their own directory and are only opened by
Pillow; nothing from them is executed. Raw files and sheets stay in private working storage.

  python3 -I sample_media.py plan  --mfr M --images I --matched T --per-brand 50 --seed 618 --out plan.json
  python3 -I sample_media.py fetch --plan plan.json --dir files/ --out fetched.json
  python3 -I sample_media.py measure --fetched fetched.json --dir files/ --out measured.json [--sheet-dir sheets/]
"""
import argparse, collections, hashlib, json, os, random, re, statistics, subprocess, sys, time
from urllib.parse import quote

DPG_CDN = 'https://dpg-products.b-cdn.net/'
UA = 'Mozilla/5.0 (compatible; catalogue-research; manual run)'


def dpg_url(u):
    return DPG_CDN + u[1:] if u.startswith('~') else u


def host(u):
    return re.sub(r'^https?://([^/]+)/.*', r'\1', u)


def dclass(u):
    n = u.lower()
    if 'dang-cap-nhat' in n or 'no-image' in n:
        return 'placeholder'
    if 'bvkt' in n or 'ban-ve' in n:
        return 'technical'
    if '-avt' in n:
        return 'primary'
    if re.search(r'-htt-\d+', n):
        return 'real_photo'
    return 'other'


def plan(a):
    rnd = random.Random(a.seed)
    pages = json.load(open(a.mfr))
    by_url = {}
    for p in pages:
        by_url[p['canonical_url']] = p
        by_url[p['url']] = p
    imgs = collections.defaultdict(list)
    use = collections.defaultdict(set)
    for pid, u, t, s, alt in json.load(open(a.images)):
        imgs[pid].append((u, t, s))
        use[u].add(pid)
    rows = [dict(zip(['sku', 'brand', 'grp', 'kind', 'code', 'is_option', 'page', 'legacy', 'match', 'option_img'], l.rstrip('\n').split('\t'))) for l in open(a.matched)]
    rows = [r for r in rows if r['kind'] != 'part']
    out = {'seed': a.seed, 'items': []}
    for brand in ('TOTO', 'INAX'):
        pool = [r for r in rows if r['brand'] == brand]
        groups = collections.defaultdict(list)
        for r in pool:
            groups[r['grp']].append(r)
        chosen = []
        # proportional allocation with at least 2 per group, deterministic
        total = len(pool)
        for g, lst in sorted(groups.items()):
            k = max(2, round(a.per_brand * len(lst) / total))
            rnd.shuffle(lst)
            chosen += lst[:k]
        rnd.shuffle(chosen)
        for r in chosen[:a.per_brand]:
            pg = by_url[r['page']]
            m_main = [i['url'] for i in pg['main'] if not re.search(r'no-image|placeholder', i['url'], re.I)]
            m_photo = ([r['option_img']] if r['option_img'] else []) + m_main + [i['url'] for i in pg.get('gallery', [])]
            m_tech = [i['url'] for i in pg['description'] if i['role'] == 'technical']
            m_desc = [i['url'] for i in pg['description'] if i['role'] != 'technical']
            d = collections.defaultdict(list)
            for u, t, s in imgs.get(int(r['legacy']), []):
                c = dclass(u)
                if c == 'other' and len(use[u]) >= 20:
                    c = 'shared_nonproduct'
                d[c].append(u)
            out['items'].append({'brand': brand, 'grp': r['grp'], 'sku': r['sku'], 'code': r['code'], 'legacy': r['legacy'], 'is_option': r['is_option'] == 't', 'match': r['match'],
                                 'mfr_photo': m_photo[:1], 'mfr_technical': m_tech[:1], 'mfr_description': m_desc[:1],
                                 'dpg_primary': d['primary'][:1] or d['other'][:1], 'dpg_real_photo': d['real_photo'][:1], 'dpg_technical': d['technical'][:1], 'dpg_shared': d['shared_nonproduct'][:1],
                                 'dpg_counts': {k: len(v) for k, v in d.items()}})
    json.dump(out, open(a.out, 'w'), ensure_ascii=False, indent=1)
    print('PLAN items', len(out['items']), 'files', sum(1 for it in out['items'] for k in ('mfr_photo', 'mfr_technical', 'mfr_description', 'dpg_primary', 'dpg_real_photo', 'dpg_technical', 'dpg_shared') for _ in it[k]))


def fetch(a):
    plan_ = json.load(open(a.plan))
    os.makedirs(a.dir, exist_ok=True)
    todo = []
    for it in plan_['items']:
        for k in ('mfr_photo', 'mfr_technical', 'mfr_description', 'dpg_primary', 'dpg_real_photo', 'dpg_technical', 'dpg_shared'):
            for u in it[k]:
                todo.append((k, dpg_url(u)))
    uniq = list(dict.fromkeys(u for _, u in todo))
    res = json.load(open(a.out)) if os.path.exists(a.out) else {}
    last = {}
    for u in uniq:
        if u in res:
            continue
        fn = hashlib.sha256(u.encode()).hexdigest() + '.bin'
        path = os.path.join(a.dir, fn)
        h = host(u)
        if h != 'dpg-products.b-cdn.net':
            wait = 1.2 - (time.time() - last.get(h, 0))
            if wait > 0:
                time.sleep(wait)
        else:
            time.sleep(0.1)
        t0 = time.time()
        p = subprocess.run(['curl', '-sS', '-m', '40', '--max-filesize', '12000000', '-A', UA, '-L', '-o', path, '-w', '%{http_code} %{size_download} %{content_type}', u.replace(' ', '%20')], capture_output=True, text=True)
        last[h] = time.time()
        parts = (p.stdout or '').split(' ', 2)
        res[u] = {'file': fn, 'status': int(parts[0]) if parts and parts[0].isdigit() else 0, 'bytes': int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 0, 'ctype': parts[2] if len(parts) > 2 else '', 'err': (p.stderr or '')[:120], 'ms': int((time.time() - t0) * 1000)}
        json.dump(res, open(a.out, 'w'))
    print('FETCH files', len(res), 'ok', sum(1 for v in res.values() if v['status'] == 200), 'bytes', sum(v['bytes'] for v in res.values()))


def dhash(img, size=8):
    g = img.convert('L').resize((size + 1, size))
    px = list(g.getdata())
    bits = 0
    for y in range(size):
        for x in range(size):
            bits = (bits << 1) | (1 if px[y * (size + 1) + x] > px[y * (size + 1) + x + 1] else 0)
    return bits


def ham(a, b):
    return bin(a ^ b).count('1')


def measure_file(path):
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = 80_000_000
    with Image.open(path) as im:
        im.load()
        fmt, size, mode = im.format, im.size, im.mode
        has_alpha = 'A' in im.getbands() or (mode == 'P' and 'transparency' in im.info)
        rgba = im.convert('RGBA')
        w, h = rgba.size
        bg = Image.new('RGBA', rgba.size, (255, 255, 255, 255))
        flat = Image.alpha_composite(bg, rgba).convert('RGB')
        small = flat.resize((min(w, 200), min(h, 200)))
        sw, sh = small.size
        px = small.load()
        border = [px[x, 0] for x in range(sw)] + [px[x, sh - 1] for x in range(sw)] + [px[0, y] for y in range(sh)] + [px[sw - 1, y] for y in range(sh)]
        white = sum(1 for p in border if min(p) >= 240) / len(border)
        # content bounding box = pixels not near white
        xs, ys = [], []
        for y in range(sh):
            for x in range(sw):
                if min(px[x, y]) < 235:
                    xs.append(x)
                    ys.append(y)
        fill = ((max(xs) - min(xs) + 1) * (max(ys) - min(ys) + 1)) / (sw * sh) if xs else 0.0
        transparent_border = None
        if has_alpha:
            a = rgba.resize((min(w, 200), min(h, 200))).getchannel('A')
            ap = a.load()
            b2 = [ap[x, 0] for x in range(sw)] + [ap[x, sh - 1] for x in range(sw)] + [ap[0, y] for y in range(sh)] + [ap[sw - 1, y] for y in range(sh)]
            transparent_border = sum(1 for v in b2 if v < 16) / len(b2)
        return {'format': fmt, 'w': w, 'h': h, 'mode': mode, 'alpha': bool(has_alpha), 'transparent_border': transparent_border, 'white_border': round(white, 3), 'fill': round(fill, 3), 'dhash': dhash(im)}


def measure(a):
    fetched = json.load(open(a.fetched))
    out = {}
    for u, f in fetched.items():
        if f['status'] != 200:
            out[u] = {'ok': False, 'status': f['status']}
            continue
        path = os.path.join(a.dir, f['file'])
        try:
            m = measure_file(path)
            m['sha256'] = hashlib.sha256(open(path, 'rb').read()).hexdigest()
            m['bytes'] = f['bytes']
            m['ok'] = True
            out[u] = m
        except Exception as e:  # unreadable or not an image
            out[u] = {'ok': False, 'status': 200, 'err': type(e).__name__, 'ctype': f['ctype']}
    json.dump(out, open(a.out, 'w'))
    print('MEASURE', sum(1 for v in out.values() if v['ok']), 'of', len(out))
    if a.sheet_dir:
        sheets(a, out)


def sheets(a, meas):
    from PIL import Image, ImageDraw
    plan_ = json.load(open(a.plan))
    fetched = json.load(open(a.fetched))
    os.makedirs(a.sheet_dir, exist_ok=True)
    T = 260

    def thumb(url):
        if not url:
            return Image.new('RGB', (T, T), (200, 200, 200))
        u = dpg_url(url)
        f = fetched.get(u)
        if not f or f['status'] != 200 or not meas.get(u, {}).get('ok'):
            return Image.new('RGB', (T, T), (255, 200, 200))
        im = Image.open(os.path.join(a.dir, f['file'])).convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(bg, im).convert('RGB')
        im.thumbnail((T, T))
        c = Image.new('RGB', (T, T), (235, 235, 235))
        c.paste(im, ((T - im.width) // 2, (T - im.height) // 2))
        return c

    for brand in ('TOTO', 'INAX'):
        its = [i for i in plan_['items'] if i['brand'] == brand]
        for si, start in enumerate(range(0, min(len(its), 18), 6)):
            batch = its[start:start + 6]
            sheet = Image.new('RGB', (T * 4 + 30, (T + 22) * len(batch)), (255, 255, 255))
            d = ImageDraw.Draw(sheet)
            for r, it in enumerate(batch):
                cols = [('MFR photo', it['mfr_photo']), ('DPG primary', it['dpg_primary']), ('DPG real/other', it['dpg_real_photo'] or it['dpg_technical']), ('MFR tech/desc', it['mfr_technical'] or it['mfr_description'])]
                for c, (label, urls) in enumerate(cols):
                    sheet.paste(thumb(urls[0] if urls else None), (c * (T + 10), r * (T + 22) + 20))
                    m = meas.get(dpg_url(urls[0])) if urls else None
                    d.text((c * (T + 10) + 2, r * (T + 22) + 4), f"{label} {it['code'][:22]} " + (f"{m['w']}x{m['h']}" if m and m.get('ok') else '-'), fill=(0, 0, 0))
            sheet.save(os.path.join(a.sheet_dir, f'{brand}_{si + 1}.jpg'), quality=82)
    print('SHEETS written')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    p = sub.add_parser('plan')
    for k in ('mfr', 'images', 'matched', 'out'):
        p.add_argument('--' + k, required=True)
    p.add_argument('--per-brand', type=int, default=50)
    p.add_argument('--seed', type=int, default=618)
    f = sub.add_parser('fetch')
    for k in ('plan', 'dir', 'out'):
        f.add_argument('--' + k, required=True)
    m = sub.add_parser('measure')
    for k in ('fetched', 'dir', 'out', 'plan'):
        m.add_argument('--' + k, required=(k != 'plan'))
    m.add_argument('--sheet-dir')
    a = ap.parse_args()
    {'plan': plan, 'fetch': fetch, 'measure': measure}[a.cmd](a)
