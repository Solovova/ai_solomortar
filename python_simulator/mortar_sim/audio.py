"""Procedural 16-bit WAV audio synthesizer for 120mm mortar firing (per-charge З-0..З-6), impacts, and clicks."""

import math
import os
import random
import struct
import tempfile
import wave
from typing import Dict


class ProceduralMortarAudio:
    """Synthesizes realistic multi-layered 120mm mortar WAV clips for Panda3D OpenAL playback."""

    def __init__(self) -> None:
        self.muted = False
        self._tmp_dir = tempfile.mkdtemp(prefix="mortar120_audio_")
        self._paths: Dict[str, str] = {}
        self._build_clips()

    def _write_wav(self, name: str, samples: list[float], sample_rate: int = 44100) -> str:
        path = os.path.join(self._tmp_dir, f"{name}.wav")
        # Normalize safely if peak > 0.96
        peak = max((abs(s) for s in samples), default=1.0)
        scale = 0.94 / peak if peak > 0.94 else 1.0
        with wave.open(path, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            frames = bytearray()
            for s in samples:
                val = max(-32767, min(32767, int(s * scale * 32767)))
                frames.extend(struct.pack("<h", val))
            wf.writeframes(bytes(frames))
        self._paths[name] = path
        return path

    def _build_fire_clip(self, charge: int, sr: int = 44100) -> list[float]:
        """Generate rich 120mm mortar firing sound for charge 0..6."""
        power = 0.70 + (charge / 6.0) * 0.45
        total_sec = 1.65
        n_samples = int(sr * total_sec)
        samples = [0.0] * n_samples

        rng = random.Random(120843 + charge * 97)
        lp1 = 0.0
        lp2 = 0.0
        hp_prev = 0.0
        hp_out = 0.0

        for i in range(n_samples):
            t = i / sr
            noise_raw = rng.uniform(-1.0, 1.0)

            # 2-pole lowpass noise for deep gas roar & distant steppe echo
            lp1 = lp1 * 0.85 + noise_raw * 0.15
            lp2 = lp2 * 0.91 + lp1 * 0.09

            # Band-shaped noise for sharp crack & bore slide
            hp_out = 0.82 * (hp_out + noise_raw - hp_prev)
            hp_prev = noise_raw

            val = 0.0

            # 1. 0.00..0.12s: heavy 16kg shell sliding down steel 120mm bore
            if t < 0.125:
                slide_env = math.sin(math.pi * (t / 0.125)) * 0.11
                val += hp_out * slide_env
                val += math.sin(2.0 * math.pi * (560.0 - t * 1800.0) * t) * slide_env * 0.35

            # 2. 0.105..0.145s: metallic primer striker "CLANG" at breech
            if 0.105 <= t < 0.148:
                ct = t - 0.105
                cf1 = 1520.0 * math.exp(-ct * 22.0)
                cf2 = 910.0 * math.exp(-ct * 14.0)
                c_env = math.exp(-ct * 62.0)
                val += (
                    math.sin(2.0 * math.pi * cf1 * ct) * 0.22
                    + math.sin(2.0 * math.pi * cf2 * ct) * 0.15
                ) * c_env

            # 3. 0.13s+: Ignition overpressure shockwave, mortar tube modal thump, crack & roar
            if t >= 0.13:
                ft = t - 0.13
                # Sub-bass pressure punch (185 Hz -> 26 Hz)
                f_sub = 185.0 * math.exp(-ft * 7.2) + 26.0
                sub_wave = math.sin(2.0 * math.pi * f_sub * ft)
                # Hollow 120mm tube modal resonance (~106 Hz + ~212 Hz)
                tube_res = (
                    math.sin(2.0 * math.pi * 106.0 * ft) * 0.38
                    + math.sin(2.0 * math.pi * 212.0 * ft) * 0.16
                ) * math.exp(-ft * 14.0)

                thump = math.tanh((sub_wave * 1.15 + tube_res) * 1.85) * math.exp(-ft * 5.2) * 0.72 * power
                crack = hp_out * math.exp(-ft * 38.0) * 0.55 * power
                roar = lp2 * math.exp(-ft * 3.8) * 1.15 * power
                val += thump + crack + roar

                # Departing aerodynamic shell whoosh (0.05..0.78s after exit)
                if 0.05 <= ft <= 0.78:
                    wt = ft - 0.05
                    w_freq = 340.0 + wt * 760.0
                    w_env = math.sin(math.pi * (wt / 0.73)) * 0.075 * power
                    val += math.sin(2.0 * math.pi * w_freq * wt) * w_env

            # 4. Rolling steppe valley echo reflections (+0.36s, +0.72s, +1.10s)
            if t >= 0.36:
                et1 = t - 0.36
                val += lp2 * math.exp(-et1 * 4.4) * 0.36 * power
            if t >= 0.72:
                et2 = t - 0.72
                val += lp2 * math.exp(-et2 * 3.8) * 0.20 * power
            if t >= 1.10:
                et3 = t - 1.10
                val += lp2 * math.exp(-et3 * 3.2) * 0.10 * power

            samples[i] = math.tanh(val * 1.15)

        return samples

    def _build_clips(self) -> None:
        sr = 44100

        # 1. Crisp mechanical sight click
        click_samples = []
        for i in range(int(sr * 0.045)):
            t = i / sr
            freq = 640.0 * math.exp(-t * 32.0)
            env = math.exp(-t * 75.0) * 0.32
            click_samples.append(math.sin(2.0 * math.pi * freq * t) * env)
        self._write_wav("click", click_samples, sr)

        # 2. Per-charge 120mm firing clips (fire_0 .. fire_6) + default fire
        for charge in range(7):
            clip = self._build_fire_clip(charge, sr)
            self._write_wav(f"fire_{charge}", clip, sr)
        self._paths["fire"] = self._paths["fire_2"]

        # 3. Incoming shell whistle + HE detonation
        boom_samples = []
        lp1 = 0.0
        lp2 = 0.0
        rng = random.Random(900120)
        for i in range(int(sr * 1.35)):
            t = i / sr
            n_raw = rng.uniform(-1.0, 1.0)
            lp1 = lp1 * 0.85 + n_raw * 0.15
            lp2 = lp2 * 0.91 + lp1 * 0.09
            if t < 0.22:
                freq = 860.0 - t * 2800.0
                val = math.sin(2.0 * math.pi * freq * t) * (t / 0.22) * 0.18
            else:
                bt = t - 0.22
                freq = 118.0 * math.exp(-bt * 3.2) + 24.0
                sub = math.tanh(math.sin(2.0 * math.pi * freq * bt) * 1.9) * math.exp(-bt * 4.2) * 0.72
                noise = (n_raw * math.exp(-bt * 16.0) * 0.35) + (lp2 * math.exp(-bt * 3.1) * 1.05)
                val = math.tanh(sub + noise)
            boom_samples.append(val)
        self._write_wav("impact", boom_samples, sr)

    def get_clip_path(self, name: str) -> str:
        return self._paths.get(name, "")
