#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Soundscape Studio Pro — процедурная библиотека сэмплов.

Все сэмплы синтезируются с нуля классическими методами цифрового синтеза
(sine sweep, filtered noise, FM, ADSR). Это собственные произведения проекта:
автор — Soundscape, лицензия — CC0. Никакая генеративная нейросеть не используется.
"""
import json, math, os, struct, random, wave

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'samples')
random.seed(20260101)

def write_wav(name, data, vol=1.0):
    """data: list of samples in [-1, 1] (mono). Normalizes peak to vol."""
    peak = max(abs(min(data)), abs(max(data))) or 1.0
    norm = vol / peak if peak > 0 else 1.0
    path = os.path.join(OUT, name)
    with wave.open(path, 'w') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        frames = bytearray()
        for s in data:
            v = max(-1.0, min(1.0, s * norm))
            frames += struct.pack('<h', int(v * 32767))
        w.writeframes(bytes(frames))

def seconds(n): return int(SR * n)

def env_exp(i, dur, k=6.0):
    """Exponential decay envelope over sample index i."""
    t = i / SR
    return math.exp(-k * t / dur)

def sine_sweep(f_start, f_end, dur, curve=1.0, phase0=0.0):
    """Classic 808-style sine with exponential pitch drop."""
    n = seconds(dur)
    out = []
    phase = phase0
    for i in range(n):
        t = i / n
        f = f_end + (f_start - f_end) * math.pow(1 - t, curve)
        phase += 2 * math.pi * f / SR
        out.append(math.sin(phase))
    return out

def apply_env(sig, dur, k=6.0, attack=0.0):
    n = len(sig)
    out = []
    a = max(1, int(attack * SR))
    for i, s in enumerate(sig):
        e = env_exp(i, dur, k)
        if i < a:
            e *= i / a
        out.append(s * e)
    return out

def noise(): return random.uniform(-1, 1)

def band_noise(freq, q, dur):
    """Ring-mod filtered noise — poor man's band-pass via resonator."""
    n = seconds(dur)
    out = []
    y1 = y2 = 0.0
    w = 2 * math.pi * freq / SR
    r = math.exp(-math.pi * w / q / (2*math.pi) if q else 0)
    # simple 2-pole resonator
    for _ in range(n):
        x = noise()
        y = x + 2 * r * math.cos(w) * y1 - r * r * y2
        y2, y1 = y1, y
        out.append(y)
    return out

def highpass(sig, cutoff_hz):
    rc = 1.0 / (2 * math.pi * cutoff_hz)
    dt = 1.0 / SR
    alpha = rc / (rc + dt)
    out = []
    prev_in = prev_out = 0.0
    for s in sig:
        o = alpha * (prev_out + s - prev_in)
        prev_in, prev_out = s, o
        out.append(o)
    return out

def lowpass(sig, cutoff_hz):
    rc = 1.0 / (2 * math.pi * cutoff_hz)
    dt = 1.0 / SR
    alpha = dt / (rc + dt)
    out = []
    prev = 0.0
    for s in sig:
        prev += alpha * (s - prev)
        out.append(prev)
    return out

def mix(*sigs):
    n = max(len(s) for s in sigs)
    return [sum(s[i] if i < len(s) else 0.0 for s in sigs) for i in range(n)]

def trim_tail(sig, thresh=0.001, pad=0.05):
    """Cut trailing silence."""
    last = 0
    for i, s in enumerate(sig):
        if abs(s) > thresh:
            last = i
    n = min(len(sig), last + seconds(pad))
    return sig[:n]

LIBRARY = []  # (filename, title, category, tags)

def add(name, title, category, sig, vol=0.9):
    write_wav(name, sig, vol)
    LIBRARY.append({'file': name, 'name': title, 'category': category})

# ============ KICKS (12) ============
def kick(freq_start, freq_end, dur, click=0.0, drive=1.0, curve=1.0):
    body = sine_sweep(freq_start, freq_end, dur, curve)
    body = [max(-1, min(1, s * drive)) for s in body]  # soft clip
    if click > 0:
        cl = [noise() * env_exp(i, 0.004, 10) for i in range(seconds(0.01))]
        cl = lowpass(cl, 6000)
        body = mix(body, cl)
    return apply_env(body, dur, k=5.0, attack=0.001)

