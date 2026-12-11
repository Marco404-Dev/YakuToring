"""Small, bounded IPC between the Studio server and the serial-owning agent."""
import json
import os
from pathlib import Path
from threading import RLock
import time
from uuid import uuid4

from yaku_volume import STATE, write_state

IPC = STATE / "studio"
STATUS = IPC / "agent.json"
CHAT = IPC / "chat.json"
_lock = RLock()
CHAT_AGE = 1800


def read_json(path, default=None):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def publish(**values):
    try:
        IPC.mkdir(exist_ok=True, parents=True)
        with _lock:
            event = read_json(STATUS, {})
            if event.get("pid") != os.getpid():
                event = {"pid": os.getpid()}
            write_state(STATUS, event | values | {"updated": time.time()})
    except OSError:
        pass


def chat_history(pid):
    data = read_json(CHAT, {})
    if not pid or data.get("pid") != pid:
        return []
    cutoff = time.time() - CHAT_AGE
    return [item for item in data.get("events", ()) if item["time"] >= cutoff]


def chat_event(kind, text, **details):
    try:
        IPC.mkdir(exist_ok=True, parents=True)
        with _lock:
            now = time.time()
            pid = os.getpid()
            events = chat_history(pid)
            events.append({"id": uuid4().hex, "time": now, "kind": kind,
                           "text": text[:1800], **details})
            write_state(CHAT, {"pid": pid, "events": events[-100:]})
    except OSError:
        pass


def clear_chat():
    try:
        with _lock:
            CHAT.unlink(missing_ok=True)
    except OSError:
        pass


def enqueue(command):
    IPC.mkdir(exist_ok=True, parents=True)
    now = time.time()
    pending = list(IPC.glob("*.pending"))
    for path in pending + list(IPC.glob("*.result")) + list(IPC.glob("*.cancel")):
        if now - path.stat().st_mtime > 600:
            path.unlink(missing_ok=True)
    if sum(path.exists() for path in pending) >= 16:
        raise ValueError("Hay demasiadas operaciones pendientes.")
    token = uuid4().hex
    write_state(IPC / f"{token}.pending", command | {"id": token, "created": now})
    return token


def take():
    if not IPC.is_dir():
        return None
    for path in sorted(IPC.glob("*.pending"), key=lambda p: p.stat().st_mtime):
        command = read_json(path)
        path.unlink(missing_ok=True)
        if command and time.time() - command["created"] < 90:
            return command
    return None


def complete(command, **values):
    if command:
        write_state(IPC / f"{command['id']}.result", values)
        clear_cancel(command)


def result(token):
    path = IPC / f"{token}.result"
    data = read_json(path)
    if data is not None:
        path.unlink(missing_ok=True)
    return data


def cancel(token):
    IPC.mkdir(exist_ok=True, parents=True)
    (IPC / f"{token}.cancel").touch(exist_ok=True)


def cancelled(command):
    return bool(command and (IPC / f"{command['id']}.cancel").is_file())


def clear_cancel(command):
    (IPC / f"{command['id']}.cancel").unlink(missing_ok=True)
