"""The food list: one list for the whole app, owned by the diary service.

The coach does not keep a table of its own. It reads the diary's list (`GET /api/foods?all=1`), so a food added
in the app's Foods screen, by hand or from the chat, is known to the coach within seconds. The list is kept for
a few seconds; if the diary cannot be reached the last list is used, and without one the coach simply finds no
foods (it says "estimate" rather than guessing).
"""
from __future__ import annotations

import json
import logging
import os
import time
import urllib.request

log = logging.getLogger(__name__)

TTL_S = 15
TIMEOUT_S = 2

_cache: dict = {"at": 0.0, "foods": [], "fixed": False, "version": None}


def diary_url() -> str:
    return os.getenv("DIARY_API_URL", "").strip().rstrip("/")


def convert(f: dict) -> dict | None:
    """A diary food (values per 100 g) as the coach uses it: values for one default serving."""
    try:
        unit = next(iter(f["servings"]))
        k = float(f["servings"][unit]) / 100
        p = f["per100"]
        return {
            "id": str(f["id"]), "name": str(f["name"]), "unit": unit,
            "kcal": round(p["kcal"] * k), "protein": round(p["protein"] * k, 1),
            "carbs": round(p["carbs"] * k, 1), "fat": round(p["fat"] * k, 1),
            "aliases": list(dict.fromkeys([str(f["name"]).lower(), *map(str, f.get("aliases") or [])])),
            "sweet": bool(f.get("sweet")), "custom": bool(f.get("custom")),
        }
    except (KeyError, StopIteration, TypeError, ValueError):
        return None


def _remote_version(base: str) -> str | None:
    """The diary's fingerprint of its food list, or None if it cannot say (then the whole list is fetched)."""
    try:
        with urllib.request.urlopen(f"{base}/api/foods/version", timeout=TIMEOUT_S) as r:
            v = json.load(r)
        return str(v["version"]) if isinstance(v, dict) and v.get("version") else None
    except Exception:
        return None


def _fetch() -> list[dict] | None:
    base = diary_url()
    if not base:
        return None
    version = _remote_version(base)
    if version is not None and version == _cache["version"] and _cache["foods"]:
        return _cache["foods"]  # unchanged: no need to download the list again
    try:
        with urllib.request.urlopen(f"{base}/api/foods?all=1", timeout=TIMEOUT_S) as r:
            rows = json.load(r)
        foods = [c for c in map(convert, rows) if c]
        if foods:
            _cache["version"] = version
        return foods or None
    except Exception as e:  # diary down or slow: keep what we have
        log.warning("food list not refreshed: %s", e)
        return None


def foods() -> list[dict]:
    """The current list (the same list object until it changes, so callers can cache on identity)."""
    if _cache["fixed"]:
        return _cache["foods"]
    if time.monotonic() - _cache["at"] > TTL_S:
        _cache["at"] = time.monotonic()  # one try per interval, also when it fails
        fresh = _fetch()
        if fresh is not None and fresh != _cache["foods"]:
            _cache["foods"] = fresh
    return _cache["foods"]


def set_foods(rows: list[dict] | None) -> None:
    """Use this list (already in the coach's shape) and never fetch; None goes back to fetching. For tests."""
    if rows is None:
        _cache.update(at=0.0, foods=[], fixed=False, version=None)
    else:
        _cache.update(foods=rows, fixed=True)
