#!/usr/bin/env python3
"""Project CA (#618): aggregate the measured sample (see sample_media.py) into the media audit tables.
  python3 -I analyze_sample.py --plan plan.json --measured measured.json [--inventory mfr_media.json] > stats.json
Observed = measured on the sampled files. Estimates (marked) extrapolate the sample mean to the full URL inventory."""
import argparse, collections, json, math, statistics

DPG_CDN = 'https://dpg-products.b-cdn.net/'
KINDS = ('mfr_photo', 'mfr_technical', 'mfr_description', 'dpg_primary', 'dpg_real_photo', 'dpg_technical', 'dpg_shared')


def url(u):
    return DPG_CDN + u[1:] if u.startswith('~') else u


def pct(xs, p):
    xs = sorted(xs)
    if not xs:
        return None
    k = (len(xs) - 1) * p / 100
    lo, hi = math.floor(k), math.ceil(k)
    return round(xs[lo] + (xs[hi] - xs[lo]) * (k - lo), 1)


def summarize(ms):
    ok = [m for m in ms if m.get('ok')]
    if not ok:
        return {'n': len(ms), 'ok': 0}
    ms_side = [max(m['w'], m['h']) for m in ok]
    mp = [m['w'] * m['h'] / 1e6 for m in ok]
    return {
        'n': len(ms), 'ok': len(ok), 'failed': len(ms) - len(ok),
        'formats': dict(collections.Counter(m['format'] for m in ok)),
        'max_side_px': {'p10': pct(ms_side, 10), 'median': pct(ms_side, 50), 'p90': pct(ms_side, 90), 'min': min(ms_side)},
        'megapixels_median': round(statistics.median(mp), 2),
        'share_max_side_ge_1000': round(sum(1 for s in ms_side if s >= 1000) / len(ok), 2),
        'share_max_side_ge_1500': round(sum(1 for s in ms_side if s >= 1500) / len(ok), 2),
        'share_max_side_lt_600': round(sum(1 for s in ms_side if s < 600) / len(ok), 2),
        'bytes': {'mean': round(sum(m['bytes'] for m in ok) / len(ok)), 'median': pct([m['bytes'] for m in ok], 50), 'p90': pct([m['bytes'] for m in ok], 90)},
        'alpha_share': round(sum(1 for m in ok if m['alpha']) / len(ok), 2),
        'white_or_transparent_border_share': round(sum(1 for m in ok if m['white_border'] >= 0.95 or (m.get('transparent_border') or 0) >= 0.95) / len(ok), 2),
        'fill_median': round(statistics.median(m['fill'] for m in ok), 2),
    }


