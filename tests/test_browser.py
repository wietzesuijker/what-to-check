"""The site in a real browser, for what only shows once the views run together."""

import json
import os
import re
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal
from functools import cache, partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from itertools import pairwise
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, urlsplit

import pytest
from playwright.sync_api import Error, expect, sync_playwright

SITE = Path(__file__).parents[1] / "site"
DAY, PERIOD = "2026-12-29T12:00:00", 35  # winter, when many squares have nothing in season
FILTERS = ["", "red", "alone", "nophoto", "red alone", "alone nophoto", "red alone nophoto"]

# Chrome's own calls to Google do not pass the router in visit(), so no other host resolves at all.
OFFLINE = ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@cache
def read(name):
    return json.loads((SITE / f"data/{name}.json").read_text())


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as playwright:
        try:
            chrome = playwright.chromium.launch(channel="chrome", args=OFFLINE)
        except Error as error:
            if os.environ.get("CI"):
                raise
            pytest.skip(f"no Chrome: {error}")
        yield chrome
        chrome.close()


@pytest.fixture(scope="module")
def address():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=SITE))
    Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/"
    server.shutdown()
    server.server_close()


@pytest.fixture
def visit(browser, address):
    contexts, errors = [], []

    def go(link, width=1280, script=None):
        context = browser.new_context(
            viewport={"width": width, "height": 900}, service_workers="block"
        )
        contexts.append(context)
        page = context.new_page()
        page.asked = []

        def elsewhere(route):
            page.asked.append(urlsplit(route.request.url).hostname)
            route.abort()

        context.route(lambda url: not url.startswith(address), elsewhere)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.clock.set_fixed_time(DAY)
        if script:
            page.add_init_script(script)
        page.goto(address + link)
        return page

    yield go
    for context in contexts:
        context.close()
    assert errors == []


@cache
def gaps(filters):
    """Species without a photo per square and group: all of them, and those in season."""
    every, active = Counter(), Counter()
    for group in read("meta")["groups"]:
        file = read(f"g/{group}")
        for species, square, photo, _, flags, *_ in file["lone"]:
            if photo or ("red" in filters and not file["species"][species][2]):
                continue
            if "alone" in filters and flags & 2:
                continue
            every[square, group] += 1
            season = file["season"][species]
            if season and int(season[PERIOD], 36) >= 5:
                active[square, group] += 1
    return every, active


@cache
def neighbour_cases(filters):
    """Squares with nothing in season: own groups, all groups, and the best count next door."""
    squares, groups = read("meta")["squares"], read("meta")["groups"]
    at = {(x, y): i for i, (x, y, *_) in enumerate(squares) if y < 1073}
    every, active = gaps(filters)
    cases = []
    for (x, y), square in at.items():
        if any(active[square, group] for group in groups):
            continue
        near = [at.get((x + dx, y + dy)) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy]
        near = [n for n in near if n is not None]
        own = [group for group in groups if every[square, group]]
        best, narrow = (
            max((sum(active[n, group] for group in some) for n in near), default=0)
            for some in (groups, own)
        )
        if best:
            cases.append((x, y, square, own, best, narrow))
    return cases


def shown(filters):
    """Species per square that the map counts with these filters, with or without a photo."""
    on = [name in filters.split() for name in ("red", "alone", "nophoto")]
    column = 2 + on[0] + 2 * on[1] + 4 * on[2]
    counts = Counter()
    for row in read("g/all")["by"]:
        counts[row[0]] += row[column]
    return counts


def open_square(visit, case, filters):
    ticks = "".join(f"&{name}=1" for name in filters.split())
    page = visit(f"#kaart?square={case[0]},{case[1]}{ticks}")
    expect(page.locator(".field-today")).to_have_count(1)
    return page


def follow(page, best):
    """Take the suggestion. The next square must open its list by itself, with that number."""
    page.locator(".field-today button[aria-controls]").click()
    link = page.locator("#field-today-list button.link")
    expect(link).to_contain_text(f": {best})")
    link.click()
    lead = page.locator("#field-today-list .note").first
    expect(lead).to_have_text(re.compile(rf"^{best} soort"))
    expect(page.locator("#field-today-list .list > li")).to_have_count(min(best, 12))


