"""Browser checks using the same URL prefix as a GitHub Pages project site."""

import argparse
from datetime import datetime, timezone
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class SiteHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, prefix, **kwargs):
        self.prefix = prefix
        super().__init__(*args, **kwargs)

    def do_GET(self):
        if not self.path.startswith(self.prefix):
            self.send_error(404)
            return
        self.path = "/" + self.path.removeprefix(self.prefix)
        super().do_GET()

    def log_message(self, *_args):
        pass


@contextmanager
def serve(handler):
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()


def smoke(site, prefix, full, channel=None):
    handler = partial(SiteHandler, prefix=prefix, directory=str(site))
    with serve(handler) as server, sync_playwright() as playwright:
        base = f"http://127.0.0.1:{server.server_port}{prefix}"
        browser = playwright.chromium.launch(channel=channel)
        desktop = browser.new_page(viewport={"width": 1440, "height": 960})
        errors = []
        desktop.on("pageerror", lambda error: errors.append(str(error)))
        for route, heading in (
            ("", "Global Seismic Observatory"), ("monitor/", "Seismic Monitor"), ("explorer/?view=2d", "Earth Explorer"),
            ("analysis/", "Seismic Analysis"), ("tectonics/", "Tectonics & Subsurface"),
            ("hazards/", "Impact & Hazards"), ("lab/", "Scientific Laboratory"),
            ("methodology/", "Data & Methodology"), ("event/", "Earthquake investigation")
        ):
            response = desktop.goto(base + route)
            assert response.ok
            expect(desktop.get_by_role("heading", name=heading, exact=True).first).to_be_visible()
            assert desktop.locator("#global-navigation a").count() == 8
            assert all(url.startswith(base) for url in desktop.locator("#global-navigation a").evaluate_all(
                "(links)=>links.map(link=>link.href)"))
            assert "AstroRafy" not in desktop.title()
        desktop.goto(base)
        for image in desktop.locator("main img").all():
            image.scroll_into_view_if_needed()
            image.evaluate("(img)=>img.decode()")
            assert image.evaluate("(img)=>img.naturalWidth > 0 && new URL(img.currentSrc).origin===location.origin")
        desktop.goto(base + "#records")
        expect(desktop).to_have_url(base + "monitor/#records")
        desktop.goto(base + "lab/")
        expect(desktop.locator("#readout")).to_contain_text("Energy of B")
        desktop.locator("#tab-energy").focus()
        desktop.keyboard.press("ArrowRight")
        expect(desktop.locator("#tab-waves")).to_be_focused()
        for width in (320, 390, 768):
            phone = browser.new_page(viewport={"width": width, "height": 850}, is_mobile=True, has_touch=True)
            phone.goto(base)
            assert phone.evaluate("innerWidth === document.documentElement.clientWidth")
            assert phone.evaluate("document.documentElement.scrollWidth === innerWidth")
            phone.keyboard.press("Tab")
            expect(phone.get_by_role("link", name="Skip to content")).to_be_focused()
            phone.keyboard.press("Enter")
            expect(phone.locator("#main-content")).to_be_focused()
            phone.get_by_role("button", name="Menu", exact=True).click()
            expect(phone.get_by_role("navigation", name="Global navigation")).to_be_visible()
            phone.keyboard.press("Escape")
            expect(phone.get_by_role("button", name="Menu", exact=True)).to_be_focused()
            expect(phone.get_by_role("navigation", name="Global navigation")).to_be_hidden()
            phone.goto(base + "lab/")
            phone.click("#toggle-controls")
            expect(phone.locator("#toggle-controls")).to_have_attribute("aria-expanded", "true")
            phone.keyboard.press("Escape")
            expect(phone.locator("#toggle-controls")).to_be_focused()
            phone.close()
        if full:
            full_checks(desktop, site, base)
        assert not errors, errors
        print(f"Browser smoke passed at {prefix} ({'complete release' if full else 'source-only checkout'}).")


