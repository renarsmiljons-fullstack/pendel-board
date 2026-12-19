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
    assert b["sensors"] == ["SENSOR 1 ● In target 40% 20.8° 5 min ago Battery 96%", "SENSOR 2 ▼ Below 38% 21.3° 5 min ago Battery 91%"]
    assert b["title"] == "HUMIDITY · TARGET 40–45%" and b["lines"] == 2 and b["band"] == 1 and b["ran"] > 0
    assert b["keys"] == "Sensor 1 low 31% · avg 37% · high 45% Sensor 2 low 29% · avg 35% · high 43% Humidifier on Misting"
    assert b["on"] == 2                                     # the end of last night, and tonight so far
    assert b["bar"] == "○ Watching humidifier off since 20:15"
    assert b["mode"] == "Auto" and b["range"] == "24 h"
    assert b["foot"].startswith("Sensors read 5 min ago") and not b["footBad"]


def test_target_is_shown_but_cannot_be_changed(open_board):
    board = bedroom(open_board, "first_day")
    buttons = board.page.evaluate("() => [...document.querySelectorAll('#view-bedroom button')].filter(b => !b.hidden).map(b => b.innerText)")
    assert buttons == ["24 h", "7 d", "30 d", "Auto", "Manual", "Off"]
    assert board.page.evaluate("() => document.querySelectorAll('#view-bedroom input, #view-bedroom select').length") == 0


def test_longer_ranges_are_fetched_when_chosen(open_board):
    board = bedroom(open_board, "auto_24h", "7d", "30d")
    for label, words, on in (("7d", "7 d", 8), ("30d", "30 d", 0)):     # a month's on hours would be stripes
        board.page.click(f"#b-ranges [data-range='{label}']")
        board.page.wait_for_function(f"() => climate.range === '{label}'")
        b = board.bedroom()
        assert b["range"] == words and b["lines"] == 2 and b["ran"] == 0 and "Misting" not in b["keys"]
        assert b["on"] == on and ("Humidifier on" in b["keys"]) == bool(on)
    assert "9 Nov" in board.bedroom()["plot"]


def test_mode_buttons_tell_the_service(open_board):
    board = bedroom(open_board, "first_day")
    board.page.click("#b-modes [data-mode='manual']")
    board.page.wait_for_function("() => climate.humidifier.mode === 'manual'")
    assert board.calls["modes"] == ["manual"] and board.bedroom()["mode"] == "Manual"


# ---------- When something is quiet ----------

def test_silent_sensors_are_marked_and_the_footer_warns(open_board):
    b = bedroom(open_board, "sensors_silent").bedroom()
    assert b["quiet"] == [1, 2] and "! Silent" in b["sensors"][0] and "Heard 3 h ago" in b["sensors"][0]
    assert b["bar"] == "!No readings Check batteries and range" and b["alarm"]
    assert b["foot"].startswith("No sensor reading for 3 h") and b["footBad"]


def test_one_silent_sensor_is_a_warning_and_the_other_is_used(open_board):
    b = bedroom(open_board, "sensor_2_silent").bedroom()
    assert b["quiet"] == [2] and b["bar"] == "!Sensor 2 silent Using Sensor 1 only" and not b["alarm"]
    assert b["foot"].startswith("Sensor 2 silent") and b["footBad"]


def test_silent_humidifier_and_empty_tank_are_named(open_board):
    b = bedroom(open_board, "humidifier_silent").bedroom()
    assert b["bar"] == "!Humidifier silent Check plug and Wi-Fi" and b["alarm"] and b["footBad"]
    b = bedroom(open_board, "water_empty").bedroom()
    assert b["bar"] == "!Tank empty Refill the tank" and b["alarm"] and b["foot"].startswith("Tank empty")


def test_before_the_hardware_is_set_up(open_board):
    b = bedroom(open_board, "not_set_up").bedroom()
    assert b["sensors"] == ["SENSOR 1 no reading", "SENSOR 2 no reading"]
    assert b["plot"] == "Sensors not set up yet" and b["bar"] == "Not set up Nothing connected yet" and b["mode"] == ""
    assert board_buttons_disabled(open_board, "not_set_up")


def test_service_that_stops_answering_keeps_the_last_readings_and_says_so(open_board):
    board = bedroom(open_board, "first_day")
    board.page.route("http://127.0.0.1:8081/**", lambda route: route.abort("connectionrefused"))
    board.page.evaluate("() => loadClimate()")
    board.page.wait_for_function("() => document.body.dataset.climate === 'none'")
    b = board.bedroom()
    assert "40% 20.8°" in b["sensors"][0] and b["footBad"]
    assert b["foot"].startswith("Climate service not answering · showing readings from")


def test_service_that_never_answered_says_so_and_the_other_screens_work(open_board):
    board = open_board(BASE, EVENING, view="bedroom")
    b = board.bedroom()
    assert b["plot"] == "No readings to show" and b["bar"] == "!No contact Climate service · retrying" and b["alarm"] and b["footBad"]
    assert not board.page.is_visible("#b-modes .tab")
    assert board.errors == []
    assert board.page.evaluate("() => document.getElementById('hero').dataset.mode")   # the train screen still drew


# ---------- What the system is doing, and the 3-hour run ----------

def board_buttons_disabled(open_board, name):
    board = bedroom(open_board, name)
    return board.page.evaluate("() => [...document.querySelectorAll('#b-modes .tab[data-mode], #b-ranges .tab')].every(b => b.disabled)")