@pytest.mark.parametrize("filters", FILTERS)
def test_a_suggested_square_opens_with_the_promised_number(visit, filters):
    cases = neighbour_cases(filters)
    counts = shown(filters)
    own = [case for case in cases if case[3]]
    other_groups = [case for case in own if case[5] < case[4]]
    empty = [case for case in cases if not counts[case[2]]]
    picks = [some[0] for some in (own, other_groups, empty) if some]
    assert picks
    for case in dict.fromkeys(case[:3] + case[4:5] for case in picks):
        follow(open_square(visit, case, filters), case[3])


def test_the_sentence_about_photos_only_shows_where_there_are_species(visit):
    counts = shown("alone")
    cases = [case for case in neighbour_cases("alone") if not case[3]]
    some = next(case for case in cases if counts[case[2]])
    none = next(case for case in cases if not counts[case[2]])
    sentence = "geen soorten zonder foto"
    expect(open_square(visit, some, "alone").locator(".field-today")).to_contain_text(sentence)
    expect(open_square(visit, none, "alone").locator(".field-today")).not_to_contain_text(sentence)


def place(number):
    """A square with a listed record, as a location in its middle."""
    squares = Counter(row[2] for row in read("check")["records"]).most_common()
    x, y, *_ = read("meta")["squares"][squares[number][0]]
    return squares[number][0], f"near={(y + 0.5) / 20:.2f},{(x + 0.5) / 20:.2f}&place=Hier&km=all"


def test_the_pin_is_in_the_square_of_the_location(visit):
    square, near = place(0)
    page = visit(f"#nakijken?{near}")
    cell = page.locator(f'.near-cell[data-square="{square}"]').bounding_box()
    pin = page.locator(".near-pin").bounding_box()
    for start, size in (("x", "width"), ("y", "height")):
        middle = pin[start] + pin[size] / 2
        assert cell[start] < middle < cell[start] + cell[size]


def test_arrow_keys_in_the_small_map_leave_the_record_alone(visit):
    page = visit(f"#nakijken?{place(0)[1]}")
    page.locator('.near-cell[tabindex="0"]').focus()
    focus = "document.activeElement.dataset.square ?? null"
    start, position = page.evaluate(focus), page.locator("#record-pos").inner_text()
    moved = {start}
    for key in ("ArrowRight", "ArrowLeft", "ArrowLeft"):
        page.keyboard.press(key)
        moved.add(page.evaluate(focus))
        assert page.locator("#record-pos").inner_text() == position
    assert len(moved) > 1 and None not in moved


def test_the_focus_stays_in_the_small_map(visit):
    page = visit(f"#nakijken?{place(0)[1]}")
    page.locator('.near-cell[tabindex="0"]').focus()
    page.keyboard.press("Enter")
    expect(page.locator('.near-cell[aria-pressed="true"]')).to_be_focused()
    page.locator(".near-map-info button").focus()
    page.keyboard.press("Enter")
    expect(page.locator('.near-cell[aria-pressed="true"]')).to_have_count(0)
    expect(page.locator('.near-cell[tabindex="0"]')).to_be_focused()


def test_a_chosen_square_replaces_the_record_and_a_new_location_the_square(visit):
    page = visit(f"#nakijken?{place(0)[1]}")
    page.locator("#next").click()
    expect(page).to_have_url(re.compile("record="))
    page.locator(".near-cell").first.click()
    expect(page).not_to_have_url(re.compile("record="))
    expect(page.locator('.near-cell[aria-pressed="true"]')).to_have_count(1)
    link = f"nakijken?{place(1)[1].replace('Hier', 'Daar')}"
    page.evaluate("link => { location.hash = link; }", link)
    expect(page.locator(".near-svg")).to_have_attribute("aria-label", re.compile("Daar"))
    expect(page.locator('.near-cell[aria-pressed="true"]')).to_have_count(0)


def test_the_comparison_fits_a_phone_with_large_text(visit):
    page = visit("#nakijken?province=2", width=390)
    page.evaluate("document.documentElement.style.fontSize = '200%'")
    page.locator("#compare-open").click()
    dialog = page.locator("#compare-dialog")
    expect(dialog).to_be_visible()
    assert (
        dialog.evaluate("""box => Math.max(box.scrollWidth - box.clientWidth,
        -box.getBoundingClientRect().left, box.getBoundingClientRect().right - innerWidth,
        ...[...box.querySelectorAll('button, a')].map(
            (part) => part.getBoundingClientRect().right - box.getBoundingClientRect().right))
    """)
        <= 0
    )


