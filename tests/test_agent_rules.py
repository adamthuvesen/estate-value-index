"""Keep the Enforced Rules table navigable as checks move or get renamed."""

import ast
import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def defines(path: Path, name: str) -> bool:
    if not path.is_file() or not path.resolve().is_relative_to(ROOT):
        return False
    source = path.read_text(encoding="utf-8")
    if path.suffix == ".py":
        return any(
            node.name == name
            for node in ast.parse(source).body
            if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef)
        )
    if path.suffix in {".ts", ".tsx"}:
        # A named Jest callback may follow the test title or start on the next line.
        function = r"^[ \t]*(?:export |(?:test|it)\(.*?,\s*)?(?:async )?function\s+([\w$]+)\s*\("
        return name in re.findall(function, source, re.MULTILINE)
    if path.name == "pyproject.toml":
        contracts = tomllib.loads(source)["tool"]["importlinter"]["contracts"]
        return any(contract["name"] == name for contract in contracts)
    if path.name == "justfile":
        return name in re.findall(r"^([\w-]+)(?:[ \t][^:\n]+)?:(?!=)", source, re.MULTILINE)
    return path.name == ".gitignore" and name in source.splitlines()


def test_enforced_rules_cite_existing_definitions() -> None:
    agents = (ROOT / "AGENTS.md").read_text(encoding="utf-8")
    table = agents.partition("## Enforced Rules\n")[2].split("\n## ", 1)[0].strip().splitlines()
    assert len(table) > 2 and table[0] == "| Rule | Enforced by |", "Missing AGENTS.md rules table"
    assert re.fullmatch(r"\| *-+ *\| *-+ *\|", table[1]), "Missing AGENTS.md table separator"
    for row in table[2:]:
        rule, cell = row.strip("|").split("|")
        for citation in cell.split(","):
            match = re.fullmatch(r"`([^`]+?)::([^`]+)`", citation.strip())
            assert match, f"AGENTS.md: cite `path::name` for {rule.strip()}"
            path, name = match.groups()
            assert defines(ROOT / path, name), (
                f"AGENTS.md: update stale citation {citation.strip()}"
            )


def test_citation_requires_a_definition_with_the_exact_name() -> None:
    api = ROOT / "api_server.py"
    assert defines(api, "_verify_model_integrity")
    assert not defines(api, "_verify_model")
    assert not defines(api, "_removed_checker_probe")
