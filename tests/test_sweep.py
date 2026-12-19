"""Sweep tests: step the clock minute by minute through real recorded responses
and check every rule the board must keep, in both orientations.

Each recorded fixture is swept from the moment it was recorded. The real
Kallhäll morning recording is also shifted in time (all other fields kept),
so the sweep covers the whole 06:00-07:30 window, including the 07:10 cutoff.

The recorder adds about a hundred responses each weekday, and most repeat a situation already
recorded (the same lift notice, the same small delay). So a normal run sweeps one recording per
situation: what the rules in tests/reference.py and the list's layout depend on. `SWEEP=all`
sweeps every recording; the daily recorder (.github/workflows/record.yml) runs that.
"""
from __future__ import annotations

import os
import re
from datetime import datetime, timedelta

import pytest

from conftest import BASE_MORNING, RECORDED, WEATHER, iso, load_fixture, recorded_local_time, shifted, weather_for
from reference import CANCELLED_STATES, CITY_BOUND, GONE_JOURNEYS, GONE_STATES, at, expected_view, is_morning, minutes_shown

SWEEP_ALL = os.environ.get("SWEEP") == "all"



def hhmm(dt: datetime) -> str:
    return dt.strftime("%H:%M")


def situation(response: dict) -> frozenset:
    """What the board's rules and its list layout depend on in a response. Two recordings with the same
    situation exercise the same paths, so a normal run sweeps only the first of them."""
    found, city = set(), 0
    for d in response.get("departures", []):
        if d.get("direction_code") != CITY_BOUND:
            continue
        journey = d.get("journey") or {}
        if d.get("state") in GONE_STATES or journey.get("state") in GONE_JOURNEYS:
            kind = "gone"
        elif d.get("state") in CANCELLED_STATES or journey.get("state") == "CANCELLED":
            kind = "cancelled"
        else:
            kind = "live"
        found.add(kind)
        city += kind != "gone"
        if d.get("expected") and d["expected"] != d.get("scheduled"):
            found.add("late")
        if journey.get("prediction_state") not in (None, "NORMAL"):
            found.add("prediction")
        if d.get("deviations"):
            found.add("note")
    if response.get("stop_deviations"):
        found.add("station notice")
    found.add(("city-bound", min(city, 5)))   # the list shows at most 4 rows
    return frozenset(found)


def recordings_to_sweep() -> list[str]:
    if SWEEP_ALL:
        return RECORDED
    seen, chosen = set(), []
    for path in RECORDED:                     # sorted by date: the first of each situation stays the same
        s = situation(load_fixture(path)["response"])
        if s not in seen:
            seen.add(s)
            chosen.append(path)
    return chosen


def sweep_cases():
    """(id, response, weather, start, minutes to sweep)"""
    cases = []
    for path in recordings_to_sweep():
        fx = load_fixture(path)
        start = recorded_local_time(fx)
        wx_path = weather_for(path)
        wx = load_fixture(wx_path)["response"] if wx_path else None
        cases.append((path.split("/")[-1], fx["response"], wx, start, 75))
    # The real morning, shifted so the sweep crosses every part of the morning window
    base = load_fixture(BASE_MORNING)
    rec = recorded_local_time(base)
    for shift in (-60, -45, -30, -15):
        cases.append((f"kallhall_shift{shift}", shifted(base["response"], shift), None, rec + timedelta(minutes=shift - 20), 100))
    # The same real morning with each real weather recording of that morning
    for name, path in WEATHER.items():
        cases.append((f"kallhall_shift-30_{name}", shifted(base["response"], -30), load_fixture(path)["response"],
                      rec + timedelta(minutes=-50), 100))
    return cases


CASES = sweep_cases()


