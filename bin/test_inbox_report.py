#!/usr/bin/env python3
"""Run: python3 bin/test_inbox_report.py. Board files are swapped in whole, never written in place."""
import json, os, subprocess, sys, tempfile

REPORT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "inbox-report")

with tempfile.TemporaryDirectory() as d:
    path = lambda name: os.path.join(d, name)
    old = {"titles.json": json.dumps({"aaaaaaaa": ["do", "Old title " * 500]}), "BOARD.md": "old board " * 500}
    for name, text in old.items():
        with open(path(name), "w") as f:
            f.write(text)
        os.chmod(path(name), 0o600)
    with open(path("queue.md"), "w") as f:
        f.write("- [ ] bbbbbbbb | 2026-12-31 08:49 | keel | remember | do: ship it @keel\n")
    with open(path("ask"), "w") as f:                      # stands in for the model
        f.write('#!/bin/sh\necho \'{"bbbbbbbb": ["do", "Ship it"]}\'\n')
    os.chmod(path("ask"), 0o755)

    # A refresh that overlaps another holds the old files open: it must keep seeing them whole.
    held = {name: open(path(name)) for name in old}
    subprocess.run([sys.executable, REPORT, "--board"], check=True, stdout=subprocess.DEVNULL,
                   env={**os.environ, "INBOX_DIR": d, "INBOX_ASK": path("ask")})
    for name, f in held.items():
        with f:
            assert f.read() == old[name], f"{name} was written in place"

    for name in old:
        assert os.stat(path(name)).st_mode & 0o777 == 0o600, f"{name} lost its owner-only mode"
    with open(path("titles.json")) as f:
        assert set(json.load(f)) == {"aaaaaaaa", "bbbbbbbb"}
    with open(path("BOARD.md")) as f:
        assert "Ship it" in f.read()
    assert sorted(os.listdir(d)) == ["BOARD.md", "ask", "queue.md", "titles.json"], os.listdir(d)
print("ok")
