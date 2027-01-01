"""Probe the extensionless verifier in a tiny disposable Git checkout."""

import os
import subprocess
import sys
import tempfile
from importlib.machinery import SourceFileLoader
from pathlib import Path
from types import ModuleType, SimpleNamespace

import pytest

SCRIPT = Path(__file__).parents[1] / ".agents/skills/verify-estate-value-index/verify"


def git(root: Path, *args: str) -> None:
    subprocess.run(["git", *args], cwd=root, check=True, capture_output=True)


@pytest.fixture
def verifier(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> ModuleType:
    for key in list(os.environ):
        if key.startswith("GIT_"):
            monkeypatch.delenv(key)
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", os.devnull)
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    git(tmp_path, "init", "-b", "feature")
    (tmp_path / "api_server.py").write_text("# original\n")
    git(tmp_path, "add", ".")
    git(tmp_path, "-c", "user.name=Test", "-c", "user.email=t@example.org", "commit", "-m", "seed")

    monkeypatch.setattr(sys, "path", sys.path.copy())
    module = ModuleType("verifier")
    module.__file__ = str(SCRIPT)
    SourceFileLoader(module.__name__, str(SCRIPT)).exec_module(module)
    monkeypatch.setattr(sys.modules["harness"], "ROOT", tmp_path)
    monkeypatch.setattr(module, "ROOT", tmp_path)
    return module


def test_checkout_guard_detects_second_edit_and_tracks_rename(
    verifier: ModuleType, tmp_path: Path
) -> None:
    path = tmp_path / "api_server.py"
    path.write_text("# existing edit\n")
    before = verifier.checkout_state()
    assert verifier.changed_state(before) == []
    path.write_text("# unintended write\n")
    assert verifier.changed_state(before) == [path.name]

    moved = tmp_path / "new name\nwith newline.py"
    git(tmp_path, "mv", path.name, moved.name)
    before = verifier.checkout_state()
    moved.write_text("# another edit\n")
    assert verifier.changed_state(before) == [moved.name]


def test_single_branch_checkout_verifies_every_drive(verifier: ModuleType, tmp_path: Path) -> None:
    assert verifier.select_changed() == list(verifier.DRIVES)
    git(tmp_path, "branch", "main")
    (tmp_path / "api_server.py").write_text("# prediction change\n")
    assert "serve" in verifier.select_changed()


def test_training_failure_removes_scratch(
    verifier: ModuleType, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    scratch = tmp_path / ".git" / "scratch"
    scratch.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(scratch))

    def fail(run) -> None:
        assert run.scratch.is_dir()
        raise verifier.DriveFailure("injected failure")

    shared = verifier.Shared(tmp_path, fail)
    with pytest.raises(verifier.DriveFailure, match="injected failure"):
        shared.models()
    shared.cleanup()
    assert not list(scratch.iterdir())


@pytest.mark.parametrize("path", ["web/src/app/api/predict/route.ts", "scripts/evi_tracker.py"])
def test_web_change_selects_browser(verifier: ModuleType, tmp_path: Path, path: str) -> None:
    git(tmp_path, "branch", "main")
    route = tmp_path / path
    route.parent.mkdir(parents=True, exist_ok=True)
    route.touch()
    assert "web" in verifier.select_changed()


def test_drive_exit_zero_is_a_failure(
    verifier: ModuleType, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def stop(_run, _shared) -> None:
        raise SystemExit(0)

    monkeypatch.setitem(verifier.DRIVES, "early", SimpleNamespace(run=stop))
    result, detail, _ = verifier.run_drive("early", tmp_path, verifier.Shared(tmp_path))
    assert result == "FAIL" and "SystemExit" in detail