def gen_kicks():
    add('kick_deep_01.wav', 'Kick Deep 808', 'Kick', kick(150, 38, 0.9, drive=1.4))
    add('kick_punch_01.wav', 'Kick Punch', 'Kick', kick(180, 45, 0.45, click=0.5, drive=1.6, curve=0.8))
    add('kick_trappy_01.wav', 'Kick Trap', 'Kick', kick(120, 42, 0.7, click=0.4, drive=1.8))
    add('kick_techno_01.wav', 'Kick Techno Click', 'Kick', kick(200, 50, 0.35, click=0.8, drive=2.2, curve=0.6))
    add('kick_house_01.wav', 'Kick House Warm', 'Kick', kick(140, 48, 0.4, drive=1.2, curve=1.2))
    add('kick_phonk_01.wav', 'Kick Phonk Cow', 'Kick', kick(90, 35, 1.1, drive=1.5))
    add('kick_lofi_01.wav', 'Kick Lo-Fi Soft', 'Kick', lowpass(kick(110, 45, 0.35, drive=1.0), 3500), vol=0.8)
    add('kick_short_01.wav', 'Kick Short Tight', 'Kick', kick(160, 55, 0.22, click=0.6, drive=1.5, curve=0.7))
    add('kick_boom_01.wav', 'Kick Boom Sub', 'Kick', kick(70, 30, 1.4, drive=1.3))
    add('kick_drill_01.wav', 'Kick Drill Slide', 'Kick', sine_sweep(160, 30, 1.0, 0.6), vol=0.85)
    add('kick_edm_01.wav', 'Kick EDM Big', 'Kick', kick(190, 40, 0.55, click=0.9, drive=2.0, curve=0.7))
    add('kick_hiphop_01.wav', 'Kick Hip-Hop Boombap', 'Kick', lowpass(kick(130, 42, 0.5, click=0.3, drive=1.3), 5000))

# ============ SNARES (10) ============
def snare(tone_f=190, dur=0.22, bright=2500, tone_vol=0.5, noise_k=7.0):
    n = seconds(dur)
    nz = [noise() for _ in range(n)]
    nz = highpass(nz, bright)
    nz = [nz[i] * env_exp(i, dur, noise_k) for i in range(n)]
    tone = [math.sin(2 * math.pi * tone_f * i / SR) * (1 + 0.3 * math.sin(2 * math.pi * tone_f * 1.5 * i / SR)) for i in range(n)]
    tone = [tone[i] * env_exp(i, dur, 12) for i in range(n)]
    return mix(nz, [t * tone_vol for t in tone])

def gen_snares():
    add('snare_acoustic_01.wav', 'Snare Acoustic', 'Snare', snare(190, 0.22, 2500, 0.5))
    add('snare_tight_01.wav', 'Snare Tight', 'Snare', snare(210, 0.12, 3200, 0.4, 10))
    add('snare_trappy_01.wav', 'Snare Trap', 'Snare', snare(170, 0.28, 2000, 0.6, 5))
    add('snare_lofi_01.wav', 'Snare Lo-Fi Dusty', 'Snare', lowpass(snare(180, 0.2, 1400, 0.55), 4500), vol=0.8)
    add('snare_808_01.wav', 'Snare 808', 'Snare', snare(220, 0.18, 1800, 0.7, 8))
    add('snare_house_01.wav', 'Snare House', 'Snare', snare(200, 0.14, 3000, 0.3, 9))
    add('snare_drill_01.wav', 'Snare Drill', 'Snare', snare(160, 0.24, 1600, 0.65, 5.5))
    add('snare_phasy_01.wav', 'Snare Phaser', 'Snare', snare(185, 0.2, 2200, 0.45, 7))
    add('snare_pop_01.wav', 'Snare Pop', 'Snare', snare(260, 0.1, 3600, 0.35, 11))
    add('snare_big_01.wav', 'Snare Big Room', 'Snare', snare(150, 0.35, 1200, 0.7, 4))