def check(state: dict, response: dict, weather: dict | None, now: datetime, errors: list[str]) -> list[str]:
    """Every rule the board must keep at this moment. Returns the broken ones."""
    bad = []
    ref = expected_view(response, now, weather)
    if errors:
        bad.append(f"page errors: {errors}")
    if state["pageOverflowX"] or state["pageOverflowY"]:
        bad.append("page content overflows the screen")
    if state["listClipped"]:
        bad.append("departures list is clipped")

    live_times = {hhmm(t.expected) for t in ref["live"]}
    for r in state["rows"]:
        if r["time"] not in live_times:
            bad.append(f"row {r['time']} is not a live city-bound train")
        if not r["cancelled"]:
            t = next(t for t in ref["live"] if hhmm(t.expected) == r["time"])
            want = minutes_shown(now, t.expected) + " min"
            if r["min"].replace("≈", "") != want:
                bad.append(f"row {r['time']} shows {r['min']!r}, expected {want!r}")

    if not ref["catchable"]:
        if state["mode"] != "empty":
            bad.append(f"no catchable train, but mode is {state['mode']!r}")
        return bad

    f = ref["featured"]
    if state["mode"] != ref["mode"]:
        bad.append(f"mode {state['mode']!r}, expected {ref['mode']!r}")
    if state["train"] != hhmm(f.expected):
        bad.append(f"featured {state['train']}, expected {hhmm(f.expected)}")
    if state["left"] != ref["left"]:
        bad.append(f"train-leaves-in {state['left']}, expected {ref['left']}")
    if ref["mode"] == "leave" and state["big"] != ref["big"]:
        bad.append(f"leave-in {state['big']}, expected {ref['big']}")
    if state["pace"] != ref["pace"]:
        bad.append(f"pace {state['pace']!r}, expected {ref['pace']!r}")
    if state["wx"] != (ref["weather"] or ""):
        bad.append(f"weather {state['wx']!r}, expected {ref['weather']!r}")
    mine = [r for r in state["rows"] if r["mine"]]
    if len(mine) != 1 or mine[0]["time"] != state["train"]:
        bad.append(f"your train {state['train']} is not exactly once in the list: {[r['time'] for r in mine]}")
    if any(r["cancelled"] and r["mine"] for r in state["rows"]):
        bad.append("a cancelled train is featured")

    # The list is the next trains you can still catch, in order, whichever train is yours.
    # Only the named trains may follow out of order: yours, and the band's "Last on-time train".
    upcoming = [hhmm(t.expected) for t in ref["catchable"]]
    listed = [r["time"] for r in state["rows"] if not r["cancelled"]]
    named = {state["train"], *re.findall(r"Last on-time train: (\d\d:\d\d)", state["band"])}
    core = list(listed)
    while core and core[-1] in named and core != upcoming[:len(core)]:
        core.pop()
    if core != upcoming[:len(core)]:
        bad.append(f"list {listed} is not the next trains {upcoming[:4]} followed by the named trains {sorted(named)}")
    if len(state["rows"]) > 4:
        bad.append(f"list shows {len(state['rows'])} rows; the limit is 4")
    if ref["morning"]:
        # "On time for work · N trains left · last HH:MM" may name a train beyond the 4 rows: the list
        # stays the plain next trains. Once the band is about the last on-time train, the list shows it.
        if "Last on-time train" in state["band"]:
            t = re.search(r"Last on-time train: (\d\d:\d\d)", state["band"]).group(1)
            if t not in {r["time"] for r in state["rows"]}:
                bad.append(f"band's last on-time train {t} is not in the list")
    if "Track change" in state["heroText"] + " ".join(r["note"] for r in state["rows"]):
        bad.append("shows a track change that no SL message reported")
    return bad


# Portrait and the 1024×600 landscape only: one more size would add a third to the run time
@pytest.mark.parametrize("orientation", ["portrait", "landscape"])
@pytest.mark.parametrize("case_id,response,weather,start,span", CASES, ids=[c[0] for c in CASES])
def test_sweep(open_board, case_id, response, weather, start, span, orientation):
    board = open_board(response, start, orientation, weather=weather)
    # on the minute and mid-minute, to catch rounding
    moments = [start.replace(second=0) + timedelta(minutes=minute, seconds=second)
               for minute in range(span) for second in (0, 31)]
    failures = []
    for now, state in zip(moments, board.states_at(moments)):
        for problem in check(state, response, weather, now, board.errors):
            failures.append(f"{now:%a %H:%M:%S}: {problem}")
    assert not failures, f"{len(failures)} problems, first 15:\n" + "\n".join(failures[:15])