def ham(a, b):
    return bin(a ^ b).count('1')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--plan', required=True)
    ap.add_argument('--measured', required=True)
    ap.add_argument('--inventory')
    a = ap.parse_args()
    plan = json.load(open(a.plan))
    meas = json.load(open(a.measured))
    out = {'sample_items': collections.Counter(i['brand'] for i in plan['items'])}
    for kind in KINDS:
        for brand in ('TOTO', 'INAX', 'ALL'):
            ms = [meas.get(url(u), {'ok': False}) for it in plan['items'] if brand in (it['brand'], 'ALL') for u in it[kind]]
            if ms:
                out.setdefault(kind, {})[brand] = summarize(ms)
    # pairs on the same item: manufacturer photo vs DPG primary photo
    pairs = []
    for it in plan['items']:
        if not it['mfr_photo'] or not it['dpg_primary']:
            continue
        m, d = meas.get(url(it['mfr_photo'][0])), meas.get(url(it['dpg_primary'][0]))
        if m and d and m.get('ok') and d.get('ok'):
            pairs.append({'brand': it['brand'], 'm_px': m['w'] * m['h'], 'd_px': d['w'] * d['h'], 'dist': ham(m['dhash'], d['dhash']), 'same_bytes': m['sha256'] == d['sha256'],
                          'm_side': max(m['w'], m['h']), 'd_side': max(d['w'], d['h']), 'm_bytes': m['bytes'], 'd_bytes': d['bytes']})
    for brand in ('TOTO', 'INAX', 'ALL'):
        ps = [p for p in pairs if brand in (p['brand'], 'ALL')]
        if not ps:
            continue
        out.setdefault('pairs', {})[brand] = {
            'n': len(ps), 'same_bytes': sum(p['same_bytes'] for p in ps),
            'near_identical_dhash_le_6': sum(1 for p in ps if p['dist'] <= 6), 'similar_7_to_15': sum(1 for p in ps if 6 < p['dist'] <= 15), 'different_gt_15': sum(1 for p in ps if p['dist'] > 15),
            'mfr_larger_pixels': sum(1 for p in ps if p['m_px'] > p['d_px'] * 1.1), 'dpg_larger_pixels': sum(1 for p in ps if p['d_px'] > p['m_px'] * 1.1), 'about_equal': sum(1 for p in ps if abs(p['m_px'] - p['d_px']) <= 0.1 * max(p['m_px'], p['d_px'])),
            'pixel_ratio_mfr_over_dpg_median': round(statistics.median(p['m_px'] / p['d_px'] for p in ps), 2),
            'bytes_ratio_mfr_over_dpg_median': round(statistics.median(p['m_bytes'] / p['d_bytes'] for p in ps), 2),
        }
    # duplicates inside the sample
    seen = collections.defaultdict(list)
    for u, m in meas.items():
        if m.get('ok'):
            seen[m['sha256']].append(u)
    out['exact_duplicate_files_in_sample'] = {'groups': sum(1 for v in seen.values() if len(v) > 1), 'files_in_groups': sum(len(v) for v in seen.values() if len(v) > 1),
                                              'cross_source': sum(1 for v in seen.values() if len(v) > 1 and any(x.startswith(DPG_CDN) for x in v) and any(not x.startswith(DPG_CDN) for x in v))}
    dpg_hashes = [(u, m['dhash']) for u, m in meas.items() if m.get('ok') and u.startswith(DPG_CDN)]
    near = 0
    for i in range(len(dpg_hashes)):
        for j in range(i + 1, len(dpg_hashes)):
            if ham(dpg_hashes[i][1], dpg_hashes[j][1]) <= 4 and dpg_hashes[i][0] != dpg_hashes[j][0]:
                near += 1
    out['near_duplicate_pairs_among_dpg_sample_files_dhash_le_4'] = near
    if a.inventory:
        inv = json.load(open(a.inventory))
        urls = {'TOTO': set(), 'INAX': set()}
        tech = {'TOTO': set(), 'INAX': set()}
        for p in inv:
            b = p['brand']
            for i in p['main'] + p.get('gallery', []):
                if 'no-image' not in i['url']:
                    urls[b].add(i['url'])
            for f in p.get('finishes', []):
                urls[b].add(f['url'])
            for i in p['description']:
                (tech if i['role'] == 'technical' else urls)[b].add(i['url'])
        est = {}
        for b in ('TOTO', 'INAX'):
            ms = [meas[url(u)] for it in plan['items'] if it['brand'] == b for u in it['mfr_photo'] + it['mfr_description'] + it['mfr_technical'] if meas.get(url(u), {}).get('ok')]
            if ms:
                mean = sum(m['bytes'] for m in ms) / len(ms)
                sd = statistics.pstdev(m['bytes'] for m in ms)
                se = sd / math.sqrt(len(ms))
                n = len(urls[b]) + len(tech[b])
                est[b] = {'unique_image_urls_in_inventory': n, 'sample_n': len(ms), 'mean_bytes': round(mean), 'estimated_total_mb': round(n * mean / 1e6), 'estimated_total_mb_ci95': [round(n * max(0, mean - 1.96 * se) / 1e6), round(n * (mean + 1.96 * se) / 1e6)]}
        out['ESTIMATE_full_manufacturer_image_storage'] = est
    print(json.dumps(out, ensure_ascii=False, indent=1, default=dict))


if __name__ == '__main__':
    main()