# ============ CLAPS (8) ============
def clap(strength=0.8, dur=0.3, spread=0.012):
    """Multi-burst noise clap with reverb tail."""
    bursts = [0.0, spread, spread * 2, spread * 3.2]
    total = seconds(dur)
    out = [0.0] * total
    for bi, bstart in enumerate(bursts):
        b0 = int(bstart * SR)
        blen = seconds(0.02)
        for i in range(blen):
            if b0 + i < total:
                out[b0 + i] += noise() * (0.9 - bi * 0.15) * env_exp(i, 0.015, 4)
    # tail
    for i in range(seconds(0.02), total):
        out[i] += noise() * env_exp(i, dur, 5) * 0.6
    return highpass(out, 900)

def gen_claps():
    add('clap_classic_01.wav', 'Clap Classic', 'Clap', clap())
    add('clap_tight_01.wav', 'Clap Tight', 'Clap', clap(0.9, 0.15, 0.008))
    add('clap_house_01.wav', 'Clap House', 'Clap', clap(0.8, 0.35, 0.015), vol=0.8)
    add('clap_trappy_01.wav', 'Clap Trap Wide', 'Clap', clap(0.7, 0.45, 0.02), vol=0.85)
    add('clap_lofi_01.wav', 'Clap Lo-Fi', 'Clap', lowpass(clap(0.7, 0.25, 0.014), 4000), vol=0.75)
    add('clap_808_01.wav', 'Clap 808', 'Clap', clap(0.85, 0.2, 0.01))
    add('clap_drill_01.wav', 'Clap Drill', 'Clap', clap(0.75, 0.3, 0.018))
    add('clap_pop_01.wav', 'Clap Pop Bright', 'Clap', highpass(clap(0.8, 0.2, 0.012), 1500), vol=0.8)

# ============ HI-HATS: closed (8), open (6) ============
def hihat(dur, metal=6500, k=9.0, ring=False):
    """Six detuned square partials — classic 808 hat recipe."""
    freqs = [263, 400, 421, 474, 587, 845]
    n = seconds(dur)
    out = []
    for i in range(n):
        s = 0.0
        for f in freqs:
            fm = f * (1.4 if ring else 1.0)
            # square wave via sign of sine
            s += 1.0 if math.sin(2 * math.pi * fm * i / SR) >= 0 else -1.0
        out.append(s / len(freqs))
    out = highpass(out, metal)
    for i in range(n):
        out[i] *= env_exp(i, dur, k)
    return out

def gen_hats():
    for i, (dur, k, v) in enumerate([(0.05, 12, 0.7), (0.06, 10, 0.7), (0.045, 14, 0.65), (0.07, 9, 0.7)]):
        add(f'hat_closed_{i+1:02d}.wav', f'Hat Closed {i+1}', 'Closed Hat', hihat(dur, k=k), vol=v)
    add('hat_closed_lofi.wav', 'Hat Closed Lo-Fi', 'Closed Hat', lowpass(hihat(0.05, k=12), 9000), vol=0.7)
    add('hat_closed_tight.wav', 'Hat Closed Tight', 'Closed Hat', hihat(0.035, k=15), vol=0.65)
    add('hat_closed_phonk.wav', 'Hat Closed Phonk', 'Closed Hat', hihat(0.07, metal=5000, k=8), vol=0.7)
    for i, (dur, k) in enumerate([(0.35, 6), (0.5, 5), (0.25, 7), (0.7, 4), (0.4, 5.5), (0.3, 6.5)]):
        add(f'hat_open_{i+1:02d}.wav', f'Hat Open {i+1}', 'Open Hat', hihat(dur, metal=5500, k=k), vol=0.7)

# ============ 808 / SUB BASS (10) ============
def sub808(f, dur, glide_from=None, drive=1.2, distortion=0.0):
    n = seconds(dur)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / n
        if glide_from and i < n * 0.3:
            f0 = glide_from + (f - glide_from) * (t / 0.3)
        else:
            f0 = f
        phase += 2 * math.pi * f0 / SR
        s = math.sin(phase)
        if distortion > 0:
            s = math.tanh(s * (1 + distortion * 6))
        out.append(s * drive)
    out = [max(-1, min(1, s)) for s in out]
    a = int(0.004 * SR)
    for i in range(a):
        out[i] *= i / a
    for i in range(n - seconds(0.08), n):
        out[i] *= (n - i) / seconds(0.08)
    return out

