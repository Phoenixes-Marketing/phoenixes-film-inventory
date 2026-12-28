"""Exercise the restored ERP readers without publishing or changing tracked data."""
import argparse
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

from build_average_cost import build_average_cost, latest_movement_workbook
from build_purchase_alerts import DEFAULT_SOURCE, build_settings
from erp_source import erp_source
from refresh_inventory_history import HISTORY, SHIPMENTS, STOCK, read, record, refresh


def verify(source):
    if not source.is_dir():
        raise SystemExit("找不到 ERP 匯出資料夾，請重新選擇。")
    app = Path(__file__).resolve().parents[1] / "public" / "phoenixes-film-inventory"
    with TemporaryDirectory(prefix="inventory-restore-") as folder:
        scratch = Path(folder)
        for asset in (STOCK, HISTORY, SHIPMENTS):
            copyfile(app / asset[0], scratch / asset[0])
        if refresh(source, scratch):
            raise SystemExit("報表檢查失敗")
        stock = read(scratch, STOCK)
        record(read(scratch, HISTORY), stock)
        settings = build_settings(DEFAULT_SOURCE)
        if not settings["settings"] or not stock["items"]:
            raise SystemExit("沒有可用的庫存或採購設定")
        print(f"庫存 {len(stock['items'])} 項，採購設定 {len(settings['settings'])} 項，出貨統計至 {read(scratch, SHIPMENTS)['through']}")
        movement = latest_movement_workbook(source)
        if movement:
            path, day = movement
            costs = build_average_cost(path, day, stock)
            print(f"成本報表 {day}，符合 {costs['summary']['matchedItemCount']} 項")
        else:
            print("未找到異動明細，本次未驗證成本解析。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path)
    verify(parser.parse_args().source or erp_source())
