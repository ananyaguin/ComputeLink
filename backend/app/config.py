import os
import socket
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
DEFAULT_DB = DATA_DIR / "swarm.db"

WORK_DESCRIPTION = (
    "Each task is either a fixed 32-bit hash chain or one tile of a Mandelbrot image. "
    "The steps run in a Web Worker on this device. The coordinator checks a hash chain in full, "
    "and checks a Mandelbrot tile by its checksum plus a sample of pixels. It stores the pixels this browser computed. "
    "Workers never download or run arbitrary code."
)

CONSENT_TEXT = (
    "Joining lets this browser spend CPU time on those tasks while this page stays open. "
    "You can pause or leave at any time. The page reports logical processors, a device-memory hint "
    "when the browser provides one, a short benchmark, and real task times. "
    "It cannot read exact CPU utilization or free RAM."
)


def db_path() -> str:
    return os.environ.get("SWARM_DB", str(DEFAULT_DB))


def frontend_port() -> int:
    raw = os.environ.get("SWARM_FRONTEND_PORT", "5173")
    port = int(raw)
    if port < 1 or port > 65535:
        raise ValueError("SWARM_FRONTEND_PORT is out of range")
    return port


def backend_port() -> int:
    raw = os.environ.get("SWARM_BACKEND_PORT", "8000")
    port = int(raw)
    if port < 1 or port > 65535:
        raise ValueError("SWARM_BACKEND_PORT is out of range")
    return port


def lan_ip() -> str:
    forced = os.environ.get("SWARM_LAN_IP", "").strip()
    if forced:
        return forced
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        return sock.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        sock.close()


def host_for_url(ip: str) -> str:
    if ":" in ip and not ip.startswith("["):
        return f"[{ip}]"
    return ip
