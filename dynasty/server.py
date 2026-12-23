import json
import os
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

HOST = "0.0.0.0"
PORT = int(os.environ.get("PORT", "8000"))
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

ROOM_TTL = 60 * 30        # sala expira sem atividade
PLAYER_TTL = 120          # jogador considerado offline após N segundos sem update (tolerancia para aba minimizada/oscilacao)
STREAM_INTERVAL = 0.25    # intervalo de push SSE

rooms = {}
lock = threading.Lock()


def now():
    return time.time()


def new_room_code():
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(5))


def get_room(code):
    room = rooms.get(code)
    if not room:
        return None
    if now() - room["lastActive"] > ROOM_TTL:
        rooms.pop(code, None)
        return None
    return room


def room_snapshot(room):
    t = now()
    players = []
    stale = []
    for pid, p in room["players"].items():
        if t - p["lastSeen"] > PLAYER_TTL:
            stale.append(pid)
            continue
        players.append({
            "id": pid,
            "name": p.get("name", "Jogador"),
            "color": p.get("color", "#4aa3ff"),
            "x": p.get("x", 0.0),
            "y": p.get("y", 0.0),
            "z": p.get("z", 0.0),
            "yaw": p.get("yaw", 0.0),
        })
    for pid in stale:
        room["players"].pop(pid, None)
        room["tokens"].pop(pid, None)
    room["lastActive"] = t
    return {"ok": True, "room": room["code"], "seed": room["seed"], "players": players, "ts": t}


def read_json(handler):
    length = int(handler.headers.get("Content-Length", "0") or "0")
    raw = handler.rfile.read(length) if length > 0 else b"{}"
    try:
        return json.loads(raw.decode("utf-8"))
    except Exception:
        return {}


def send_cors(handler):
    # CORS aberto para permitir cliente hospedado em outro domínio (multiplayer online).
    handler.send_header("Access-Control-Allow-Origin", "*")
    handler.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    handler.send_header("Access-Control-Allow-Headers", "Content-Type")
    handler.send_header("Access-Control-Max-Age", "86400")


def send_json(handler, status, payload):
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(data)))
    handler.send_header("Cache-Control", "no-store")
    send_cors(handler)
    handler.end_headers()
    handler.wfile.write(data)


def safe_path(url_path):
    path = urlparse(url_path).path
    if path == "/":
        path = "/index.html"
    path = os.path.normpath(path).lstrip("\\/")
    full = os.path.join(BASE_DIR, path)
    full = os.path.normpath(full)
    if not full.startswith(os.path.normpath(BASE_DIR)):
        return None
    return full


MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ico": "image/x-icon",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
}


