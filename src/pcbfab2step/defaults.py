# SPDX-License-Identifier: AGPL-3.0-only
# Copyright (C) 2026 Albert van Zyl

"""Program defaults: your own starting settings, one file for the command
line and one for the GUI, in the same format as a fab folder's config.toml.

    command line > config.toml in the fab folder > defaults file > fab data > built-in

The files live in the PCBFab2Step folder of the user's settings
(%LOCALAPPDATA%\\PCBFab2Step on Windows, ~/.config/PCBFab2Step elsewhere, or
$PCBFAB2STEP_HOME) and are made on first use with the starting values in
SEED. Each has a [defaults] use = "cli" or "gui": a file can hand over to the
other, so the command line and the GUI can share one set."""

from __future__ import annotations

import os
from typing import Dict, Optional, Tuple

from .config import SCHEMA, ConfigError, config_template, load_config

PROFILES = ("cli", "gui")
NAMES = {"cli": "defaults-cli.toml", "gui": "defaults-gui.toml"}
TITLE = {"cli": "the command line (pcbfab2step ...)", "gui": "the GUI (pcbfab2step gui)"}

# the starting values of a new defaults file
SEED: Dict[str, dict] = {
    "cli": {"model": {"sanitize": "none"},
            "silkscreen": {"body": "surface", "simplify": 0.005}},
    "gui": {"model": {"sanitize": "exposed"},
            "silkscreen": {"body": "surface", "simplify": 0.005}},
}


def home() -> str:
    env = os.environ.get("PCBFAB2STEP_HOME")
    if env:
        return env
    base = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), ".config")
    return os.path.join(base, "PCBFab2Step")


def path_of(profile: str) -> str:
    return os.path.join(home(), NAMES[profile])


def text(profile: str, values: Optional[dict] = None, use: Optional[str] = None, version: str = "") -> str:
    """A defaults file: every setting listed, the given values filled in."""
    values = values if values is not None else SEED[profile]
    use = use or profile
    other = "gui" if profile == "cli" else "cli"
    head = [
        f"# PCBFab2Step program defaults for {TITLE[profile]}",
        "#",
        "# Precedence: command line > config.toml in the fab folder > this file > fab data > built-in.",
        '# Set a value to use it as the default; "default" leaves the fab data or the built-in value.',
        "# The GUI writes this file with Defaults > Save as GUI defaults (or command line defaults).",
        "",
        "[defaults]",
        f'use = "{use}"'.ljust(34) + f'# "{profile}": this file; "{other}": take the {other.upper()} defaults file instead',
    ]
    body = config_template(version, values)
    body = body[body.index("\n[") + 1:]            # the settings, without config.toml's own header
    return "\n".join(head) + "\n\n" + body


def ensure(profile: str) -> Optional[str]:
    """The path of the profile's defaults file, made with the SEED values when
    missing; None when it cannot be written (then SEED is used as is)."""
    p = path_of(profile)
    if os.path.exists(p):
        return p
    try:
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8", newline="\n") as f:
            f.write(text(profile))
        return p
    except OSError:
        return None


def read(profile: str) -> Tuple[dict, str, Optional[str]]:
    """(settings, label, path) of a profile, following its [defaults] use once.
    Both files are made on first use, so both can be found and edited."""
    for other in PROFILES:
        if other != profile:
            ensure(other)
    p = ensure(profile)
    cfg = load_config(p) if p else _seeded(profile)
    use = str((cfg.get("defaults") or {}).get("use", profile)).strip().lower()
    if use in PROFILES and use != profile:
        q = ensure(use)
        cfg = load_config(q) if q else _seeded(use)
        p, profile = q, use
    return cfg, NAMES[profile], p


def _seeded(profile: str) -> dict:
    return {k: dict(v) for k, v in SEED[profile].items()}


def load(which: Optional[str]) -> Tuple[Optional[dict], str]:
    """The defaults the --defaults flag asks for: cli, gui, none or a file."""
    if os.environ.get("PCBFAB2STEP_DEFAULTS", "").lower() == "none" and which in (None, "cli", "gui"):
        return None, ""
    which = which or "cli"
    if which == "none":
        return None, ""
    if which in PROFILES:
        cfg, label, _ = read(which)
        return cfg, label
    if not os.path.isfile(which):
        raise ConfigError(f"--defaults {which}: no such file (cli, gui, none or a .toml file)")
    return load_config(which), os.path.basename(which)


def set_use(profile: str, use: str) -> str:
    """Point a profile's file at its own values or at the other profile's file."""
    if use not in PROFILES:
        raise ConfigError(f"use must be cli or gui, not {use}")
    p = ensure(profile) or path_of(profile)
    cfg = load_config(p) if os.path.exists(p) else _seeded(profile)
    return write(p, profile, values_of(cfg), use)


def write(path: str, profile: str, values: dict, use: Optional[str] = None) -> str:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text(profile, values, use))
    return path


def values_of(cfg: dict) -> dict:
    """The settings a file sets (not 'default'), by section, without [defaults]."""
    from .config import _is_default
    out: dict = {}
    for sec, val in (cfg or {}).items():
        if sec == "defaults" or not isinstance(val, dict):
            continue
        for k, v in val.items():
            if isinstance(v, dict):
                sub = {kk: vv for kk, vv in v.items() if not _is_default(vv)}
                if sub:
                    out.setdefault(sec, {})[k] = sub
            elif not _is_default(v) and v != []:
                out.setdefault(sec, {})[k] = v
    return out


def use_of(profile: str) -> str:
    p = ensure(profile)
    if not p:
        return profile
    cfg = load_config(p)
    use = str((cfg.get("defaults") or {}).get("use", profile)).strip().lower()
    return use if use in PROFILES else profile


def known_keys() -> set:
    return {(s, k) for s, k, *_ in SCHEMA}
