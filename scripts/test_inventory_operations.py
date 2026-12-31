"""Windows integration tests. All pushes go to a disposable local Git repository."""
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import unittest


SCRIPTS = Path(__file__).resolve().parent
PS = ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]
ENTRY = PS + ["scripts/update_online_inventory.ps1", "-NoOpen"]
DATA = "public/phoenixes-film-inventory/dashboard-data.js"


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], stderr=subprocess.PIPE,
                                   encoding="utf-8", timeout=20).strip()


def commit(root, file, value):
    (root / file).write_text(value, encoding="utf-8")
    git(root, "add", "--", file)
    git(root, "commit", "-qm", "fixture")
    return git(root, "rev-parse", "HEAD")


class OperationTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = self.root = Path(folder.name) / "正式 專案"
        root.mkdir()
        self.remote = root.parent / "remote.git"
        git(root, "init", "-q", "-b", "main")
        git(root, "config", "user.name", "test")
        git(root, "config", "user.email", "test@example.invalid")
        git(root, "init", "-q", "--bare", str(self.remote))
        git(root, "remote", "add", "github", str(self.remote))
        (root / "scripts").mkdir()
        (root / DATA).parent.mkdir(parents=True)
        (root / ".gitignore").write_text("/.deploy/\n", encoding="utf-8")
        for name in ["new_development.ps1", "update_online_inventory.ps1", "inventory_operations.ps1"]:
            shutil.copyfile(SCRIPTS / name, root / "scripts" / name)
        # Never call production services. Signal that the lock covers the entire pipeline.
        (root / "scripts/inventory_pipeline.ps1").write_text("""
param($InventoryLock,[switch]$CodeOnly,$Source,[switch]$NoOpen,[switch]$SkipVerify)
if (-not $InventoryLock.CanWrite) {exit 5}
if ($Source -eq 'fail') {exit 2}
if ($Source -eq 'wait' -or ($CodeOnly -and (Test-Path .deploy/hold-release))) {
    New-Item .deploy/running -ItemType File | Out-Null
    while (-not (Test-Path .deploy/resume)) {Start-Sleep -Milliseconds 100}
}
if ($CodeOnly) {Write-Host 'RELEASE'} else {Write-Host 'DAILY'}
exit 0
""", encoding="utf-8")
        git(root, "add", ".")
        commit(root, DATA, "0")
        git(root, "push", "-q", "github", "main", "main:gh-pages")
        result = self.invoke(PS + ["scripts/new_development.ps1", "-Name", "test"])
        self.assertEqual(result.returncode, 0, result.stdout)
        self.dev = root / ".deploy/dev-test"

    def invoke(self, args, where=None):
        return subprocess.run(args, cwd=where or self.root, timeout=20,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT)

    def start(self, args):
        process = subprocess.Popen(args, cwd=self.root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        def close():
            if process.poll() is None:
                process.kill()
            process.communicate(timeout=5)
        self.addCleanup(close)
        return process

    def wait_inside(self, process):
        for _ in range(100):
            if (self.root / ".deploy/running").exists():
                return
            if process.poll() is not None:
                self.fail(process.stdout.read())
            time.sleep(0.1)
        self.fail("did not reach the locked section")

    def test_queued_release_preserves_three_updates_and_ignores_uncommitted_preview(self):
        sha = commit(self.dev, "feature.txt", "tested")
        (self.dev / DATA).write_text("preview", encoding="utf-8")
        self.assertEqual(git(self.root, "status", "--porcelain"), "")
        self.assertNotEqual(self.invoke(ENTRY, self.dev).returncode, 0)
        daily = self.start(ENTRY + ["-Source", "wait"])
        self.wait_inside(daily)
        release = self.start(ENTRY + ["-ReleaseCommit", sha])
        for i in range(1, 4):
            commit(self.root, DATA, str(i))
            git(self.root, "push", "-q", "github", "main")
        self.assertIsNone(release.poll())
        self.assertFalse((self.root / "feature.txt").exists())
        (self.root / ".deploy/resume").touch()
        self.assertIn(b"DAILY", daily.communicate(timeout=15)[0])
        result = release.communicate(timeout=20)[0]
        self.assertEqual(release.returncode, 0, result)
        self.assertIn(b"RELEASE", result)
        self.assertEqual(git(self.remote, "show", "main:" + DATA), "3")
        self.assertEqual(git(self.remote, "show", "main:feature.txt"), "tested")
        self.assertEqual(git(self.root, "status", "--porcelain"), "")

    def test_refresh_waits_for_release_and_crashed_holder_does_not_leave_a_stale_lock(self):
        sha = commit(self.dev, "feature.txt", "ready")
        (self.root / ".deploy/hold-release").touch()
        release = self.start(ENTRY + ["-ReleaseCommit", sha])
        self.wait_inside(release)
        daily = self.start(ENTRY)
        time.sleep(1.5)
        self.assertIsNone(daily.poll())
        release.kill()
        release.communicate(timeout=5)
        self.assertIn(b"DAILY", daily.communicate(timeout=10)[0])
        self.assertEqual(daily.returncode, 0)
        self.assertEqual(self.invoke(ENTRY + ["-Source", "fail"]).returncode, 2)

    def test_refuse_feature_that_committed_preview_data_even_if_reverted(self):
        commit(self.dev, DATA, "preview")
        sha = commit(self.dev, DATA, "0")
        result = self.invoke(ENTRY + ["-ReleaseCommit", sha])
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"code-only branch", result.stdout)
        self.assertEqual(git(self.root, "rev-parse", "HEAD"), git(self.remote, "rev-parse", "main"))

    def test_code_divergence_stops_before_merge(self):
        sha = commit(self.dev, "feature.txt", "test")
        commit(self.root, "feature.txt", "new production")
        git(self.root, "push", "-q", "github", "main")
        result = self.invoke(ENTRY + ["-ReleaseCommit", sha])
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"Production code changed", result.stdout)
        self.assertEqual(git(self.root, "status", "--porcelain"), "")


if __name__ == "__main__":
    unittest.main()
