"""Replays a real past game as if it were happening now, for testing Mattofessor end to end.

* A League client stand-in: an HTTPS server with its own lockfile. It answers the game flow
  (Lobby -> ChampSelect -> InProgress -> EndOfGame), champ select and game session with the
  real players of a past game, and forwards every other request to the real, running League
  client. So all player lookups (ranks, histories, mastery) are real.
* A Live Client Data API on https://127.0.0.1:2999 with those players, their spells and items,
  and a game clock (a 10 s loading screen first).
* A stand-in game window, "Mattofessor Mock Game(.exe)" (a copy of ffplay, borderless). It is not
  named like League's game, so other League tools on this computer ignore it.

Run the app against it with tools/dev-mock.cmd on Windows or tools/dev-mock.sh on macOS (they set
MATTOFESSOR_LOCKFILE and MATTOFESSOR_GAME_EXE). Needs the real League client running and signed in,
ffplay (FFmpeg) on PATH or in MATTOFESSOR_FFPLAY, and openssl (Git for Windows has one; macOS has
its own).

    py -I tools/mock_client.py [--game <gameId>] [--champ-select 30] [--length 900]
    python3 -I tools/mock_client.py ...   (macOS)
"""

import argparse
import base64
import json
import os
import secrets
import shutil
import ssl
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORK = HERE / ".mock"
WINDOWS = sys.platform == "win32"
OPENSSL = Path(os.environ.get("OPENSSL") or (r"C:\Program Files\Git\usr\bin\openssl.exe" if WINDOWS else shutil.which("openssl") or "openssl"))


def real_lockfile() -> Path:
    """The running League client's lockfile: MATTOFESSOR_REAL_LOCKFILE, or next to the client's exe."""
    if os.environ.get("MATTOFESSOR_REAL_LOCKFILE"):
        return Path(os.environ["MATTOFESSOR_REAL_LOCKFILE"])
    if WINDOWS:
        out = subprocess.run(
            ["powershell", "-NoProfile", "-Command", "(Get-Process LeagueClientUx -ErrorAction SilentlyContinue | Select-Object -First 1).Path"],
            capture_output=True,
            text=True,
        ).stdout.strip()
    else:
        # macOS: the client sits inside League's app bundle, its lockfile a few folders up.
        ps = subprocess.run(["ps", "-axo", "comm"], capture_output=True, text=True).stdout.splitlines()
        out = next((p.strip() for p in ps if p.strip().endswith("/LeagueClientUx")), "")
    if not out:
        sys.exit("Start the League client first (or set MATTOFESSOR_REAL_LOCKFILE).")
    for folder in Path(out).parents:
        if (folder / "lockfile").exists():
            return folder / "lockfile"
    sys.exit(f"No lockfile above {out} (set MATTOFESSOR_REAL_LOCKFILE).")


def ffplay() -> Path:
    """ffplay for the stand-in game window: MATTOFESSOR_FFPLAY, or on PATH."""
    found = os.environ.get("MATTOFESSOR_FFPLAY") or shutil.which("ffplay")
    if not found:
        sys.exit("ffplay is needed for the stand-in game window: put it on PATH or set MATTOFESSOR_FFPLAY.")
    return Path(found)
GAME_EXE = "Mattofessor Mock Game" + (".exe" if WINDOWS else "")

# The game's text key for a champion's name is "game_character_displayname_<key>" except for
# these, written as the real game reported them (Seraphine: a ranked game on 2026-11-11).
RAW_CHAMPION_NAMES = {147: "Character_Seraphine_Name"}
SUPPORT_ITEMS = {3865, 3866, 3867, 3869, 3870, 3871, 3876, 3877}
INSECURE = ssl._create_unverified_context()