@pytest.mark.parametrize("signal", [None, "doNotTrack", "globalPrivacyControl"])
def test_a_privacy_signal_stops_the_location_request(visit, signal):
    value = "'1'" if signal == "doNotTrack" else "true"
    script = f"Object.defineProperty(navigator, '{signal}', {{ get: () => {value} }})"
    page = visit("", script=script if signal else None)
    page.locator("#record-pos").wait_for()
    page.wait_for_timeout(500)
    asked = {"get.geojs.io", "ipwho.is"} & set(page.asked)
    assert asked == (set() if signal else {"get.geojs.io", "ipwho.is"})


@pytest.mark.parametrize("language", ["nl", "en"])
@pytest.mark.parametrize(
    "view",
    ["nakijken", "kaart", "kaart?group=birds", "kaart?square=141,1046", "steekproef", "methode"],
)
def test_doubled_text_on_a_narrow_screen_stays_readable(visit, view, language):
    page = visit(f"#{view}", width=320, script=f"localStorage.setItem('language', '{language}')")
    expect(page.locator("html")).to_have_attribute("lang", language)
    expect(page.locator("main > section:visible")).to_have_count(1)
    if view.startswith("kaart"):
        expect(page.locator(".rank li").nth(3)).to_be_visible()
    page.evaluate("document.documentElement.style.fontSize = '200%'")
    label = "all => all.forEach(e => { e.textContent = 'Finding location…'; })"
    page.locator("#locate-label, #map-locate-label").evaluate_all(label)
    assert page.evaluate("document.documentElement.scrollWidth") == 320
    # Text that is wider than its own box runs through what stands beside it.
    wide = "all => all.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)"
    assert page.locator(".rank button.link").evaluate_all(wide) == []


def test_the_season_charts_show_the_published_numbers(visit):
    page = visit("?lang=en#methode")
    season = read("meta")["phenology"]
    years = page.locator("figure.years svg")
    expect(years).to_have_count(2)

    def signed(value):
        tenths = Decimal(str(value)).quantize(Decimal("0.1"), ROUND_HALF_UP)
        return f"{tenths:+}".replace("-", "−") if tenths else "0.0"

    shows = [lambda row: f"{100 * row[2]:.1f}%", lambda row: f"{signed(row[3])} days"]
    titles = page.locator("figure.years > div > p")
    expect(titles).to_have_text(
        [re.compile("^Photos approved auto"), re.compile("^Extra season days")]
    )
    ends = [str(season["by_year"][i][0]) for i in (0, -1)]
    for chart, column, show in zip(years.all(), (2, 3), shows, strict=True):
        edges = [show(season["by_year"][i]) for i in (0, -1)]
        expect(chart.locator("> text")).to_have_text([*edges, *ends])
        expect(chart).to_have_attribute(
            "aria-label",
            re.compile(f"from {re.escape(edges[0])} in .* to {re.escape(edges[1])} in"),
        )
        across = [
            float(dot.get_attribute("cx")[:-1]) for dot in chart.locator(".spot circle").all()
        ]
        assert across == sorted(across)
        lines = chart.locator(".line")
        joined = [[float(line.get_attribute(y)) for y in ("y1", "y2")] for line in lines.all()]
        spots = [f"{row[0]}: {show(row)}" for row in season["by_year"]]
        expect(chart.locator(".spot title")).to_have_text(spots)
        values = [row[column] for row in season["by_year"]]
        heights = [float(dot.get_attribute("cy")) for dot in chart.locator(".spot circle").all()]
        base = float(chart.locator(".axis").get_attribute("y1"))
        per = (base - min(heights)) / max(values)
        assert heights == pytest.approx([base - value * per for value in values], abs=0.01)
        assert joined == [list(pair) for pair in pairwise(heights)]
    heads = page.locator("table.trends thead th")
    expect(heads).to_have_text(["Group", "All photos", "Expert only"])
    scale = page.locator("table.trends thead .plot text")
    expect(scale.first).to_have_text("0")
    marks = [(float(m.get_attribute("x")[:-1]), int(m.inner_html())) for m in scale.all()]
    (origin, _), (end, most) = marks
    expect(heads.nth(1).locator(".rest")).to_have_count(1)
    expect(heads.nth(2).locator(".odd")).to_have_count(1)
    rows = page.locator("table.trends tbody tr")
    expect(rows).to_have_count(len(season["photos"]["groups"]))
    for row, (name, *_, every, expert, _) in zip(
        rows.all(), season["photos"]["groups"], strict=True
    ):
        expect(row.locator("th")).to_have_text(name.capitalize())
        expect(row.locator("td:not(.plot)")).to_have_text([signed(every), signed(expert)])
        dots = [row.locator(f".plot .{name}").bounding_box() for name in ("rest", "odd")]
        gap = dots[1]["x"] + dots[1]["width"] / 2 - dots[0]["x"] - dots[0]["width"] / 2
        assert (gap > 1) == (expert > every)
        assert float(row.locator(".zero").get_attribute("x1")[:-1]) == origin
        for kind, value in (("rest", every), ("odd", expert)):
            place = float(row.locator(f".plot .{kind}").get_attribute("cx")[:-1])
            assert place == pytest.approx(origin + value * (end - origin) / most, abs=0.01)


