import json
import sys
import urllib.request
from datetime import date
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

BASE_DIR = Path(__file__).resolve().parent
CONFIG_FILE = BASE_DIR / "edgelab-config.json"


def read_config():
    try:
        return json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def write_config(config):
    CONFIG_FILE.write_text(json.dumps(config, indent=2), encoding="utf-8")


class AppHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/status":
            config = read_config()
            self.send_json(200, {"configured": bool(config.get("apiFootballKey"))})
            return
        if self.path == "/api/leagues" or self.path.startswith("/api/leagues?"):
            config = read_config()
            api_key = config.get("apiFootballKey")
            if not api_key:
                self.send_json(400, {"error": "API-Football key is not configured."})
                return
            try:
                request = urllib.request.Request(
                    "https://v3.football.api-sports.io/leagues",
                    headers={"x-apisports-key": api_key, "Accept": "application/json"},
                )
                with urllib.request.urlopen(request, timeout=20) as response:
                    payload = json.loads(response.read().decode("utf-8"))
                if payload.get("errors"): raise RuntimeError(str(payload["errors"]))
                self.send_json(200, {"response": payload.get("response", [])})
            except Exception as error:
                self.send_json(502, {"error": str(error)})
            return
        if self.path.startswith("/api/fixtures"):
            config = read_config()
            api_key = config.get("apiFootballKey")
            if not api_key:
                self.send_json(400, {"error": "API-Football key is not configured."})
                return
            query = parse_qs(urlparse(self.path).query)
            selected_date = query.get("date", [date.today().isoformat()])[0]
            league = query.get("league", [None])[0]
            try:
                params = [f"date={selected_date}"]
                if league: params.append(f"league={league}")
                url = "https://v3.football.api-sports.io/fixtures?" + "&".join(params)
                request = urllib.request.Request(url, headers={"x-apisports-key": api_key, "Accept": "application/json"})
                with urllib.request.urlopen(request, timeout=20) as response:
                    payload = json.loads(response.read().decode("utf-8"))
                if payload.get("errors"): raise RuntimeError(str(payload["errors"]))
                self.send_json(200, {"response": payload.get("response", [])})
            except Exception as error:
                self.send_json(502, {"error": str(error)})
            return
        if self.path.startswith("/api/analysis"):
            config = read_config()
            api_key = config.get("apiFootballKey")
            if not api_key:
                self.send_json(400, {"error": "API-Football key is not configured."})
                return
            fixture_id = parse_qs(urlparse(self.path).query).get("fixture", [None])[0]
            if not fixture_id:
                self.send_json(400, {"error": "Fixture ID is required"})
                return
            try:
                def get_payload(url):
                    request = urllib.request.Request(url, headers={"x-apisports-key": api_key, "Accept": "application/json"})
                    with urllib.request.urlopen(request, timeout=20) as response:
                        return json.loads(response.read().decode("utf-8"))

                fixture_payload = get_payload(f"https://v3.football.api-sports.io/fixtures?id={fixture_id}")
                fixture = fixture_payload.get("response", [None])[0]
                if not fixture: raise RuntimeError("Fixture was not found")
                home_id = fixture["teams"]["home"]["id"]
                away_id = fixture["teams"]["away"]["id"]
                h2h_payload = get_payload(
                    f"https://v3.football.api-sports.io/fixtures/headtohead?h2h={home_id}-{away_id}"
                )
                predictions_payload = get_payload(f"https://v3.football.api-sports.io/predictions?fixture={fixture_id}")
                home_history = []
                away_history = []
                h2h_history = h2h_payload.get("response", [])
                for supported_season in (2024, 2023, 2022):
                    home_payload = get_payload(
                        f"https://v3.football.api-sports.io/fixtures?team={home_id}&season={supported_season}"
                    )
                    away_payload = get_payload(
                        f"https://v3.football.api-sports.io/fixtures?team={away_id}&season={supported_season}"
                    )
                    home_history.extend(home_payload.get("response", []))
                    away_history.extend(away_payload.get("response", []))
                if h2h_history:
                    h2h_history = [
                        game for game in h2h_history
                        if str(game.get("league", {}).get("season")) in ("2022", "2023", "2024")
                    ]
                self.send_json(200, {
                    "fixture": fixture,
                    "h2h": {"response": h2h_history},
                    "predictions": {"response": predictions_payload.get("response", [])},
                    "homeHistory": {"response": home_history},
                    "awayHistory": {"response": away_history},
                })
            except Exception as error:
                self.send_json(502, {"error": str(error)})
            return
        super().do_GET()

    def do_POST(self):
        if self.path != "/api/config":
            self.send_json(404, {"error": "Not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            api_key = str(payload.get("apiFootballKey", "")).strip()
            if not api_key:
                self.send_json(400, {"error": "API key is required"})
                return
            config = read_config()
            config["apiFootballKey"] = api_key
            write_config(config)
            self.send_json(200, {"configured": True})
        except Exception as error:
            self.send_json(400, {"error": str(error)})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = ThreadingHTTPServer(("0.0.0.0", port), AppHandler)
    print(f"EdgeLab server running at http://0.0.0.0:{port}")
    server.serve_forever()