def gen_808():
    notes = [('C1', 32.70), ('D1', 36.71), ('E1', 41.20), ('G1', 49.00), ('A1', 55.00)]
    for name, f in notes:
        add(f'808_sub_{name.replace("#","s").lower()}.wav', f'808 Sub {name}', '808 / Sub Bass', sub808(f, 1.2))
    for name, f in [('C2', 65.41), ('G2', 98.00)]:
        add(f'808_punch_{name.lower()}.wav', f'808 Punch {name}', '808 / Sub Bass', sub808(f, 0.7, drive=1.5, distortion=0.3))
    add('808_glide_up.wav', '808 Glide Up', '808 / Sub Bass', sub808(65.41, 1.0, glide_from=41.20, distortion=0.2), vol=0.85)
    add('808_glide_down.wav', '808 Glide Down', '808 / Sub Bass', sub808(41.20, 1.0, glide_from=65.41, distortion=0.2), vol=0.85)
    add('808_distorted.wav', '808 Distorted', '808 / Sub Bass', sub808(49.00, 1.0, drive=1.8, distortion=0.7), vol=0.85)
    add('sub_sine_deep.wav', 'Sub Sine Deep', '808 / Sub Bass', sub808(29.14, 1.5, drive=1.0), vol=0.9)
    add('sub_reese.wav', 'Sub Reese', '808 / Sub Bass', mix(
        sub808(55.0, 1.0, drive=1.0), sub808(55.0 * 1.02, 1.0, drive=1.0)), vol=0.8)

# ============ PERCUSSION (10) ============
def tom(f=120, dur=0.4): return apply_env(sine_sweep(f * 1.5, f, dur, 1.0), dur, 6)
def rim(): 
    sig = band_noise(1700, 30, 0.06)
    return apply_env(sig, 0.06, 8, 0.001)
def cowbell():
    n = seconds(0.35)
    out = []
    for i in range(n):
        s = (math.sign_bit if False else (1 if math.sin(2*math.pi*540*i/SR) >= 0 else -1)) * 0.5 + (1 if math.sin(2*math.pi*800*i/SR) >= 0 else -1) * 0.5
        out.append(s * 0.5)
    return apply_env(out, 0.35, 7, 0.001)
def shaker(dur=0.09):
    n = seconds(dur)
    out = [noise() for _ in range(n)]
    out = highpass(out, 4500)
    a = int(dur * SR * 0.3)
    res = []
    for i in range(n):
        e = i / a if i < a else env_exp(i - a, dur * 0.7, 5)
        res.append(out[i] * e)
    return res
def conga(f=300, dur=0.25): return apply_env(sine_sweep(f * 1.3, f, dur, 1.2), dur, 6, 0.001)
def clave():
    sig = band_noise(2500, 40, 0.05)
    return apply_env(sig, 0.05, 9, 0.0005)

def gen_perc():
    for i, f in enumerate([100, 130, 160, 200]):
        add(f'tom_{i+1:02d}.wav', f'Tom {i+1}', 'Percussion', tom(f), vol=0.85)
    add('rim_01.wav', 'Rimshot', 'Percussion', rim(), vol=0.7)
    add('cowbell_01.wav', 'Cowbell Classic', 'Cowbell', cowbell(), vol=0.7)
    add('cowbell_short_01.wav', 'Cowbell Short', 'Cowbell', apply_env(cowbell(), 0.15, 12, 0.001), vol=0.65)
    for i in range(3):
        add(f'shaker_{i+1:02d}.wav', f'Shaker {i+1}', 'Percussion', shaker(0.07 + i * 0.03), vol=0.55)
    for i, f in enumerate([260, 330, 400]):
        add(f'conga_{i+1:02d}.wav', f'Conga {i+1}', 'Percussion', conga(f), vol=0.8)
    add('clave_01.wav', 'Clave', 'Percussion', clave(), vol=0.7)
    add('perc_tribal_01.wav', 'Perc Tribal', 'Percussion', mix(tom(90, 0.3), rim()), vol=0.8)
    add('perc_click_01.wav', 'Perc Click', 'Percussion', apply_env(highpass([noise() for _ in range(seconds(0.03))], 3000), 0.03, 10, 0.0005), vol=0.6)