def test_the_name_search_finds_a_family(visit):
    page = visit("#nakijken?group=flies&taxon=Tephritidae")
    shown = page.locator("#record-pos")
    expect(shown).to_have_text(re.compile(r"/ \d+$"))
    total = shown.inner_text()
    page = visit("#nakijken?species=tephritidae")
    expect(page.locator("#record-pos")).to_have_text(total)


@pytest.mark.parametrize(
    "filters", ["group=flies&order=most", "group=plants&province=2", "group=plants&list=gap"]
)
def test_a_family_counts_what_the_other_filters_leave_and_keeps_them(visit, filters):
    page = visit(f"#nakijken?{filters}")
    family = page.locator("#taxa li a").first
    count = family.locator(".n").evaluate("(n) => `/ ${n.firstChild.data}`")
    family.click()
    expect(page.locator("#taxa .path b")).to_be_visible()
    expect(page.locator("#record-pos")).to_have_text(re.compile(f" {re.escape(count)}$"))
    for part in filters.split("&"):
        assert part in page.url


def test_a_family_of_another_group_is_dropped(visit):
    page = visit("#nakijken?group=bees&taxon=Tephritidae")
    expect(page.locator("#record-pos")).to_have_text(re.compile(r"/ [1-9]"))
    page.wait_for_url(lambda url: "group=bees" in url and "taxon" not in url)


def test_the_family_on_a_record_leads_to_its_group_in_every_view(visit):
    page = visit("#nakijken")
    page.locator(".lineage a").first.click()
    expect(page.locator("#taxa .path b")).to_be_visible()
    group = parse_qs(urlsplit(page.url).fragment.split("?")[1])["group"][0]
    expect(page.locator(f"nav a[href='#kaart?group={group}']")).to_have_count(1)
    page.go_back()
    expect(page.locator("nav a[href='#kaart']")).to_have_count(1)


def test_a_link_without_a_group_keeps_the_group_chosen_on_the_map(visit):
    page = visit("#nakijken?group=plants")
    expect(page.locator("nav a[href='#kaart?group=plants']")).to_have_count(1)
    page.evaluate("location.hash = '#kaart?group=birds'")
    expect(page.locator("#view-kaart")).to_be_visible()
    expect(page.locator("nav a[href='#kaart?group=birds']")).to_have_count(1)
    page.evaluate("location.hash = '#nakijken?province=2'")
    expect(page.locator("#view-nakijken")).to_be_visible()
    expect(page.locator("nav a[href='#kaart?group=birds']")).to_have_count(1)


def test_back_after_a_reload_gives_the_menu_its_group_again(visit):
    page = visit("#nakijken?group=bees&taxon=Andrenidae")
    expect(page.locator("#taxa .path b")).to_be_visible()
    page.evaluate("location.hash = '#methode'")
    expect(page.locator("#view-methode")).to_be_visible()
    page.reload()
    expect(page.locator("#view-methode")).to_be_visible()
    page.go_back()
    expect(page.locator("#taxa .path b")).to_be_visible()
    expect(page.locator("nav a[href='#kaart?group=bees']")).to_have_count(1)


