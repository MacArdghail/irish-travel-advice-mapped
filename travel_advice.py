from playwright.sync_api import sync_playwright
import re
import json
import sys
import time
from pathlib import Path

ADVICE_URL = "https://www.ireland.ie/en/dfa/overseas-travel/advice/"
ATTEMPTS = 3            # tries per country page before giving up on it
MAX_FAILED_SHARE = 0.1  # stop the run if more than 10% of pages still fail


def load_previous(path):
    """Yesterday's levels, used for any page that can't be read today."""
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def read_level(page, href):
    """Open one country page and return its advice level, retrying slow or failed loads."""
    for attempt in range(1, ATTEMPTS + 1):
        try:
            page.goto("https://www.ireland.ie" + href, timeout=30000)
            page.wait_for_load_state("domcontentloaded")
            page.wait_for_selector(".accordion_travel", timeout=10000)
            class_attr = page.locator(".accordion_travel").first.get_attribute("class") or ""
            m = re.search(r"accordion_travel\s+([a-z-]+)", class_attr)
            if m:
                return m.group(1)
            raise ValueError(f"no level in class '{class_attr}'")
        except Exception as e:
            print(f"    attempt {attempt}/{ATTEMPTS} failed: {e}", file=sys.stderr)
            if attempt < ATTEMPTS:
                time.sleep(5 * attempt)  # back off: 5s, then 10s
    return None


def get_countries(page, previous):
    page.goto(ADVICE_URL, timeout=30000)
    page.wait_for_load_state("domcontentloaded")

    # Get all links that point to country advice pages
    all_links = page.eval_on_selector_all(
        "a[href*='/advice/']",
        "els => els.map(e => ({ text: e.innerText.trim(), href: e.getAttribute('href') }))"
    )

    country_status = {}
    failed = []

    for link in all_links:
        href = link.get('href', '')
        text = link.get('text', '')
        if not (href and text and re.search(r'/en/dfa/overseas-travel/advice/[a-z-]+/?$', href)):
            continue
        country_slug = re.search(r'/advice/([a-z-]+)/?$', href).group(1)
        if country_slug in country_status or country_slug in failed:
            continue

        level = read_level(page, href)
        if level:
            country_status[country_slug] = level
            print(f"  {country_slug}: {level}", file=sys.stderr)
        else:
            failed.append(country_slug)
            # Still listed by the DFA, we just couldn't read it today: keep yesterday's level
            # so the change log doesn't record it as removed.
            if country_slug in previous:
                country_status[country_slug] = previous[country_slug]
                print(f"  {country_slug}: kept yesterday's level ({previous[country_slug]})", file=sys.stderr)
            else:
                print(f"  {country_slug}: FAILED, no earlier level to keep", file=sys.stderr)

    return country_status, failed


def main():
    previous = load_previous(sys.argv[1]) if len(sys.argv) > 1 else {}

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=['--disable-blink-features=AutomationControlled']
        )
        context = browser.new_context(
            user_agent='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            viewport={'width': 1920, 'height': 1080}
        )
        page = context.new_page()
        page.add_init_script("""
            Object.defineProperty(navigator, 'webdriver', {
                get: () => undefined
            });
        """)

        country_status, failed = get_countries(page, previous)
        browser.close()

    if not country_status:
        print("ERROR: No countries found!", file=sys.stderr)
        sys.exit(1)

    total = len(country_status) + len([f for f in failed if f not in country_status])
    if failed and len(failed) / total > MAX_FAILED_SHARE:
        # Too many pages unreadable: the site is probably down or blocking us. Keep the last
        # good data rather than publish a half-copied day.
        print(f"ERROR: {len(failed)} of {total} pages failed after retries: {', '.join(failed)}", file=sys.stderr)
        sys.exit(1)

    if failed:
        print(f"WARNING: kept yesterday's level for {len(failed)} pages: {', '.join(failed)}", file=sys.stderr)

    # Output as JSON in the format: {"country-slug": "status-level"}
    print(json.dumps(country_status, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
