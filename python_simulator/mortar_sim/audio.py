"""Procedural 16-bit WAV audio synthesizer for 120mm mortar firing & impacts."""

import math
import os
import random
import struct
import tempfile
import wave
from typing import Dict


class ProceduralMortarAudio:
    """Synthesizes mortar launch, impact detonation, and sight click WAV buffers."""

    def __init__(self) -> None:
        self.muted = False
        self._tmp_dir = tempfile.mkdtemp(prefix="mortar120_audio_")
        self._paths: Dict[str, str] = {}
        self._build_clips()

    def _write_wav(self, name: str, samples: list[float], sample_rate: int = 22050) -> str:
        path = os.path.join(self._tmp_dir, f"{name}.wav")
        with wave.open(path, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            frames = bytearray()
            for s in samples:
                val = max(-32767, min(32767, int(s * 32767)))
                frames.extend(struct.pack("<h", val))
            wf.writeframes(bytes(frames))
        self._paths[name] = path
        return path

    def _build_clips(self) -> None:
        sr = 22050
        # 1. Mechanical dial click
        click_samples = []
        for i in range(int(sr * 0.045)):
            t = i / sr
            freq = 620.0 * math.exp(-t * 32.0)
            env = math.exp(-t * 75.0) * 0.25
            click_samples.append(math.sin(2.0 * math.pi * freq * t) * env)
        self._write_wav("click", click_samples, sr)

        # 2. 120mm mortar launch thump
        fire_samples = []
        for i in range(int(sr * 0.6)):
            t = i / sr
            if t < 0.12:
                # Metallic drop clink inside tube
                val = math.sin(2.0 * math.pi * 1150.0 * t) * math.exp(-t * 45.0) * 0.18
            else:
                ft = t - 0.12
                freq = 140.0 * math.exp(-ft * 4.5) + 32.0
                thump = math.sin(2.0 * math.pi * freq * ft) * math.exp(-ft * 7.0) * 0.6
                noise = (random.random() * 2.0 - 1.0) * math.exp(-ft * 9.0) * 0.35
                val = thump + noise
            fire_samples.append(val)
        self._write_wav("fire", fire_samples, sr)

        # 3. Incoming whistle + HE detonation
        boom_samples = []
        for i in range(int(sr * 1.1)):
            t = i / sr
            if t < 0.2:
                freq = 760.0 - t * 2400.0
                val = math.sin(2.0 * math.pi * freq * t) * (t / 0.2) * 0.15
            else:
                bt = t - 0.2
                freq = 105.0 * math.exp(-bt * 3.0) + 25.0
                sub = math.sin(2.0 * math.pi * freq * bt) * math.exp(-bt * 4.5) * 0.55
                noise = (random.random() * 2.0 - 1.0) * math.exp(-bt * 3.8) * 0.45
                val = sub + noise
            boom_samples.append(val)
        self._write_wav("impact", boom_samples, sr)

    def get_clip_path(self, name: str) -> str:
        return self._paths.get(name, "")