def full_checks(page, site, base):
    read = lambda path: json.loads((site / path).read_bytes())
    inventory = read("coverage.json")
    snapshot = read("earthquakes.json")
    live_id = next(event["id"] for event in snapshot["events"] if event["id"] not in inventory["hazards"])
    age = datetime.now(timezone.utc) - datetime.fromisoformat(snapshot["coverage_end"])
    state = "stale" if age.total_seconds() >= 8 * 3600 else "fresh"
    for route, selector in [("", "#home-cutoff"), ("monitor/", "#freshness"), ("explorer/?view=2d", "#freshness"),
                            ("analysis/", "#catalog-status"), ("tectonics/", "#catalog-freshness"),
                            ("methodology/", "#catalog-freshness")]:
        page.goto(base + route)
        status = page.locator(selector)
        expect(status).to_have_attribute("data-state", state)
    cutoff = datetime.fromisoformat(snapshot["coverage_end"])
    if cutoff.hour or cutoff.minute or cutoff.second:
        for route, selector in [("monitor/", "#monitor-partial"), ("explorer/?view=2d", "#explorer-partial"),
                                ("analysis/", "#partial"), ("tectonics/", "#catalog-status")]:
            page.goto(base + route)
            expect(page.locator(selector)).to_contain_text("Partial UTC")
    page.goto(base + "explorer/?view=2d")
    expect(page.locator("#legend-note")).to_contain_text("future earthquake probability")
    first = page.locator("#day-bars button").first
    first.focus()
    page.keyboard.press("ArrowRight")
    second = page.locator("#day-bars button").nth(1)
    expect(second).to_be_focused()
    page.keyboard.press("Enter")
    expect(second).to_have_attribute("aria-pressed", "true")
    page.goto(base)
    activity = read("activity.json")
    expect(page.locator("#activity-events a")).to_have_count(len(activity["events"]))
    if activity["events"]:
        expect(page.locator("#activity-events a").first).to_have_attribute(
            "href", base + "event/?id=" + activity["events"][0]["id"])
    page.locator(".feature a.primary").click()
    expect(page.locator("#location")).to_contain_text("MMI modeled")
    page.goto(base + "event/?id=" + live_id + "&tab=impact")
    expect(page.locator("#hazards-link")).to_have_attribute("href",
        "https://earthquake.usgs.gov/earthquakes/eventpage/" + live_id + "/impact")
    page.goto(base + "hazards/?id=" + live_id)
    expect(page.locator("#unavailable")).to_be_visible()
    page.goto(base + "hazards/")
    expect(page.locator("#location")).to_contain_text("MMI modeled")
    page.get_by_role("button",name="Secondary hazards").click()
    expect(page.locator(".ground-legend img")).to_have_count(2)
    for legend in page.locator(".ground-legend img").all():
        assert legend.evaluate("(image) => image.decode().then(() => image.naturalWidth === 600)")
    page.route("https://earthquake.usgs.gov/fdsnws/event/1/query?**",
               lambda route: route.fulfill(status=404, headers={"Access-Control-Allow-Origin": "*"}))
    page.goto(base + "hazards/?id=no-such-event-test")
    expect(page.locator("#lookup-title")).to_have_text("Event ID not found")
    expect(page.locator("#official-fallback")).to_be_hidden()
    assert page.locator("#official-fallback").get_attribute("href") is None
    page.unroute("https://earthquake.usgs.gov/fdsnws/event/1/query?**")
    page.goto(base + "hazards/?id=%3Cinvalid%3E")
    expect(page.locator("#lookup-title")).to_have_text("Invalid event identifier")
    expect(page.locator("#official-fallback")).to_be_hidden()
    page.goto(base + "hazards/")
    expect(page.locator("#location")).to_contain_text("MMI modeled")

    expect(page.locator("#investigation")).to_have_attribute("href",
        "https://earthquake.usgs.gov/earthquakes/eventpage/ci38457511"
        if "ci38457511" not in inventory["investigations"] else base + "event/?id=ci38457511")
    page.goto(base + "lab/?experiment=aftershock")
    expect(page.locator("#readout")).to_contain_text("Ridgecrest")
    page.goto(base + "methodology/?tab=quality")
    expect(page.get_by_text("Monitor export parity")).to_be_visible()
    linked = next((key for key in inventory["hazards"] if key in inventory["investigations"]), None)
    if linked:
        page.goto(base + "event/?id=" + linked + "&tab=impact")
        expect(page.locator("#hazards-link")).to_have_attribute("href", base + "hazards/?id=" + linked)
        page.click("#hazards-link")
        expect(page.locator("#location")).to_contain_text("MMI modeled")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", type=Path, required=True)
    parser.add_argument("--prefix", default="/seismic-data-pipeline/")
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--channel")
    args = parser.parse_args()
    smoke(args.site.resolve(), args.prefix, args.full, args.channel)