def answers(name, sensors=None, **humidifier):
    """A recorded answer with other readings or humidifier fields, for states the recordings do not hold yet."""
    out = climate_answers(name)
    at = out["24h"]["at"]
    out["24h"]["humidifier"].update({k: v(at) if callable(v) else v for k, v in humidifier.items()})
    for s, (humidity, battery) in zip(out["24h"]["sensors"], sensors or []):
        s["humidity"], s["battery"] = humidity, battery
    return out


def show(open_board, climate):
    return open_board(BASE, EVENING, view="bedroom", orientation="landscape", climate=climate)


def test_bar_says_what_the_system_is_doing(open_board):
    assert bedroom(open_board, "raising").bedroom()["bar"] == "● Humidifying since 21:25"
    assert bedroom(open_board, "manual").bedroom()["bar"] == "Phone app in control Service hands-off"
    assert bedroom(open_board, "auto_24h").bedroom()["charge"] == "service" and bedroom(open_board, "manual").bedroom()["charge"] == "none"


def test_control_off_with_dry_air_is_a_warning(open_board):
    b = bedroom(open_board, "off").bedroom()
    assert b["bar"] == "!Control off Air is below target" and not b["alarm"]
    b = show(open_board, answers("off", sensors=[(42, 96), (41, 91)])).bedroom()
    assert b["bar"] == "Control off Nobody runs the humidifier"


def test_paused_outside_the_night_hours_offers_a_3_hour_run(open_board):
    board = show(open_board, answers("auto_24h", state="resting", can_boost=True, next_start=lambda at: at + 20 * 3600 + 1500))
    b = board.bedroom()
    assert b["bar"] == "◐ Paused until 18:00" and b["charge"] == "none" and b["boost"] == "Start 3-hour run"
    board.press("b-boost")
    board.page.wait_for_function("() => !!climate.humidifier.boost")
    assert board.calls["boosts"] == [True] and board.bedroom()["boost"] == "Stop run"


def test_a_3_hour_run_counts_down_and_can_be_stopped(open_board):
    board = show(open_board, answers("raising", boost=lambda at: {"until": at + 2 * 3600 + 41 * 60}))
    b = board.bedroom()
    assert b["bar"].startswith("● Humidifying 2 h 4") and b["bar"].endswith("min left") and b["boost"] == "Stop run"
    board.press("b-boost")
    board.page.wait_for_function("() => !climate.humidifier.boost")
    assert board.calls["boosts"] == [False]


def test_no_3_hour_button_unless_the_service_offers_it(open_board):
    for name in ("auto_24h", "manual", "off", "water_empty"):
        assert bedroom(open_board, name).bedroom()["boost"] is None


def test_each_sensor_says_where_it_stands(open_board):
    b = show(open_board, answers("auto_24h", sensors=[(52, 96), (47, 91)], state="too_humid")).bedroom()
    assert "▲ Over 50%" in b["sensors"][0] and "▲ Above" in b["sensors"][1] and b["bar"] == "!Too humid Stopped until it drops"


def test_humidifier_switched_off_by_hand_asks_for_a_hand(open_board):
    b = show(open_board, answers("auto_24h", state="powered_off")).bedroom()
    assert b["bar"] == "!Humidifier is off Switch it on by hand" and b["alarm"] and b["footBad"]


def test_both_sensors_silent_outside_auto_still_draws_the_bar(open_board):
    for mode in ("manual", "off"):
        board = show(open_board, answers("sensors_silent", mode=mode, state=mode))
        b = board.bedroom()
        assert b["bar"] == "!No readings Check batteries and range" and not b["alarm"] and board.errors == []


def test_sensors_far_apart_say_which_is_drier(open_board):
    b = show(open_board, answers("auto_24h", sensors=[(45, 96), (40, 91)])).bedroom()
    assert "5 points drier" in b["sensors"][1] and "drier" not in b["sensors"][0]


def test_low_battery_is_marked_and_the_footer_warns(open_board):
    b = show(open_board, answers("auto_24h", sensors=[(42, 96), (41, 9)])).bedroom()
    assert "! Battery 9%" in b["sensors"][1] and b["foot"].startswith("Sensor 2 battery low") and b["footBad"]


def test_a_day_with_little_history_shows_the_last_hours(open_board):
    b = bedroom(open_board, "raising").bedroom()
    assert b["title"] == "TARGET 40–45% · FROM 21:15" and "20:00" in b["plot"] and "06:00" not in b["plot"]


# ---------- Asking only when someone is looking ----------

def test_asks_every_minute_on_the_bedroom_screen_and_not_at_all_elsewhere(open_board):
    board = open_board(BASE, EVENING, view=None, climate=climate_answers("first_day"))
    assert board.calls["climate"] == 1                       # the first answer shows the tab
    board.page.evaluate("() => { climateAsked -= 3600 * 1000; }")
    board.page.wait_for_timeout(1500)
    assert board.calls["climate"] == 1                       # on the home screen: no more requests
    with board.page.expect_response(lambda r: "/climate" in r.url):   # wait for the answer itself, not for the asking
        board.press("tab-bedroom")
    assert board.calls["climate"] == 2
    board.page.wait_for_timeout(1500)
    assert board.calls["climate"] == 2                       # not again within the minute
