"""Resolve this checkout's ERP export directory, without probing other drives."""
import argparse
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KEY = "phoenixes.erpSource"


def erp_source(*, initialize=False):
    result = subprocess.run(
        ["git", "-C", str(ROOT), "config", "--local", "--get", KEY],
        stdout=subprocess.PIPE, encoding="utf-8",
    )
    if result.returncode not in (0, 1):
        raise SystemExit("無法讀取這份專案的 ERP 資料夾設定。")
    saved = result.stdout.rstrip("\r\n")
    if saved:
        return Path(saved)
    folder = Path.home() / "封膜庫存ERP"
    if initialize:
        folder.mkdir(exist_ok=True)
    return folder


def save_source(folder):
    if (ROOT / ".git").is_file():
        raise SystemExit("請回正式專案設定 ERP 資料夾。開發副本沿用同一份設定。")
    folder = Path(folder).expanduser().absolute()
    if not folder.is_dir():
        raise SystemExit("找不到指定的 ERP 資料夾，原設定保持不變。")
    subprocess.run(["git", "-C", str(ROOT), "config", "--local", KEY, str(folder)], check=True)
    if erp_source() != folder:
        raise SystemExit("設定讀回不一致，請重新選擇資料夾。")
    return folder


def choose_folder():
    try:
        from tkinter import Tk, filedialog
    except ImportError:
        raise SystemExit("此 Python 未安裝 Tk。請把 ERP 資料夾拖曳到「設定ERP資料夾.cmd」。")
    root = Tk()
    root.withdraw()
    try:
        root.attributes("-topmost", True)
        return filedialog.askdirectory(
            parent=root, title="選擇放置 ERP Excel 報表的資料夾", initialdir=str(Path.home())
        )
    finally:
        root.destroy()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--choose", action="store_true")
    options.add_argument("--save", type=Path)
    options.add_argument("--initialize", action="store_true")
    args = parser.parse_args()
    if args.choose:
        selected = choose_folder()
        if selected:
            print("已設定 ERP 匯出資料夾", save_source(selected))
        else:
            print("已取消，原設定保持不變。")
    elif args.save:
        print(save_source(args.save))
    else:
        print(erp_source(initialize=args.initialize))