class Real:
    """The real League client."""

    def __init__(self):
        parts = real_lockfile().read_text().split(":")
        self.base = f"https://127.0.0.1:{parts[2]}"
        self.auth = "Basic " + base64.b64encode(f"riot:{parts[3]}".encode()).decode()

    def request(self, method, path, body=None):
        req = urllib.request.Request(self.base + path, data=body, method=method, headers={"Authorization": self.auth, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, context=INSECURE, timeout=30) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def get(self, path):
        status, body = self.request("GET", path)
        if status != 200:
            raise RuntimeError(f"{path}: {status} {body[:200]!r}")
        return json.loads(body)


class NoClient:
    """--no-client: no real client behind the mock; whatever would be forwarded is not found."""

    def request(self, method, path, body=None):
        return 404, b"{}"

    def get(self, path):
        raise RuntimeError(f"{path}: no client")


def ddragon():
    def get(url):
        with urllib.request.urlopen(url, timeout=20) as r:
            return json.loads(r.read())

    v = get("https://ddragon.leagueoflegends.com/api/versions.json")[0]
    champs = get(f"https://ddragon.leagueoflegends.com/cdn/{v}/data/en_US/champion.json")["data"]
    spells = get(f"https://ddragon.leagueoflegends.com/cdn/{v}/data/en_US/summoner.json")["data"]
    return {int(c["key"]): c["id"] for c in champs.values()}, {int(s["key"]): s["id"] for s in spells.values()}


def position(p):
    s, tl = p["stats"], p.get("timeline", {})
    if 11 in (p["spell1Id"], p["spell2Id"]):
        return "JUNGLE"
    if any(s.get(f"item{i}") in SUPPORT_ITEMS for i in range(7)) or tl.get("role") in ("SUPPORT", "DUO_SUPPORT"):
        return "UTILITY"
    return {"TOP": "TOP", "MIDDLE": "MIDDLE", "BOTTOM": "BOTTOM"}.get(tl.get("lane"), "")


class Script:
    def __init__(self, game, me, champ_select, length, champ_keys, spell_keys):
        self.level_every = 90
        self.deaths = False
        self.summoner_down = 0.0
        self.history_lag = 0.0
        # Seconds of ready check after the lobby (--ready-check), and when the app accepted it.
        self.ready_check = 0.0
        self.accepted_at = None
        # --tft: a Teamfight Tactics game (ranked queue 1100, map 22): no champ select, no ready
        # check, no Live Client API, and the client's session lists no players.
        self.tft = False
        self.game_id = game["gameId"]
        self.start = time.time()
        self.cs = champ_select
        self.length = length
        self.champ_keys, self.spell_keys = champ_keys, spell_keys
        ids = {i["participantId"]: i["player"] for i in game["participantIdentities"]}
        self.players = []
        for p in game["participants"]:
            pl = ids[p["participantId"]]
            self.players.append(
                {
                    "puuid": pl["puuid"],
                    "name": pl["gameName"],
                    "tag": pl["tagLine"],
                    "champ": p["championId"],
                    "team": p["teamId"],
                    "spells": [p["spell1Id"], p["spell2Id"]],
                    "items": [p["stats"].get(f"item{i}", 0) for i in range(7)],
                    "position": position(p),
                }
            )
        if not any(p["puuid"] == me for p in self.players):
            me = self.players[0]["puuid"]
        self.me = me
        self.my_team = next(p["team"] for p in self.players if p["puuid"] == me)
        self.queue = {"id": game["queueId"], "gameMode": game["gameMode"], "mapId": game["mapId"]}

    def t(self):
        return time.time() - self.start

    def lobby(self):
        """Seconds from the start to champ select: the lobby, then the ready check."""
        return 4 + (4 if self.tft else self.ready_check)

    def phase(self):
        t = self.t()
        if t < 4:
            return "Lobby"
        if self.tft and t < self.lobby():
            return "Matchmaking"
        if t < self.lobby():
            return "ReadyCheck"
        if t < self.lobby() + self.cs:
            return "ChampSelect"
        if t < self.lobby() + self.cs + self.length:
            return "InProgress"
        if t < self.lobby() + self.cs + self.length + 10:
            return "EndOfGame"
        return "None"

    def ended(self):
        """Seconds since the game ended (negative before)."""
        return self.t() - self.lobby() - self.cs - self.length

    def history_reply(self, path, real_reply):
        """With --history-lag: the client's match history right after a game. The list answers 500
        for the first part of the lag, then leaves the game out until the lag is over; the full
        game is readable from half the lag. Before the game ends it is never there."""
        if self.history_lag <= 0:
            return None
        e = self.ended()
        if path.startswith(f"/lol-match-history/v1/games/{self.game_id}"):
            return (404, {"message": "game not found"}) if e < self.history_lag / 2 else None
        if not path.startswith(f"/lol-match-history/v1/products/lol/{self.me}/matches"):
            return None
        if 0 <= e < self.history_lag / 4:
            return (500, {"message": "Error getting match list for summoner, begin 0, end: 40"})
        if e < self.history_lag:
            status, body = real_reply()
            if status != 200:
                return (status, json.loads(body or b"{}"))
            data = json.loads(body)
            games = data.get("games", {})
            games["games"] = [g for g in games.get("games", []) if g.get("gameId") != self.game_id]
            return (200, data)
        return None

    def in_game_time(self):
        """Seconds since the game process started (loading screen included)."""
        return self.t() - self.lobby() - self.cs

    def champ_select(self):
        t = self.t() - self.lobby()
        mine = [p for p in self.players if p["team"] == self.my_team]
        theirs = [p for p in self.players if p["team"] != self.my_team]
        my_team = []
        for i, p in enumerate(mine):
            locked = t > 6 + i * 2
            my_team.append(
                {
                    "cellId": i,
                    "puuid": p["puuid"],
                    "gameName": p["name"],
                    "tagLine": p["tag"],
                    "championId": p["champ"] if locked else 0,
                    "championPickIntent": p["champ"] if t > 3 else 0,
                    "assignedPosition": p["position"].lower(),
                    "team": 1,
                    "spell1Id": p["spells"][0],
                    "spell2Id": p["spells"][1],
                }
            )
        their_team = [
            {"cellId": 5 + i, "puuid": "", "championId": p["champ"] if t > 8 + i * 2 else 0, "team": 2} for i, p in enumerate(theirs)
        ]
        local = next(i for i, p in enumerate(mine) if p["puuid"] == self.me)
        return {
            "localPlayerCellId": local,
            "myTeam": my_team,
            "theirTeam": their_team,
            "timer": {"phase": "FINALIZATION" if t > self.cs - 8 else "BAN_PICK"},
        }

    def session(self):
        def entry(p):
            # No Riot IDs here: the real client's game session has only an empty summonerName.
            return {"puuid": p["puuid"], "championId": p["champ"], "selectedPosition": p["position"], "summonerName": ""}

        if self.tft:
            return {
                "phase": self.phase(),
                "map": {"id": 22},
                "gameData": {"gameId": self.game_id, "queue": self.queue, "teamOne": [], "teamTwo": [], "playerChampionSelections": []},
            }
        return {
            "phase": self.phase(),
            "map": {"id": self.queue["mapId"]},
            "gameData": {
                "gameId": self.game_id,
                "queue": self.queue,
                "teamOne": [entry(p) for p in self.players if p["team"] == 100],
                "teamTwo": [entry(p) for p in self.players if p["team"] == 200],
                "playerChampionSelections": [
                    {"puuid": p["puuid"], "championId": p["champ"], "spell1Id": p["spells"][0], "spell2Id": p["spells"][1]} for p in self.players
                ],
            },
        }

    def all_game_data(self):
        gt = self.in_game_time() - 10
        if gt < 0:
            return None
        me = next(p for p in self.players if p["puuid"] == self.me)

        def player(p):
            return {
                "riotId": f"{p['name']}#{p['tag']}",
                "rawChampionName": RAW_CHAMPION_NAMES.get(p["champ"]) or f"game_character_displayname_{self.champ_keys.get(p['champ'], 'Unknown')}",
                "team": "ORDER" if p["team"] == 100 else "CHAOS",
                "level": min(18, 1 + int(gt // self.level_every)),
                # With --deaths, you are dead for 15 s of every minute (to test augment picks).
                "isDead": self.deaths and p["puuid"] == self.me and gt % 60 < 15,
                "respawnTimer": 0.0,
                "summonerSpells": {
                    k: {"rawDisplayName": f"GeneratedTip_SummonerSpell_{self.spell_keys.get(s, 'SummonerFlash')}_DisplayName"}
                    for k, s in zip(("summonerSpellOne", "summonerSpellTwo"), p["spells"])
                },
                "items": [{"itemID": i} for i in p["items"] if i],
            }

        return {
            "activePlayer": {"riotId": f"{me['name']}#{me['tag']}"},
            "allPlayers": [player(p) for p in self.players],
            "gameData": {"gameTime": gt, "gameMode": self.queue["gameMode"]},
        }


def client_handler(real, script, password):
    expected = "Basic " + base64.b64encode(f"riot:{password}".encode()).decode()

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def reply(self, code, obj=None, raw=None):
            body = raw if raw is not None else json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def handle_any(self, method):
            if self.headers.get("Authorization") != expected:
                return self.reply(401, {"message": "bad auth"})
            path = self.path
            phase = script.phase()
            if path == "/lol-summoner/v1/current-summoner" and script.t() < script.summoner_down:
                # A client still starting up: up, but not answering who is signed in yet.
                return self.reply(503, {"message": "summoner not ready"})
            if path == "/lol-gameflow/v1/gameflow-phase":
                return self.reply(200, phase)
            if path == "/lol-gameflow/v1/session":
                return self.reply(200, script.session()) if phase in ("Matchmaking", "ReadyCheck", "ChampSelect", "InProgress", "EndOfGame") else self.reply(404, {"message": "No gameflow session exists."})
            if path == "/lol-matchmaking/v1/ready-check":
                if phase != "ReadyCheck":
                    return self.reply(404, {"message": "Not in a ready check"})
                answer = "Accepted" if script.accepted_at is not None else "None"
                return self.reply(200, {"state": "InProgress", "playerResponse": answer, "timer": script.t() - 4})
            if path == "/lol-matchmaking/v1/ready-check/accept" and method == "POST":
                # Never reaches the real client (it has no ready check to accept).
                self.rfile.read(int(self.headers.get("Content-Length") or 0))
                if phase != "ReadyCheck":
                    return self.reply(404, {"message": "Not in a ready check"})
                if script.accepted_at is None:
                    script.accepted_at = script.t()
                    print(f"{script.t():6.1f}s ready check accepted ({script.accepted_at - 4:.1f} s after it opened)", flush=True)
                return self.reply(204, raw=b"")
            if path == "/lol-champ-select/v1/session":
                return self.reply(200, script.champ_select()) if phase == "ChampSelect" else self.reply(404, {"message": "No active delegate"})
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length) if length else None
            if method != "GET" and path.startswith(("/lol-perks/", "/lol-item-sets/")):
                # Never change the real account's rune pages or item sets: record the write.
                with open(WORK / "writes.log", "a", encoding="utf-8") as f:
                    f.write(json.dumps({"method": method, "path": path, "body": json.loads(body) if body else None}) + "\n")
                return self.reply(200, {})
            if method == "GET":
                lagged = script.history_reply(path, lambda: real.request(method, path, body))
                if lagged:
                    return self.reply(lagged[0], lagged[1])
            status, data = real.request(method, path, body)
            self.reply(status, raw=data)

        def do_GET(self):
            self.handle_any("GET")

        def do_POST(self):
            self.handle_any("POST")

        def do_PUT(self):
            self.handle_any("PUT")

        def do_DELETE(self):
            self.handle_any("DELETE")

        def do_PATCH(self):
            self.handle_any("PATCH")

    return H


def live_handler(script):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            data = script.all_game_data() if script.phase() == "InProgress" and not script.tft else None
            if self.path.startswith("/liveclientdata/allgamedata") and data:
                body = json.dumps(data).encode()
                self.send_response(200)
            else:
                body = b'{"errorCode":"RPC_ERROR","httpStatus":404}'
                self.send_response(404)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    return H


def ensure_cert():
    cert, key = WORK / "mock.crt", WORK / "mock.key"
    if not cert.exists():
        subprocess.run(
            [str(OPENSSL), "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-subj", "/CN=127.0.0.1", "-keyout", str(key), "-out", str(cert)],
            check=True,
            capture_output=True,
        )
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(cert, key)
    return ctx


class Server(ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        pass  # the app dropping a connection (restart) is not an error here


def serve(handler, port, ctx):
    httpd = Server(("127.0.0.1", port), handler)
    httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--game", type=int, help="game id to replay (default: your latest 5v5 Summoner's Rift game, else your latest game)")
    ap.add_argument("--champ-select", type=float, default=30)
    ap.add_argument("--length", type=float, default=900, help="seconds in game")
    ap.add_argument("--level-every", type=float, default=90, help="seconds per level")
    ap.add_argument("--deaths", action="store_true", help="you die for 15 s of every game minute")
    ap.add_argument("--at", default="0,0", help="where the stand-in game window opens with --screen (x,y; e.g. 3440,0 for a second monitor)")
    ap.add_argument("--screen", help="an image the stand-in game window shows at its own size from the top-left corner (e.g. a frame with augment cards), instead of a test pattern")
    ap.add_argument("--summoner-down", type=float, default=0, help="seconds the signed-in account is not answered yet (a client still starting)")
    ap.add_argument("--ready-check", type=float, default=0, help="seconds of ready check between the lobby and champ select (the app's auto-accept answers it)")
    ap.add_argument("--history-lag", type=float, default=0, help="seconds after the game before your match history lists it, like the real client (500 errors for the first quarter, the full game readable from half way)")
    ap.add_argument("--no-client", action="store_true", help="with --tft: no real League client needed (a stand-in account and game; every request it would forward answers 404), to test the TFT flow on a PC without League running")
    ap.add_argument("--tft", action="store_true", help="act as a Teamfight Tactics game (queue 1100, map 22): Lobby, Matchmaking, InProgress, EndOfGame; no champ select and no Live Client API (the app must not scout)")
    args = ap.parse_args()

    WORK.mkdir(exist_ok=True)
    if args.no_client and not args.tft:
        sys.exit("--no-client works with --tft only")
    real = NoClient() if args.no_client else Real()
    me = "00000000-0000-0000-0000-000000000001" if args.no_client else real.get("/lol-summoner/v1/current-summoner")["puuid"]
    game_id = args.game
    if args.no_client:
        game_id = 1
        game = {
            "gameId": 1,
            "queueId": 1100,
            "gameMode": "TFT",
            "mapId": 22,
            "participantIdentities": [{"participantId": 1, "player": {"puuid": me, "gameName": "Mock", "tagLine": "TFT"}}],
            "participants": [{"participantId": 1, "teamId": 100, "championId": 0, "spell1Id": 0, "spell2Id": 0, "stats": {}}],
        }
    elif not game_id:
        hist = real.get(f"/lol-match-history/v1/products/lol/{me}/matches?begIndex=0&endIndex=39")["games"]["games"]
        rift = [g for g in hist if g["mapId"] == 11 and g["gameMode"] == "CLASSIC"]
        if not rift and not hist:
            sys.exit("no recent games on this account: pass --game <gameId>")
        game_id = (rift or hist)[0]["gameId"]
    if not args.no_client:
        game = real.get(f"/lol-match-history/v1/games/{game_id}")
    champ_keys, spell_keys = ({}, {}) if args.no_client else ddragon()
    script = Script(game, me, 0 if args.tft else args.champ_select, args.length, champ_keys, spell_keys)
    if args.tft:
        script.tft = True
        script.queue = {"id": 1100, "gameMode": "TFT", "mapId": 22}
    script.level_every = args.level_every
    script.deaths = args.deaths
    script.summoner_down = args.summoner_down
    script.history_lag = args.history_lag
    script.ready_check = args.ready_check

    ctx = ensure_cert()
    password = secrets.token_urlsafe(16)
    client = serve(client_handler(real, script, password), 0, ctx)
    port = client.server_address[1]
    lockfile = WORK / "lockfile"
    lockfile.write_text(f"LeagueClient:{__import__('os').getpid()}:{port}:{password}:https")
    serve(live_handler(script), 2999, ctx)
    print(f"mock client on port {port}, lockfile {lockfile}", flush=True)
    print(f"replaying game {game_id} ({script.queue['gameMode']}, queue {script.queue['id']}), {len(script.players)} players", flush=True)

    exe = WORK / GAME_EXE
    shutil.copy(ffplay(), exe)
    game_proc = None
    last = None
    try:
        # The client stays up after the game for as long as its match history lags.
        while script.phase() != "None" or script.t() < 5 or script.ended() < script.history_lag + 5:
            ph = script.phase()
            if ph != last:
                print(f"{script.t():6.1f}s phase {ph}", flush=True)
                last = ph
            if ph == "InProgress" and game_proc is None:
                if args.screen:
                    x, y = args.at.split(",")
                    source, place = ["-loop", "1", "-i", args.screen], ["-left", x.strip(), "-top", y.strip()]
                else:
                    source, place = ["-f", "lavfi", "-i", "testsrc2=size=1600x900:rate=30"], ["-left", "60", "-top", "60"]
                game_proc = subprocess.Popen(
                    [str(exe), "-hide_banner", "-loglevel", "error", *source, "-noborder", *place, "-window_title", "Mock League game"],
                    creationflags=0x08000000 if WINDOWS else 0,
                )
            if ph != "InProgress" and game_proc is not None:
                game_proc.terminate()
                game_proc = None
            time.sleep(0.5)
    finally:
        if game_proc is not None:
            game_proc.terminate()
    print("done", flush=True)


if __name__ == "__main__":
    sys.exit(main())
