"""Read-only local quote bridge for a logged-in FBS MetaTrader 5 terminal.

Install with `python -m pip install -r requirements-fbs.txt`, then run with
`npm run mt5:bridge`. The terminal session supplies authentication; this
bridge never reads account credentials or submits trading orders.
"""

from __future__ import annotations

import json
import math
import os
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

try:
    import MetaTrader5 as mt5
except ImportError as exc:
    raise SystemExit(
        "MetaTrader5 is not installed. Run: "
        "python -m pip install -r requirements-fbs.txt"
    ) from exc


HOST = "127.0.0.1"
PORT = int(os.environ.get("FBS_MT5_BRIDGE_PORT", "8765"))
DEFAULT_TERMINAL = Path(r"C:\Program Files\FBS MetaTrader 5\terminal64.exe")
ALLOWED_ORIGINS = {
    "http://localhost:8080",
    "http://127.0.0.1:8080",
    "http://localhost:8081",
    "http://127.0.0.1:8081",
}
SYMBOL_IDS = (
    "EURUSD", "GBPUSD", "USDJPY", "USDCHF", "AUDUSD", "USDCAD", "NZDUSD",
    "EURGBP", "EURJPY", "GBPJPY", "XAUUSD", "XAGUSD", "USOIL", "US30",
    "US500", "NAS100", "GER40", "BTCUSD", "ETHUSD",
)
MT5_LOCK = threading.Lock()


def json_bytes(value: object) -> bytes:
    return json.dumps(value, separators=(",", ":"), allow_nan=False).encode("utf-8")


def normalize_symbol(value: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", value.upper())


def find_terminal_symbol(requested: str, names: list[str]) -> str | None:
    normalized = normalize_symbol(requested)
    matches = [
        name for name in names
        if normalize_symbol(name) == normalized
        or normalize_symbol(name).startswith(normalized)
    ]
    if not matches:
        return None
    return min(
        matches,
        key=lambda name: (
            normalize_symbol(name) != normalized,
            len(normalize_symbol(name)),
            name,
        ),
    )


def connect_terminal() -> str | None:
    terminal = mt5.terminal_info()
    terminal_path = Path(os.environ.get("FBS_MT5_PATH", str(DEFAULT_TERMINAL)))
    if terminal is None:
        if not terminal_path.is_file():
            return (
                f"FBS MT5 terminal not found at {terminal_path}. "
                "Set FBS_MT5_PATH to its terminal64.exe location."
            )
        if not mt5.initialize(path=str(terminal_path), timeout=10_000):
            return f"Cannot initialize FBS MT5: {mt5.last_error()}"
        terminal = mt5.terminal_info()

    if terminal is None:
        return f"FBS MT5 terminal details unavailable: {mt5.last_error()}"
    reported_path = getattr(terminal, "path", None)
    if reported_path and Path(reported_path).resolve() != terminal_path.parent.resolve():
        return (
            "The connected MetaTrader 5 terminal is not the configured FBS terminal. "
            "Set FBS_MT5_PATH to the FBS terminal64.exe location."
        )
    if not getattr(terminal, "connected", False):
        return "FBS MT5 is not connected to its broker server."
    return None


class BridgeHandler(BaseHTTPRequestHandler):
    server_version = "FBS-MT5-Quote-Bridge"

    def log_message(self, _format: str, *_args: object) -> None:
        return

    def send_json(self, status: int, value: object) -> None:
        origin = self.headers.get("Origin")
        if origin and origin not in ALLOWED_ORIGINS:
            status = 403
            value = {"error": "Browser origin is not allowed."}

        payload = json_bytes(value)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Vary", "Origin")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()
        self.wfile.write(payload)

    def do_OPTIONS(self) -> None:
        origin = self.headers.get("Origin")
        if origin not in ALLOWED_ORIGINS:
            self.send_json(403, {"error": "Browser origin is not allowed."})
            return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Vary", "Origin")
        self.end_headers()

    def do_GET(self) -> None:
        host = self.headers.get("Host", "").split(":", 1)[0].lower()
        if host not in {"127.0.0.1", "localhost"}:
            self.send_json(403, {"error": "Only local requests are allowed."})
            return

        route = urlsplit(self.path)
        if route.path == "/health":
            with MT5_LOCK:
                error = connect_terminal()
            self.send_json(
                200 if error is None else 503,
                {"source": "FBS MT5", "connected": error is None, "error": error},
            )
            return
        if route.path != "/quotes":
            self.send_json(404, {"error": "Not found."})
            return

        query = parse_qs(route.query)
        requested = query.get("symbols", [",".join(SYMBOL_IDS)])[0].split(",")
        symbols = list(dict.fromkeys(
            symbol for symbol in requested
            if re.fullmatch(r"[A-Za-z0-9._-]{3,24}", symbol)
        ))
        if not symbols:
            self.send_json(400, {"error": "No valid symbols were requested."})
            return

        with MT5_LOCK:
            error = connect_terminal()
            if error is not None:
                self.send_json(
                    503,
                    {"source": "FBS MT5", "connected": False, "error": error},
                )
                return

            terminal_symbols = mt5.symbols_get()
            if terminal_symbols is None:
                self.send_json(
                    503,
                    {
                        "source": "FBS MT5",
                        "connected": False,
                        "error": f"Cannot read FBS symbols: {mt5.last_error()}",
                    },
                )
                return

            names = [item.name for item in terminal_symbols]
            quotes: dict[str, dict[str, int | float]] = {}
            unavailable: list[str] = []
            for requested_symbol in symbols:
                actual_symbol = find_terminal_symbol(requested_symbol, names)
                if actual_symbol is None or not mt5.symbol_select(actual_symbol, True):
                    unavailable.append(requested_symbol)
                    continue
                tick = mt5.symbol_info_tick(actual_symbol)
                if tick is None:
                    unavailable.append(requested_symbol)
                    continue
                bid = float(tick.bid)
                ask = float(tick.ask)
                if (
                    not math.isfinite(bid)
                    or not math.isfinite(ask)
                    or bid <= 0
                    or ask < bid
                ):
                    unavailable.append(requested_symbol)
                    continue
                tick_time = int(tick.time_msc or tick.time * 1000)
                if tick_time <= 0:
                    unavailable.append(requested_symbol)
                    continue
                quotes[requested_symbol.upper()] = {
                    "bid": bid,
                    "ask": ask,
                    "time": tick_time,
                }

        if not quotes:
            self.send_json(
                503,
                {
                    "source": "FBS MT5",
                    "connected": True,
                    "quotes": {},
                    "unavailable": unavailable,
                    "error": "No requested symbols have valid FBS MT5 quotes.",
                },
            )
            return

        self.send_json(
            200,
            {
                "source": "FBS MT5",
                "connected": True,
                "receivedAt": int(time.time() * 1000),
                "quotes": quotes,
                "unavailable": unavailable,
            },
        )


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), BridgeHandler)
    print(f"FBS MT5 read-only quote bridge listening on http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping FBS MT5 quote bridge.")
    finally:
        server.server_close()
        with MT5_LOCK:
            mt5.shutdown()
