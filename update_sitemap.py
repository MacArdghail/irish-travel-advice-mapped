"""Set every <lastmod> in the sitemap to the date the travel advice last changed.

Run after compare_travel_advice.py. The pages only change when a country's
warning level changes, so that date (the newest entry in travel_updates.json)
is the honest lastmod. Google ignores lastmod values it finds unreliable.
"""
import json
import re
from pathlib import Path

SITEMAP = Path('frontend/public/sitemap.xml')
UPDATES = Path('frontend/public/travel_updates.json')


def main():
    updates = json.loads(UPDATES.read_text(encoding='utf-8'))
    if not updates:
        return
    last_change = max(entry['date'] for entry in updates)
    sitemap = SITEMAP.read_text(encoding='utf-8')
    new = re.sub(r'<lastmod>[^<]*</lastmod>', f'<lastmod>{last_change}</lastmod>', sitemap)
    if new != sitemap:
        SITEMAP.write_text(new, encoding='utf-8')
        print(f'Sitemap lastmod set to {last_change}')


if __name__ == '__main__':
    main()