def test_back_after_a_reload_keeps_the_square_chosen_on_the_map(visit):
    page = visit("#nakijken?group=plants")
    expect(page.locator("nav a[href='#kaart?group=plants']")).to_have_count(1)
    page.evaluate("location.hash = '#kaart?group=plants&square=106,1044'")
    expect(page.locator("nav a[href^='#kaart?group=plants&square=106']")).to_have_count(1)
    page.reload()
    expect(page.locator("#view-kaart")).to_be_visible()
    page.go_back()
    expect(page.locator("#taxa li").first).to_be_visible()
    expect(page.locator("nav a[href^='#kaart?group=plants&square=106']")).to_have_count(1)


def test_a_slow_checklist_leaves_the_menu_of_the_map_alone(visit):
    page = visit("#methode")
    waiting = []
    page.route("**/data/check.json*", waiting.append)
    page.evaluate("location.hash = '#nakijken?group=bees'")
    page.wait_for_timeout(300)
    page.evaluate("location.hash = '#kaart?group=birds'")
    expect(page.locator("nav a[href='#kaart?group=birds']")).to_have_count(1)
    assert waiting, "the checklist was not held back"
    for route in waiting:
        route.continue_()
    expect(page.locator("#taxa li")).not_to_have_count(0)
    expect(page.locator("nav a[href='#kaart?group=birds']")).to_have_count(1)


def test_a_family_from_the_fold_keeps_the_focus_on_the_screen(visit):
    page = visit("#nakijken?group=plants", width=390)
    expect(page.locator("#taxa ul").first.locator("li")).to_have_count(6)
    page.locator("#taxa summary").click()
    page.locator("#taxa details li a").last.click()
    expect(page.locator("#taxa .path b")).to_be_visible()
    expect(page.locator("#taxa-title")).to_be_focused()
    expect(page.locator("#taxa-title")).to_be_in_viewport()


def test_a_genus_from_the_fold_is_shown_as_the_chosen_one(visit):
    page = visit("#nakijken?group=hoverflies", width=390)
    page.locator("#taxa summary").click()
    link = page.locator("#taxa details li a").last
    name = link.locator("i").inner_text()
    link.click()
    expect(page.locator("#taxa .path b")).to_have_text(name)
    expect(page.locator("#taxa [aria-current]")).to_be_visible()
    expect(page.locator("#taxa [aria-current]")).to_contain_text(name)
    expect(page.locator("#taxa ul").first.locator("li")).to_have_count(6)


def test_a_group_leads_to_the_records_of_one_genus_without_typing(visit):
    page = visit("#nakijken?group=flies", width=390)
    shown = page.locator("#record-pos")
    family = page.locator("#taxa li a").first
    count = family.locator(".n").evaluate("(n) => `/ ${n.firstChild.data}`")
    family.focus()
    page.keyboard.press("Enter")
    expect(shown).to_have_text(re.compile(f"{re.escape(count)}$"))
    assert page.evaluate("document.activeElement.closest('#taxa') !== null")
    genus = page.locator("#taxa li a").first
    name = genus.locator("i").inner_text()
    count = genus.locator(".n").evaluate("(n) => `/ ${n.firstChild.data}`")
    genus.click()
    expect(shown).to_have_text(re.compile(f"{re.escape(count)}$"))
    expect(page.locator("#taxa .path b")).to_have_text(name)
    expect(page.locator("#taxa [aria-current]")).to_contain_text(name)
    assert f"taxon={name}" in page.url
    other = page.locator("#taxa li a:not([aria-current])").first
    sibling = other.locator("i").inner_text()
    other.focus()
    page.keyboard.press("Enter")
    expect(page.locator("#taxa .path b")).to_have_text(sibling)
    expect(page.locator("#taxa [aria-current]")).to_contain_text(sibling)
    page.go_back()
    expect(page.locator("#taxa .path b")).to_have_text(name)
    page.reload()
    expect(shown).to_have_text(re.compile(f"{re.escape(count)}$"))
    page.go_back()
    expect(page.locator("#taxa .path b")).not_to_have_text(name)
    page.locator("#groups input[value=bees]").check()
    expect(page.locator("#taxa .path")).to_have_count(0)
    page.wait_for_url(lambda url: "group=bees" in url and "taxon" not in url)
