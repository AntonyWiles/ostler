from __future__ import annotations
import subprocess, sys
from pathlib import Path

root=Path(getattr(sys,'_MEIPASS',Path(__file__).resolve().parents[1]))
raise SystemExit(subprocess.run(['powershell.exe','-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',str(root/'deploy.ps1'),*sys.argv[1:]]).returncode)
