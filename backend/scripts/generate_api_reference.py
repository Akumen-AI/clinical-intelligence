"""
Regenerate the endpoint tables in docs/api.md from the running app's routes and RBAC_MATRIX.

    python scripts/generate_api_reference.py          # rewrite docs/api.md
    python scripts/generate_api_reference.py --check  # exit 1 if docs/api.md is out of date (CI)

The Roles column comes from the same longest-prefix rule as app.core.rbac.check_rbac. Notes
written by hand are kept; a new route gets FastAPI's summary and lands in the section of the
documented route that shares the longest path prefix with it. Routes that no longer exist
are dropped. Rows under "Other" (non-API paths) are kept as written.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
DOC = BACKEND.parent / "docs" / "api.md"
sys.path.insert(0, str(BACKEND))
os.environ.setdefault("DEV_MODE", "true")

ROW_RE = re.compile(r"^\| (\w+) \| (`.+?`) \| ([^|]+) \| (.*) \|$")
OTHER = "Other"


def _parse(doc: str):
    """The current tables: {(method, path): (section, roles, notes)}, sections in order."""
    rows, order, section = {}, [], None
    body = doc.split("## Endpoints", 1)[1]
    for line in body.splitlines():
        if line.startswith("### "):
            section = line[4:].strip()
            if section not in order:
                order.append(section)
            continue
        m = ROW_RE.match(line)
        if m and section:
            cell = m.group(2)
            # A single `path` is a route; anything else (e.g. "`/ui`, `/ui/*`") is kept as written.
            path = cell[1:-1] if cell.count("`") == 2 else cell
            rows[(m.group(1), path)] = (section, m.group(3).strip(), m.group(4).strip())
    return rows, order


def _uses_rbac(route) -> bool:
    from app.core.rbac import check_rbac

    def walk(dependant):
        return any(d.call is check_rbac or walk(d) for d in dependant.dependencies)
    return walk(route.dependant)


def _roles(path: str, method: str) -> str:
    """check_rbac's rule, applied to a path template."""
    from app.core.rbac import RBAC_MATRIX
    concrete = re.sub(r"\{[^}]+\}", "x", path)
    best, allowed = "", set()
    for prefix, config in RBAC_MATRIX.items():
        pattern = "^" + re.sub(r"\{[^}]+\}", "[^/]+", prefix)
        if re.match(pattern, concrete) and len(prefix) > len(best):
            best = prefix
            allowed = config.get(method, set()) if isinstance(config, dict) else config
    return ", ".join(sorted(getattr(r, "value", str(r)).lower() for r in allowed)) or "nobody (no RBAC mapping)"


def _section_for(path: str, rows) -> str:
    def shared(a: str, b: str) -> int:
        n = 0
        for x, y in zip(a.split("/"), b.split("/")):
            if x != y:
                break
            n += 1
        return n
    best = max(((shared(path, p), sec) for (_, p), (sec, _, _) in rows.items() if sec != OTHER), default=(0, OTHER))
    return best[1] if best[0] > 3 else OTHER  # more than "/api/v1" in common


def _api_routes(app):
    """Every API route, including those of included routers (newer FastAPI nests them)."""
    from fastapi.routing import APIRoute
    for route in app.routes:
        if isinstance(route, APIRoute):
            yield route
        elif hasattr(route, "effective_route_contexts"):
            yield from route.effective_route_contexts()


def build(doc: str) -> str:
    from app.main import app

    rows, order = _parse(doc)
    out: dict[str, list[tuple[str, str, str, str]]] = {s: [] for s in order}
    routes = [r for r in _api_routes(app) if r.path.startswith("/api/")]
    served = {(m, r.path) for r in routes for m in r.methods}
    for route in routes:
        for method in sorted(route.methods - {"HEAD", "OPTIONS"}):
            if route.path.endswith("/") and (method, route.path.rstrip("/")) in served:
                continue  # a trailing-slash alias of the same method
            key = (method, route.path)
            if key in rows:
                section, roles, notes = rows[key]
            else:
                section, roles = _section_for(route.path, rows), "public"
                notes = route.summary or " ".join(w.capitalize() for w in route.name.split("_"))
            if _uses_rbac(route):
                roles = _roles(route.path, method)
            out.setdefault(section, []).append((method, route.path, roles, notes))
    for (method, path), (section, roles, notes) in rows.items():
        if section == OTHER and not path.startswith("/api/"):
            out[OTHER].append((method, path, roles, notes))

    head = doc.split("## Endpoints", 1)[0]
    parts = [head + "## Endpoints\n"]
    for section, items in out.items():
        if not items:
            continue
        if section != OTHER:
            items = sorted(set(items), key=lambda r: (r[1], r[0]))
        parts.append(f"\n### {section}\n\n| Method | Path | Roles | Notes |\n|---|---|---|---|\n")
        parts.extend(f"| {m} | {p if p.startswith('`') else f'`{p}`'} | {r} | {n} |\n" for m, p, r, n in items)
    return "".join(parts)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--check", action="store_true", help="fail if docs/api.md is out of date")
    args = parser.parse_args()
    current = DOC.read_text(encoding="utf-8")
    fresh = build(current)
    if args.check:
        if fresh != current:
            print("docs/api.md is out of date: run python scripts/generate_api_reference.py", file=sys.stderr)
            return 1
        print("docs/api.md is up to date")
        return 0
    DOC.write_text(fresh, encoding="utf-8")
    print("docs/api.md updated")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