# ============ CRASH / CYMBAL (5) ============
def crash(dur, k=2.5, metal=5000):
    freqs = [263, 400, 421, 474, 587, 845, 1003, 1247]
    n = seconds(dur)
    out = []
    for i in range(n):
        s = 0.0
        for f in freqs:
            s += (1 if math.sin(2*math.pi*f*1.7*i/SR) >= 0 else -1)
        out.append(s / len(freqs) + noise() * 0.4)
    out = highpass(out, metal)
    for i in range(n):
        out[i] *= env_exp(i, dur, k)
    return out

def gen_crash():
    add('crash_01.wav', 'Crash Long', 'Crash / Cymbal', crash(1.8, 2.0), vol=0.6)
    add('crash_short_01.wav', 'Crash Short', 'Crash / Cymbal', crash(0.6, 4.0), vol=0.6)
    add('crash_dark_01.wav', 'Crash Dark', 'Crash / Cymbal', lowpass(crash(1.4, 2.5), 8000), vol=0.6)
    add('crash_splash_01.wav', 'Crash Splash', 'Crash / Cymbal', crash(0.35, 6.0), vol=0.55)
    add('ride_01.wav', 'Ride Cymbal', 'Crash / Cymbal', crash(1.2, 3.0, metal=6000), vol=0.5)

# ============ FX: Riser / Downlifter / Impact / Sweeps (14) ============
def riser(dur, f0=200, f1=4000, noise_amt=0.5):
    n = seconds(dur)
    out = []
    phase = 0.0
    for i in range(n):
        t = (i / n) ** 1.5
        f = f0 + (f1 - f0) * t
        phase += 2 * math.pi * f / SR
        s = math.sin(phase) * 0.6 + noise() * noise_amt
        out.append(s * (t ** 1.2))
    return out

def downlifter(dur, f0=3000, f1=120):
    n = seconds(dur)
    out = []
    phase = 0.0
    for i in range(n):
        t = (i / n) ** 1.3
        f = f1 + (f0 - f1) * (1 - t)
        phase += 2 * math.pi * f / SR
        out.append(math.sin(phase) * (1 - t * 0.5))
    return out

def impact(dur=1.5):
    boom = sine_sweep(120, 30, dur, 0.8)
    nz = highpass([noise() * env_exp(i, 0.3, 4) for i in range(seconds(0.3))], 800)
    return mix(boom, [n * 0.5 for n in nz])

def sweep_noise(dur, up=True):
    n = seconds(dur)
    out = []
    prev = 0.0
    for i in range(n):
        t = i / n
        f = (200 + (6000 - 200) * t) if up else (6000 - (6000 - 200) * t)
        rc = 1.0 / (2 * math.pi * f)
        alpha = (1.0 / SR) / (rc + 1.0 / SR)
        prev += alpha * (noise() - prev)
        out.append(prev * (t if up else (1 - t)) * 2)
    return out

def gen_fx():
    add('riser_01.wav', 'Riser White', 'Riser', riser(2.0, 200, 5000, 0.7), vol=0.6)
    add('riser_02.wav', 'Riser Tonel', 'Riser', riser(1.5, 300, 3000, 0.2), vol=0.6)
    add('riser_03.wav', 'Riser Short', 'Riser', riser(0.8, 400, 4000, 0.5), vol=0.55)
    add('riser_noise_01.wav', 'Riser Noise Sweep', 'Riser', sweep_noise(1.6, True), vol=0.6)
    add('downlifter_01.wav', 'Downlifter Sine', 'Downlifter', downlifter(1.5), vol=0.65)
    add('downlifter_02.wav', 'Downlifter Deep', 'Downlifter', downlifter(2.0, 1500, 60), vol=0.65)
    add('downlifter_03.wav', 'Downlifter Fast', 'Downlifter', downlifter(0.6, 2000, 100), vol=0.6)
    add('impact_01.wav', 'Impact Boom', 'Impact', impact(1.5), vol=0.8)
    add('impact_02.wav', 'Impact Epic', 'Impact', lowpass(impact(2.0), 3000), vol=0.8)
    add('impact_short_01.wav', 'Impact Short', 'Impact', impact(0.5), vol=0.75)
    add('sweep_up_01.wav', 'Sweep Up', 'Riser', sweep_noise(0.9, True), vol=0.5)
    add('sweep_down_01.wav', 'Sweep Down', 'Downlifter', sweep_noise(0.9, False), vol=0.5)

