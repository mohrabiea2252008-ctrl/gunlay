"""Every version of every tank map, as realistic battles play it: public/data/layouts.json and small pictures of each.

    python scripts/spots/layouts.py <datamine folder>

Many maps have a big and a small version with their own zones, spawns and battle area. The site shows them apart.
"""
import json
import re
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from layout import Missions, extra, layouts, matches  # noqa: E402
from routes import saved  # noqa: E402

PUBLIC = Path(__file__).resolve().parents[2] / 'public'
WORD = {'big': 'Big', 'small': 'Small', 'version': 'Version'}
GAME_NAME = re.compile(r'^(Domination|Battle)( \d| \(large\))?$')


def main():
    missions = Missions(Path(sys.argv[1]))
    maps = json.loads((PUBLIC / 'data/maps.json').read_text('utf8'))
    zones = json.loads((PUBLIC / 'data/zones.json').read_text('utf8'))
    folder = PUBLIC / 'maps' / 'versions'
    folder.mkdir(parents=True, exist_ok=True)
    out, size = {}, 0
    for m in maps:
        lays = layouts(missions, m) or (saved(m, zones[m['id']]) if m['id'] in zones else [])
        if lays and 'stem' in lays[0]:
            matches(missions, m, lays)
        rows = []
        for o in lays:
            b = [round(v) for v in o['bounds']]
            row = {'key': o['key'], 'mission': o['name'], 'sw': b[:2], 'ne': b[2:],
                   'zones': [{'name': n, 'at': [round(v) for v in at], 'r': round(r)} for n, at, r in o['zones']],
                   'spawns': [{'side': s, 'at': [round(v) for v in at]} for s, at in o['spawns']]}
            more = extra(o)
            if more:  # the same ground with other caps
                row['matches'] = []
                for p in more:
                    c = [round(v) for v in p['bounds']]
                    row['matches'].append({'sw': c[:2], 'ne': c[2:],
                                           'zones': [{'at': [round(v) for v in at], 'r': round(r), **({'side': i} if p['mode'] == 'bttl' else {})} for i, (_, at, r) in enumerate(p['zones'], 1)],
                                           'spawns': [{'side': s, 'at': [round(v) for v in at]} for s, at in p['spawns']]})
            if o['key']:
                word, _, n = o['key'].partition('-')
                row['label'] = f'{WORD[word]} {n}'.strip()
                row['name'] = f"{m['name']}, version {n}" if word == 'version' else f"{WORD[word]} {m['name']} {n}".strip()
                if not GAME_NAME.match(o['name']):
                    row['game'] = o['name']
                im = Image.open(PUBLIC / m['image'].lstrip('/')).convert('RGB')
                k = im.width / (m['ne'][0] - m['sw'][0])
                im = im.crop([round((b[0] - m['sw'][0]) * k), round((m['ne'][1] - b[3]) * k), round((b[2] - m['sw'][0]) * k), round((m['ne'][1] - b[1]) * k)])
                side = min(im.size)
                im = im.crop([(im.width - side) // 2, (im.height - side) // 2, (im.width + side) // 2, (im.height + side) // 2]).resize((256, 256), Image.LANCZOS)
                file = folder / f"{m['id']}-{o['key']}.webp"
                im.save(file, quality=68, method=6)
                size += file.stat().st_size
                row['thumb'] = f'/maps/versions/{file.name}'
            rows.append(row)
        order = {'big': 0, 'version': 0, 'small': 1}
        rows.sort(key=lambda r: (order[(r['key'] or 'big').split('-')[0]], r['key'] or ''))
        out[m['id']] = rows
    (PUBLIC / 'data/layouts.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', 'utf8')
    for k, v in out.items():
        if len(v) != 1:
            print(k, [(r['name'], r.get('game'), r['ne'][0] - r['sw'][0]) for r in v])
    print(len(out), 'maps,', sum(map(len, out.values())), 'versions,', size // 1000, 'KB of pictures')


if __name__ == '__main__':
    main()
