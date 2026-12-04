"""The Bedroom screen, against recorded answers of the climate service (fixtures/climate/).

The answers come from pendel-climate's tools/record_fixtures.py: a simulated bedroom at
Monday 16 November 2026, 21:40.
"""
from __future__ import annotations

from datetime import datetime

from conftest import BASE_MORNING, climate_answers, load_fixture, shifted

BASE = shifted(load_fixture(BASE_MORNING)["response"], -30)
EVENING = datetime(2026, 11, 16, 21, 40)


def bedroom(open_board, name, *ranges, **kw):
    return open_board(BASE, EVENING, view="bedroom", orientation="landscape", climate=climate_answers(name, *ranges), **kw)


# ---------- The tab ----------

def test_no_bedroom_tab_on_a_pi_without_the_climate_service(open_board):
    board = open_board(BASE, EVENING, view=None)
    assert board.home()["tabs"] == "Home* Trains" and not board.bedroom()["tab"]


def test_tab_appears_once_the_service_answers_and_opens_the_screen(open_board):
    board = open_board(BASE, EVENING, view=None, climate=climate_answers("first_day"))
    assert board.home()["tabs"] == "Home* Trains Bedroom"
    board.press("tab-bedroom")
    assert board.bedroom()["view"] == "bedroom" and board.home()["tabs"] == "Home Trains Bedroom*"


def test_bedroom_screen_goes_back_home_after_five_minutes(open_board):
    board = open_board(BASE, EVENING, view=None, climate=climate_answers("first_day"))
    board.press("tab-bedroom")
    board.page.evaluate("() => __test.passMinutes(6)")
    assert board.home()["view"] == "home"


def test_header_and_footer_line_up_with_the_other_screens(open_board):
    edges = """() => [Math.round(document.querySelector('header').getBoundingClientRect().bottom),
      Math.round(document.querySelector('footer').getBoundingClientRect().top)]"""
    board = open_board(BASE, EVENING, view=None, orientation="landscape", climate=climate_answers("first_day"))
    home = board.page.evaluate(edges)
    board.press("tab-bedroom")
    assert board.page.evaluate(edges) == home


# ---------- What it shows ----------

def test_shows_both_sensors_the_chart_and_the_humidifier(open_board):
    b = bedroom(open_board, "first_day").bedroom()
    assert b["sensors"] == ["SENSOR 1 40% 20.8° 5 min ago Battery 96%", "SENSOR 2 38% 21.3° 5 min ago Battery 91%"]
    assert b["title"] == "HUMIDITY · TARGET 40–45%" and b["lines"] == 2 and b["band"] == 1 and b["ran"] > 0
    assert b["keys"] == "Sensor 1 low 31 · avg 37 · high 45 Sensor 2 low 29 · avg 35 · high 43 Humidifier on"
    assert b["bar"] == "Humidifier Off since 20:15 In target 2% apart"
    assert b["mode"] == "Auto" and b["range"] == "24 h"
    assert b["foot"].startswith("Sensors read 5 min ago") and not b["footBad"]


def test_target_is_shown_but_cannot_be_changed(open_board):
    board = bedroom(open_board, "first_day")
    buttons = board.page.evaluate("() => [...document.querySelectorAll('#view-bedroom button')].map(b => b.innerText)")
    assert buttons == ["24 h", "7 d", "30 d", "Auto", "Manual", "Off"]
    assert board.page.evaluate("() => document.querySelectorAll('#view-bedroom input, #view-bedroom select').length") == 0


def test_longer_ranges_are_fetched_when_chosen(open_board):
    board = bedroom(open_board, "auto_24h", "7d", "30d")
    for label, words in (("7d", "7 d"), ("30d", "30 d")):
        board.page.click(f"#b-ranges [data-range='{label}']")
        board.page.wait_for_function(f"() => climate.range === '{label}'")
        b = board.bedroom()
        assert b["range"] == words and b["lines"] == 2 and b["ran"] == 0 and "Humidifier on" not in b["keys"]
    assert "Mon" in board.bedroom()["plot"]


def test_mode_buttons_tell_the_service(open_board):
    board = bedroom(open_board, "first_day")
    board.page.click("#b-modes [data-mode='manual']")
    board.page.wait_for_function("() => climate.humidifier.mode === 'manual'")
    assert board.calls["modes"] == ["manual"] and board.bedroom()["mode"] == "Manual"


# ---------- When something is quiet ----------

def test_silent_sensors_are_marked_and_the_footer_warns(open_board):
    b = bedroom(open_board, "sensors_silent").bedroom()
    assert b["quiet"] == [1, 2] and "No reading for 3 h" in b["sensors"][0]
    assert b["bar"].startswith("Humidifier") and "No readings" in b["bar"] and "apart" not in b["bar"]
    assert b["foot"].startswith("No sensor reading for 3 h") and b["footBad"]


def test_one_silent_sensor_leaves_the_other_in_charge(open_board):
    b = bedroom(open_board, "sensor_2_silent").bedroom()
    assert b["quiet"] == [2] and "In target" in b["bar"] and not b["footBad"]


def test_silent_humidifier_and_empty_tank_are_named(open_board):
    assert "No contact Not answering" in bedroom(open_board, "humidifier_silent").bedroom()["bar"]
    assert "Tank empty" in bedroom(open_board, "water_empty").bedroom()["bar"]


def test_before_the_hardware_is_set_up(open_board):
    b = bedroom(open_board, "not_set_up").bedroom()
    assert b["sensors"] == ["SENSOR 1 –% No reading yet", "SENSOR 2 –% No reading yet"]
    assert b["plot"] == "Sensors not set up yet" and "Not connected yet Not set up" in b["bar"]


def test_service_that_stops_answering_keeps_the_last_readings_and_says_so(open_board):
    board = bedroom(open_board, "first_day")
    board.page.route("http://127.0.0.1:8081/**", lambda route: route.abort("connectionrefused"))
    board.page.evaluate("() => loadClimate()")
    board.page.wait_for_function("() => document.body.dataset.climate === 'none'")
    b = board.bedroom()
    assert b["sensors"][0].startswith("SENSOR 1 40%") and b["footBad"]
    assert b["foot"].startswith("Climate service not answering · showing readings from")


def test_service_that_never_answered_says_so_and_the_other_screens_work(open_board):
    board = open_board(BASE, EVENING, view="bedroom")
    b = board.bedroom()
    assert b["plot"] == "Climate service not answering retrying" and b["bar"] is None and b["footBad"]
    assert not board.page.is_visible("#b-bar")
    assert board.errors == []
    assert board.page.evaluate("() => document.getElementById('hero').dataset.mode")   # the train screen still drew


# ---------- Asking only when someone is looking ----------

def test_asks_every_minute_on_the_bedroom_screen_and_not_at_all_elsewhere(open_board):
    board = open_board(BASE, EVENING, view=None, climate=climate_answers("first_day"))
    assert board.calls["climate"] == 1                       # the first answer shows the tab
    board.page.evaluate("() => { climateAsked -= 3600 * 1000; }")
    board.page.wait_for_timeout(1500)
    assert board.calls["climate"] == 1                       # on the home screen: no more requests
    board.press("tab-bedroom")
    board.page.wait_for_function("() => Date.now() - climateAsked < 5000")
    assert board.calls["climate"] == 2
    board.page.wait_for_timeout(1500)
    assert board.calls["climate"] == 2                       # not again within the minute