# ============ VINYL / CLUB ATMOS FX (6) ============
def vinyl_crackle(dur=2.0, dens=0.02):
    n = seconds(dur)
    out = []
    for i in range(n):
        s = 0.0
        if random.random() < dens:
            s = noise() * random.uniform(0.2, 1.0)
        out.append(s)
    return highpass(out, 2000)

def hum(f=100, dur=1.0, amt=0.3):
    n = seconds(dur)
    out = []
    for i in range(n):
        s = math.sin(2*math.pi*f*i/SR) * 0.6 + math.sin(2*math.pi*f*2*i/SR) * 0.3 + math.sin(2*math.pi*f*3*i/SR) * 0.15
        out.append(s * amt)
    return lowpass(out, 500)

def club_noise(dur=1.5):
    n = seconds(dur)
    out = [noise() for _ in range(n)]
    out = lowpass(out, 300)
    a = int(0.3 * SR); r = int(0.3 * SR)
    res = []
    for i in range(n):
        e = 1.0
        if i < a: e = i / a
        if i > n - r: e = (n - i) / r
        res.append(out[i] * e * 0.7)
    return res

def gen_atmos():
    add('vinyl_crackle_01.wav', 'Vinyl Crackle', 'Vinyl / Club FX', vinyl_crackle(2.0, 0.015), vol=0.4)
    add('vinyl_crackle_02.wav', 'Vinyl Crackle Dense', 'Vinyl / Club FX', vinyl_crackle(2.0, 0.05), vol=0.4)
    add('vinyl_hiss_01.wav', 'Vinyl Hiss', 'Vinyl / Club FX', [noise() * 0.15 for _ in range(seconds(2.0))], vol=0.35)
    add('hum_50hz_01.wav', 'Mains Hum', 'Vinyl / Club FX', hum(50, 1.5, 0.5), vol=0.4)
    add('club_ambience_01.wav', 'Club Ambience', 'Vinyl / Club FX', club_noise(2.0), vol=0.4)
    add('club_sub_rumble_01.wav', 'Club Sub Rumble', 'Vinyl / Club FX', lowpass(club_noise(2.0), 120), vol=0.5)

# ============ DRUM LOOPS (4, one bar @ fixed BPM, musical use: layering) ============
def gen_loops():
    def place(buf, sample, step16, vol=1.0, start=0.0):
        b0 = int((start + step16 * 60 / 120 / 4) * SR)
        for i, s in enumerate(sample):
            if b0 + i < len(buf):
                buf[b0 + i] += s * vol
    k = kick(150, 40, 0.4, drive=1.5)
    sn = snare(200, 0.16, 2800, 0.45)
    hh = hihat(0.045, k=13)
    # one bar of 16 steps at 120bpm = 2s
    buf = [0.0] * seconds(2.0)
    for st in (0, 4, 8, 12): place(buf, k, st)
    for st in (4, 12): place(buf, sn, st)
    for st in range(0, 16, 2): place(buf, hh, st, 0.6)
    peak = max(abs(min(buf)), abs(max(buf))) or 1.0
    buf = [s / peak * 0.9 for s in buf]
    add('loop_hiphop_120.wav', 'Loop Hip-Hop 120', 'Drum Loops', buf, vol=0.9)
    # four-on-floor house
    buf2 = [0.0] * seconds(2.0)
    oh = hihat(0.3, metal=5500, k=6)
    for st in (0, 4, 8, 12): place(buf2, k, st)
    for st in (2, 6, 10, 14): place(buf2, oh, st, 0.5)
    for st in (4, 12): place(buf2, clap(), st, 0.7)
    peak = max(abs(min(buf2)), abs(max(buf2))) or 1.0
    buf2 = [s / peak * 0.9 for s in buf2]
    add('loop_house_120.wav', 'Loop House 120', 'Drum Loops', buf2, vol=0.9)
    # trap pattern
    buf3 = [0.0] * seconds(2.0)
    for st in (0, 6, 10): place(buf3, k, st)
    for st in (8,): place(buf3, snare(170, 0.25, 2000, 0.6, 5), st)
    for st in range(16): place(buf3, hh, st, 0.45)
    peak = max(abs(min(buf3)), abs(max(buf3))) or 1.0
    buf3 = [s / peak * 0.9 for s in buf3]
    add('loop_trap_120.wav', 'Loop Trap 120', 'Drum Loops', buf3, vol=0.9)
    # dnb-ish
    buf4 = [0.0] * seconds(2.0)
    for st in (0, 10): place(buf4, k, st)
    for st in (4, 12): place(buf4, sn, st)
    for st in range(0, 16): 
        if st % 3 == 0: place(buf4, hh, st, 0.5)
    peak = max(abs(min(buf4)), abs(max(buf4))) or 1.0
    buf4 = [s / peak * 0.9 for s in buf4]
    add('loop_dnb_120.wav', 'Loop Break 120', 'Drum Loops', buf4, vol=0.9)

