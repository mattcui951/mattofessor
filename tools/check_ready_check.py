"""After cargo build, run python tools/check_ready_check.py against the debug build only."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler

import mock_client


def check(setting, mode):
    target = Path(os.environ.get("CARGO_TARGET_DIR", mock_client.HERE.parent / "src-tauri/target"))
    app = target / "debug" / ("mattofessor.exe" if mock_client.WINDOWS else "mattofessor")
    polls = 0
    saw_session = False
    writes = []
    repeated = threading.Event()

    class Client(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            nonlocal polls, saw_session
            if self.path == "/lol-gameflow/v1/gameflow-phase":
                polls += 1
                if polls == 4:
                    repeated.set()
                data = "ReadyCheck"
            elif self.path == "/lol-gameflow/v1/session":
                saw_session = True
                data = {"gameData": {"queue": {"gameMode": mode}}}
            elif self.path == "/lol-matchmaking/v1/ready-check":
                data = {"state": "InProgress", "playerResponse": "None"}
            else:
                return self.send_error(404)
            body = json.dumps(data).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            writes.append(self.path)
            self.send_error(403)

    with tempfile.TemporaryDirectory() as tmp:
        mock_client.WORK = root = Path(tmp)
        (root / "settings.json").write_text(json.dumps({"autoAccept": setting, "checkUpdates": False}))
        with mock_client.serve(Client, 0, mock_client.ensure_cert()) as server:
            lock = root / "lockfile"
            lock.write_text(f"LeagueClient:1:{server.server_port}:mock:https")
            env = dict(os.environ, MATTOFESSOR_LOCKFILE=str(lock), MATTOFESSOR_DATA_DIR=tmp,
                       MATTOFESSOR_GAME_EXE="Mattofessor Mock Game.exe")
            with subprocess.Popen([app, "--minimized"], env=env, stderr=subprocess.DEVNULL) as proc:
                try:
                    assert repeated.wait(20), f"only {polls} phase polls"
                finally:
                    proc.terminate()
                    server.shutdown()
        print(setting, mode, polls, "polls, POSTs:", writes)
        assert saw_session, "the app never entered ReadyCheck"
        assert not writes, writes


if __name__ == "__main__":
    check("all", "CLASSIC")
    check("hextech", "KIWI")
