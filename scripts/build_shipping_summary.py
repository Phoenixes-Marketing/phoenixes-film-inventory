"""Summarize ERP shipment quantities for the inventory dashboard."""
import re
from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal

from build_dashboard import TARGET_WAREHOUSES, normalize_warehouse_name, workbook_rows


def shipment_summary(workbook, codes):
    rows, _ = workbook_rows(workbook)
    assert rows[3]["A"] == "庫存異動明細表"
    assert [rows[6].get(c) for c in ("A", "E", "G", "N")] == ["日期", "單別", "數量", "倉庫"]
    printed, = {date.fromisoformat(r["W"].replace("/", "-")) for r in rows.values() if r.get("U") == "列印日期："}
    periods = {r["B"] for r in rows.values() if r.get("A") == "日期起迄:"}
    period, = periods
    bounds = re.fullmatch(r"(\d{4})年(\d{1,2})月(\d{1,2})日至(\d{4})年(\d{1,2})月(\d{1,2})日", period)
    if not bounds:
        raise ValueError("無法核對 ERP 日期範圍")
    dates = tuple(map(int, bounds.groups()))
    lower, upper = date(*dates[:3]), date(*dates[3:])
    pages = [tuple(map(int, r["W"].split("/"))) for r in rows.values() if "頁" in r.get("U", "") and "次" in r["U"]]
    assert pages and pages == [(n, len(pages)) for n in range(1, len(pages) + 1)], "報表頁次不完整"
    # A print-day export may only include part of that day or contain future-dated entries.
    end = min(printed - timedelta(days=1), upper)
    assert lower <= end
    seen = set()
    sales = defaultdict(Counter)
    daily_sales = defaultdict(Counter)
    scope = set(TARGET_WAREHOUSES)
    code = None
    for r in rows.values():
        if r.get("A") == "產品名稱:":
            code = r["B"].split()[0]
            if code in codes:
                if r["U"].split()[-1] != "卷":
                    raise ValueError("品項數量單位與庫存不符")
                seen.add(code)
        kind = r.get("E")
        warehouse = normalize_warehouse_name(r.get("N"))
        if kind not in {"銷貨", "銷退"} or code not in codes or warehouse not in scope:
            continue
        day = date.fromisoformat(r["A"].replace("/", "-"))
        if not lower <= day <= end:
            continue
        qty = Decimal(r["G"].replace(",", ""))
        assert qty.is_finite() and (qty <= 0 if kind == "銷退" else qty >= 0)
        sales[code][day] += qty
        if kind == "銷貨" and qty > 0:
            daily_sales[day, code][warehouse] += qty
    # An empty warehouse map means a covered day with no sales. Missing days
    # or items are unknown, so a date range must not treat them as zero.
    daily = {}
    shipped = defaultdict(Counter)
    day = lower
    while day <= end:
        monday = day - timedelta(days=day.weekday())
        values = {}
        for code in sorted(seen):
            amounts = daily_sales.get((day, code), {})
            values[code] = {name: float(qty) for name, qty in amounts.items()}
            shipped[monday, code].update(amounts)
        daily[day.isoformat()] = values
        day += timedelta(days=1)
    weekly = {}
    by_warehouse = {}
    monday = lower + timedelta(days=(-lower.weekday()) % 7)
    while monday + timedelta(days=6) <= end:
        week = monday.isoformat()
        weekly[week] = {}
        by_warehouse[week] = {}
        for code in sorted(seen):
            amounts = shipped[monday, code]
            weekly[week][code] = float(sum(amounts.values()))
            by_warehouse[week][code] = {name: float(qty) for name, qty in amounts.items()}
        monday += timedelta(days=7)
    recent = end - timedelta(days=29)
    items = {code: {"net30": float(sum(qty for day, qty in sales[code].items() if recent <= day <= end))
                    if lower <= recent else None} for code in sorted(seen)}
    return {"through": end.isoformat(), "weekly": weekly, "byWarehouse": by_warehouse,
            "daily": daily, "items": items}