def gen_extra():
    # Additional variations to round out the library
    add('kick_lo_tune_01.wav', 'Kick Low Tuned', 'Kick', kick(100, 34, 0.8, drive=1.3))
    add('kick_clicky_01.wav', 'Kick Clicky', 'Kick', kick(230, 60, 0.25, click=1.0, drive=2.4, curve=0.5))
    add('snare_woody_01.wav', 'Snare Woody', 'Snare', snare(140, 0.18, 900, 0.75, 6))
    add('snare_brush_01.wav', 'Snare Brush', 'Snare', lowpass(snare(180, 0.3, 700, 0.3, 3), 3000), vol=0.7)
    add('hat_closed_sizzle.wav', 'Hat Closed Sizzle', 'Closed Hat', hihat(0.06, metal=7000, k=7), vol=0.6)
    add('hat_open_short.wav', 'Hat Open Short', 'Open Hat', hihat(0.15, metal=6000, k=9), vol=0.65)
    add('808_c3.wav', '808 Round C3', '808 / Sub Bass', sub808(130.81, 0.8, drive=1.1), vol=0.85)
    add('sub_square_01.wav', 'Sub Square Deep', '808 / Sub Bass', apply_env(lowpass([
        (1.0 if math.sin(2*math.pi*40.0*i/SR) >= 0 else -1.0) for i in range(seconds(1.0))
    ], 90), 1.0, 3), vol=0.8)
    add('tom_low_01.wav', 'Tom Low', 'Percussion', tom(70, 0.55), vol=0.85)
    add('perc_wood_01.wav', 'Perc Wood Block', 'Percussion', band_noise(1100, 25, 0.05), vol=0.7)
    add('riser_vox_01.wav', 'Riser Vibrato', 'Riser', riser(1.8, 400, 2400, 0.0), vol=0.55)
    add('impact_soft_01.wav', 'Impact Soft', 'Impact', lowpass(impact(1.0), 1500), vol=0.75)

def main():
    os.makedirs(OUT, exist_ok=True)
    gen_kicks(); gen_snares(); gen_claps(); gen_hats(); gen_808(); gen_perc()
    gen_crash(); gen_fx(); gen_atmos(); gen_loops(); gen_extra()
    manifest = {
        'library': 'Soundscape Studio Pro Sample Library',
        'version': '1.0',
        'license': 'CC0 1.0 Universal',
        'author': 'Soundscape (procedurally synthesized in-house, no third-party content)',
        'sample_rate': SR,
        'samples': [
            {
                'file': entry['file'],
                'name': entry['name'],
                'category': entry['category'],
                'source': 'Procedural synthesis (sine sweep / filtered noise / FM, generated by scripts/generate_samples.py)',
                'author': 'Soundscape',
                'license': 'CC0',
            }
            for entry in LIBRARY
        ],
    }
    with open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8') as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
    print(f'OK: {len(LIBRARY)} samples written')

if __name__ == '__main__':
    main()
