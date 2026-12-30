"""Refresh inventory and shipment history from ERP exports."""
import argparse
import json
import math
import msvcrt
import os
from datetime import date
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import BadZipFile

from build_shipping_summary import TARGET_WAREHOUSES, shipment_summary
from build_average_cost import file_sha256, latest_movement_workbook
from build_dashboard import inventory_workbook_signature, latest_xlsx, parse_inventory


STOCK = "dashboard-data.js", "INVENTORY_DASHBOARD_DATA"
HISTORY = "stock-history-data.js", "FILM_STOCK_HISTORY"
SHIPMENTS = "shipment-summary.js", "FILM_CYCLES"


def read(app, asset):
    name, variable = asset
    text = (app / name).read_text(encoding="utf-8").strip()
    prefix = f"window.{variable} = "
    if not text.startswith(prefix):
        raise ValueError(f"無法讀取既有資料：{name}")
    return json.loads(text[len(prefix):].removesuffix(";"))


def write(app, asset, data):
    name, variable = asset
    payload = f"window.{variable} = " + json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + ";\n"
    with NamedTemporaryFile(dir=app, suffix=".tmp", delete=False, mode="w", encoding="utf-8") as file:
        path = Path(file.name)
        file.write(payload)
    try:
        os.replace(path, app / name)
    finally:
        path.unlink(missing_ok=True)


def stock_date(data):
    day, = data["source"]["reportDates"]
    return date.fromisoformat(day.replace("/", "-"))


def record(history, stock):
    day = stock_date(stock).isoformat()
    totals = {}
    if set(stock["warehouseOrder"]) != set(TARGET_WAREHOUSES) or stock["summary"]["unmatchedItems"]:
        raise ValueError("倉別或未分類品項需核對")
    for item in stock["items"]:
        code, qty = item["code"], item["visibleTotal"]
        if not code or code in totals or not math.isfinite(qty) or not math.isclose(qty, sum(item["warehouses"].values()), abs_tol=0.03):
            raise ValueError("品號重複或五倉合計不符")
        totals[code] = qty
    if not totals or not math.isclose(sum(totals.values()), stock["summary"]["visibleGrandTotal"], abs_tol=0.01):
        raise ValueError("庫存總數需核對")
    dates = history["dates"]
    new_dates = sorted(set(dates) | {day})
    items = {}
    for code in sorted(set(history["items"]) | set(totals)):
        values = dict(zip(dates, history["items"].get(code, [])))
        values[day] = totals.get(code)
        items[code] = [values.get(d) for d in new_dates]
    return {"dates": new_dates, "items": items}


def refresh(source, app):
    stock, history, shipments = (read(app, asset) for asset in (STOCK, HISTORY, SHIPMENTS))
    original_stock = stock
    errors = []
    stock_changed = False
    try:
        if source.is_file() and not inventory_workbook_signature(source)[0]:
            workbook = None
        else:
            try:
                workbook = latest_xlsx(source)
            except FileNotFoundError:
                workbook = None
        if workbook:
            candidate = parse_inventory(workbook)
            current_key = stock_date(stock), stock["source"]["lastModified"]
            candidate_key = stock_date(candidate), candidate["source"]["lastModified"]
            if candidate_key >= current_key:
                saved = record(history, candidate)
                if set(i["code"] for i in stock["items"]) - {i["code"] for i in candidate["items"]}:
                    raise ValueError("分庫表缺少現有品號，請確認匯出範圍")
                if saved != history:
                    write(app, HISTORY, saved)
                if candidate_key > current_key or candidate["items"] != stock["items"]:
                    write(app, STOCK, candidate)
                    stock_changed = True
                stock, history = candidate, saved
    except (OSError, ValueError, TypeError, KeyError, BadZipFile) as error:
        stock = original_stock
        errors.append(f"庫存：{error}")
    print("庫存已更新" if stock_changed else "庫存沿用上次資料")

    shipment_changed = False
    try:
        selected = latest_movement_workbook(source)
        if selected:
            workbook, _ = selected
            fingerprint = file_sha256(workbook)
            if fingerprint != shipments.get("sourceHash") or "daily" not in shipments or "byWarehouse" not in shipments:
                candidate = shipment_summary(workbook, set(history["items"]))
                if file_sha256(workbook) != fingerprint:
                    raise ValueError("異動明細仍在變動，請稍後再試")
                if candidate["through"] >= shipments["through"]:
                    # Replace each covered product/day or product/week, including zero shipments.
                    for field in ("weekly", "byWarehouse", "daily"):
                        combined = shipments.get(field, {}).copy()
                        for period, values in candidate[field].items():
                            combined[period] = {**combined.get(period, {}), **values}
                        candidate[field] = combined
                    candidate["sourceHash"] = fingerprint
                    write(app, SHIPMENTS, candidate)
                    shipment_changed = True
    except (OSError, ValueError, AssertionError, TypeError, KeyError, BadZipFile) as error:
        errors.append(f"出貨：{error or '報表格式或範圍未通過核對'}")
    print("出貨已更新" if shipment_changed else "出貨沿用上次資料")
    for error in errors:
        print(error)
    return 1 if errors else 0


if __name__ == "__main__":
    from erp_source import erp_source
    args = argparse.ArgumentParser()
    args.add_argument("--app", type=Path, required=True)
    args.add_argument("--source", type=Path)
    options = args.parse_args()
    source = options.source or erp_source()
    app = options.app
    if not source.exists():
        raise SystemExit("找不到報表來源。沿用上次保存的資料。")
    with (app / ".inventory-history.lock").open("a+b") as lock:
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            raise SystemExit("另一個更新正在執行，請稍後再試。")
        raise SystemExit(refresh(source, app))