class Handler(BaseHTTPRequestHandler):
    server_version = "DynastyOnline/1.0"

    def log_message(self, fmt, *args):
        # log simples
        try:
            print("%s - %s" % (self.address_string(), fmt % args))
        except Exception:
            pass

    def _serve_static(self):
        full = safe_path(self.path)
        if not full or not os.path.isfile(full):
            send_json(self, 404, {"ok": False, "error": "Not found"})
            return
        ext = os.path.splitext(full)[1].lower()
        ctype = MIME.get(ext, "application/octet-stream")
        try:
            with open(full, "rb") as f:
                data = f.read()
        except Exception:
            send_json(self, 404, {"ok": False, "error": "Not found"})
            return
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        send_cors(handler=self)
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        # Preflight CORS para navegador (necessário para multiplayer online cross-origin)
        self.send_response(204)
        self.send_header("Content-Length", "0")
        send_cors(self)
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/room/state":
            qs = parse_qs(parsed.query)
            mode = str((qs.get("mode") or [""])[0]).lower()
            accept = (self.headers.get("Accept") or "").lower()
            # Polling JSON fallback (mais compativel com proxies/hospedagens que quebram SSE)
            if mode == "poll" or ("text/event-stream" not in accept and mode != "stream"):
                self._handle_state_poll(parsed)
                return
            self._handle_stream(parsed)
            return
        if parsed.path.startswith("/api/"):
            send_json(self, 404, {"ok": False, "error": "Not found"})
            return
        self._serve_static()

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/room/create":
            self._create_room()
        elif parsed.path == "/api/room/join":
            self._join_room()
        elif parsed.path == "/api/room/update":
            self._update_room()
        elif parsed.path == "/api/room/leave":
            self._leave_room()
        else:
            send_json(self, 404, {"ok": False, "error": "Not found"})

    def _create_room(self):
        body = read_json(self)
        name = str(body.get("name", "Viajante"))[:24].strip() or "Viajante"
        color = str(body.get("color", "#4aa3ff"))[:16]
        seed = str(body.get("seed", "dynasty-001"))[:64].strip() or "dynasty-001"
        with lock:
            code = new_room_code()
            while code in rooms:
                code = new_room_code()
            player_id = secrets.token_hex(6)
            token = secrets.token_hex(16)
            room = {
                "code": code,
                "seed": seed,
                "createdAt": now(),
                "lastActive": now(),
                "players": {},
                "tokens": {},
            }
            room["players"][player_id] = {
                "name": name, "color": color, "x": 0.0, "y": 0.0, "z": 0.0, "yaw": 0.0, "lastSeen": now()
            }
            room["tokens"][player_id] = token
            rooms[code] = room
        send_json(self, 200, {"ok": True, "room": code, "playerId": player_id, "token": token, "seed": seed})

    def _join_room(self):
        body = read_json(self)
        code = str(body.get("room", "")).upper().strip()
        name = str(body.get("name", "Viajante"))[:24].strip() or "Viajante"
        color = str(body.get("color", "#4aa3ff"))[:16]
        with lock:
            room = get_room(code)
            if not room:
                send_json(self, 404, {"ok": False, "error": "Sala não encontrada"})
                return
            player_id = secrets.token_hex(6)
            token = secrets.token_hex(16)
            room["players"][player_id] = {
                "name": name, "color": color, "x": 0.0, "y": 0.0, "z": 0.0, "yaw": 0.0, "lastSeen": now()
            }
            room["tokens"][player_id] = token
            room["lastActive"] = now()
            seed = room["seed"]
        send_json(self, 200, {"ok": True, "room": code, "playerId": player_id, "token": token, "seed": seed})

    def _update_room(self):
        body = read_json(self)
        code = str(body.get("room", "")).upper().strip()
        token = str(body.get("token", ""))
        with lock:
            room = get_room(code)
            if not room:
                send_json(self, 404, {"ok": False, "error": "Sala não encontrada"})
                return
            pid = None
            for k, v in room["tokens"].items():
                if v == token:
                    pid = k
                    break
            if not pid or pid not in room["players"]:
                send_json(self, 403, {"ok": False, "error": "Token inválido"})
                return
            p = room["players"][pid]
            for field in ("x", "y", "z", "yaw"):
                if field in body:
                    try:
                        p[field] = float(body[field])
                    except Exception:
                        pass
            if "name" in body:
                p["name"] = str(body.get("name", p["name"]))[:24].strip() or p["name"]
            if "color" in body:
                p["color"] = str(body.get("color", p["color"]))[:16]
            p["lastSeen"] = now()
            room["lastActive"] = now()
        send_json(self, 200, {"ok": True})

    def _leave_room(self):
        body = read_json(self)
        code = str(body.get("room", "")).upper().strip()
        token = str(body.get("token", ""))
        with lock:
            room = get_room(code)
            if room:
                pid = None
                for k, v in list(room["tokens"].items()):
                    if v == token:
                        pid = k
                        break
                if pid:
                    room["players"].pop(pid, None)
                    room["tokens"].pop(pid, None)
                    room["lastActive"] = now()
        send_json(self, 200, {"ok": True})

    def _room_auth(self, parsed):
        qs = parse_qs(parsed.query)
        code = str((qs.get("room") or [""])[0]).upper().strip()
        token = str((qs.get("token") or [""])[0])
        room = get_room(code)
        if not room:
            return code, token, None, None, (404, {"ok": False, "error": "Sala não encontrada"})
        pid = None
        for k, v in room["tokens"].items():
            if v == token:
                pid = k
                break
        if not pid:
            return code, token, room, None, (403, {"ok": False, "error": "Token inválido"})
        return code, token, room, pid, None

    def _handle_state_poll(self, parsed):
        with lock:
            code, token, room, pid, err = self._room_auth(parsed)
            if err:
                status, payload = err
                send_json(self, status, payload)
                return
            p = room["players"].get(pid)
            if p:
                p["lastSeen"] = now()
                room["lastActive"] = now()
            payload = room_snapshot(room)
        send_json(self, 200, payload)

    def _handle_stream(self, parsed):
        with lock:
            code, token, room, pid, err = self._room_auth(parsed)
            if err:
                status, payload = err
                send_json(self, status, payload)
                return

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        send_cors(self)
        self.end_headers()

        try:
            # primeiro snapshot imediato
            last_ping = 0.0
            while True:
                with lock:
                    room = get_room(code)
                    if not room:
                        payload = {"ok": False, "error": "Sala encerrada", "players": []}
                    else:
                        # mantém o jogador vivo enquanto a conexão SSE estiver ativa
                        p = room["players"].get(pid)
                        if p:
                            p["lastSeen"] = now()
                            room["lastActive"] = now()
                        payload = room_snapshot(room)
                data = json.dumps(payload, ensure_ascii=False)
                msg = f"data: {data}\n\n".encode("utf-8")
                self.wfile.write(msg)
                # heartbeat explícito para proxies
                t = now()
                if t - last_ping > 10:
                    self.wfile.write(b": ping\n\n")
                    last_ping = t
                self.wfile.flush()
                time.sleep(STREAM_INTERVAL)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError):
            return
        except Exception:
            return


def main():
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Dynasty multiplayer server rodando em http://0.0.0.0:{PORT}")
    print(f"Servindo pasta: {BASE_DIR}")
    print("Para multiplayer online: hospede este servidor em uma URL pública (VPS/cloud) e use essa URL no jogo.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()


