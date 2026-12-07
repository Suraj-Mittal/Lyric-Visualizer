import * as THREE from 'three';

/**
 * MoodBackground - 3D sphere particle field.
 *
 * Uses an InstancedMesh of spheres so particles live in true 3D space and
 * move smoothly without 2D overlay artifacts.
 */

const MOOD_CONFIG = {
  romantic: {
    count: 180,
    spreadX: 16,
    spreadY: 9,
    spreadZ: 16,
    radiusMin: 0.03,
    radiusMax: 0.1,
    drift: 0.23,
    pulse: 0.14,
  },
  melancholic: {
    count: 150,
    spreadX: 18,
    spreadY: 11,
    spreadZ: 20,
    radiusMin: 0.03,
    radiusMax: 0.09,
    drift: 0.18,
    pulse: 0.1,
  },
  energetic: {
    count: 230,
    spreadX: 21,
    spreadY: 12,
    spreadZ: 22,
    radiusMin: 0.025,
    radiusMax: 0.085,
    drift: 0.35,
    pulse: 0.24,
  },
  dramatic: {
    count: 170,
    spreadX: 19,
    spreadY: 10,
    spreadZ: 19,
    radiusMin: 0.035,
    radiusMax: 0.11,
    drift: 0.26,
    pulse: 0.18,
  },
};

class MoodBackground {
  constructor(scene) {
    this._scene = scene;
    this._mood = 'romantic';
    this._beat = 0;
    this._time = 0;

    this._mesh = null;
    this._geometry = null;
    this._material = null;
    this._moodCfg = MOOD_CONFIG.romantic;
    this._targetCfg = MOOD_CONFIG.romantic;
    this._activeCount = MOOD_CONFIG.romantic.count;

    this._current = {
      spreadX: MOOD_CONFIG.romantic.spreadX,
      spreadY: MOOD_CONFIG.romantic.spreadY,
      spreadZ: MOOD_CONFIG.romantic.spreadZ,
      drift: MOOD_CONFIG.romantic.drift,
      pulse: MOOD_CONFIG.romantic.pulse,
      radiusMin: MOOD_CONFIG.romantic.radiusMin,
      radiusMax: MOOD_CONFIG.romantic.radiusMax,
    };

    this._positions = null;
    this._velocities = null;
    this._phases = null;
    this._scales = null;
    this._baseLuma = null;
    this._bands = null; // 0 = low/bass-reactive heartbeat, 1 = high/glow

    this._lowBeatPulse = 0;
    this._highBeatPulse = 0;

    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();

    this._build();
  }

  setMood(mood) {
    if (mood === this._mood) return;
    this._mood = mood;
    this._targetCfg = MOOD_CONFIG[mood] || MOOD_CONFIG.romantic;
  }

  triggerBeat() {
    this._beat = 1;
  }

  update(dt, frequencyData) {
    if (!this._mesh) return;

    this._time += dt;
    this._beat = Math.max(0, this._beat - dt * 3.5);

    const blend = 1 - Math.exp(-dt * 1.2);
    this._activeCount += (this._targetCfg.count - this._activeCount) * blend;
    this._current.spreadX += (this._targetCfg.spreadX - this._current.spreadX) * blend;
    this._current.spreadY += (this._targetCfg.spreadY - this._current.spreadY) * blend;
    this._current.spreadZ += (this._targetCfg.spreadZ - this._current.spreadZ) * blend;
    this._current.drift += (this._targetCfg.drift - this._current.drift) * blend;
    this._current.pulse += (this._targetCfg.pulse - this._current.pulse) * blend;
    this._current.radiusMin += (this._targetCfg.radiusMin - this._current.radiusMin) * blend;
    this._current.radiusMax += (this._targetCfg.radiusMax - this._current.radiusMax) * blend;

    const low = this._bandEnergy(frequencyData, 0, 12);
    const high = this._bandEnergy(frequencyData, 36, 120);
    const bass = low;

    // Persistent beat envelopes for low/high instrumentation pulses.
    this._lowBeatPulse = Math.max(this._lowBeatPulse * Math.exp(-dt * 4.8), Math.max(0, (low - 0.2) * 1.6));
    this._highBeatPulse = Math.max(this._highBeatPulse * Math.exp(-dt * 8.5), Math.max(0, (high - 0.15) * 2.2));

    const intensity = Math.max(this._beat, bass * this._current.pulse);
    const activeCount = Math.round(this._activeCount);

    for (let i = 0; i < this._positions.length; i += 1) {
      const p = this._positions[i];
      const v = this._velocities[i];
      const drift = this._current.drift * (1 + intensity * 1.5);

      const spreadX = this._current.spreadX;
      const spreadY = this._current.spreadY;
      const spreadZ = this._current.spreadZ;

      p.x += v.x * dt * drift;
      p.y += v.y * dt * drift;
      p.z += v.z * dt * drift * 0.85;

      if (p.x < -spreadX || p.x > spreadX) {
        v.x *= -1;
        p.x = Math.max(-spreadX, Math.min(spreadX, p.x));
      }
      if (p.y < -spreadY || p.y > spreadY) {
        v.y *= -1;
        p.y = Math.max(-spreadY, Math.min(spreadY, p.y));
      }
      if (p.z < -spreadZ || p.z > spreadZ) {
        v.z *= -1;
        p.z = Math.max(-spreadZ, Math.min(spreadZ, p.z));
      }

      const wave = 0.55 + 0.45 * Math.sin(this._time * (0.85 + this._phases[i]) + this._phases[i] * 5);
      const baseScale = this._scales[i];
      const targetScale = this._current.radiusMin + (this._current.radiusMax - this._current.radiusMin) * (i / this._scales.length);
      this._scales[i] += (targetScale - this._scales[i]) * blend;
      const visible = i < activeCount ? 1 : 0;

      const band = this._bands[i];
      let bandScale = 1;
      let glowBoost = 0;

      if (band === 0) {
        // Low-band "heartbeat" motion: stronger pulse in scale, modest glow.
        const beatWave = 0.6 + 0.4 * Math.sin(this._time * 12 + this._phases[i] * 6);
        bandScale = 1 + this._lowBeatPulse * 0.45 * beatWave;
        glowBoost = this._lowBeatPulse * 0.08;
      } else {
        // High-band particles react with visible glow bursts.
        const flicker = 0.65 + 0.35 * Math.sin(this._time * 18 + this._phases[i] * 9);
        bandScale = 1 + this._highBeatPulse * 0.14;
        glowBoost = this._highBeatPulse * 0.28 * flicker;
      }

      const scale = (baseScale * (1 + intensity * 0.35 + wave * 0.12) * bandScale) * visible;

      this._dummy.position.set(p.x, p.y, p.z);
      this._dummy.scale.setScalar(scale);
      this._dummy.updateMatrix();
      this._mesh.setMatrixAt(i, this._dummy.matrix);

      const luma = Math.min(0.72, this._baseLuma[i] + wave * 0.1 + intensity * 0.18 + glowBoost);
      this._color.setRGB(luma, luma, luma);
      this._mesh.setColorAt(i, this._color);
    }

    this._mesh.instanceMatrix.needsUpdate = true;
    if (this._mesh.instanceColor) {
      this._mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    this._clear();
  }

  _build() {
    const counts = Object.values(MOOD_CONFIG).map((cfg) => cfg.count);
    const maxCount = Math.max(...counts);

    this._positions = new Array(maxCount);
    this._velocities = new Array(maxCount);
    this._phases = new Float32Array(maxCount);
    this._scales = new Float32Array(maxCount);
    this._baseLuma = new Float32Array(maxCount);
    this._bands = new Uint8Array(maxCount);

    this._geometry = new THREE.SphereGeometry(1, 12, 12);
    this._material = new THREE.MeshBasicMaterial({
      color: 0x111111,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      fog: false,
      vertexColors: true,
    });

    this._mesh = new THREE.InstancedMesh(this._geometry, this._material, maxCount);
    this._mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._mesh.renderOrder = -8;

    for (let i = 0; i < maxCount; i += 1) {
      const p = new THREE.Vector3(
        (Math.random() - 0.5) * this._current.spreadX * 2,
        (Math.random() - 0.5) * this._current.spreadY * 2,
        (Math.random() - 0.5) * this._current.spreadZ * 2,
      );
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 0.45,
        (Math.random() - 0.5) * 0.35,
        (Math.random() - 0.5) * 0.22,
      );

      this._positions[i] = p;
      this._velocities[i] = v;
      this._phases[i] = Math.random() * Math.PI * 2;
      this._bands[i] = Math.random() < 0.56 ? 0 : 1;
      this._scales[i] = this._current.radiusMin + Math.random() * (this._current.radiusMax - this._current.radiusMin);
      this._baseLuma[i] = 0.06 + Math.random() * 0.06;

      this._dummy.position.copy(p);
      this._dummy.scale.setScalar(this._scales[i]);
      this._dummy.updateMatrix();
      this._mesh.setMatrixAt(i, this._dummy.matrix);

      const luma = this._baseLuma[i];
      this._color.setRGB(luma, luma, luma);
      this._mesh.setColorAt(i, this._color);
    }

    this._scene.add(this._mesh);
  }

  _clear() {
    if (this._mesh && this._mesh.parent) {
      this._mesh.parent.remove(this._mesh);
    }

    if (this._geometry) this._geometry.dispose();
    if (this._material) this._material.dispose();

    this._mesh = null;
    this._geometry = null;
    this._material = null;
    this._moodCfg = null;
    this._positions = null;
    this._velocities = null;
    this._phases = null;
    this._scales = null;
    this._baseLuma = null;
    this._bands = null;
    this._lowBeatPulse = 0;
    this._highBeatPulse = 0;
  }

  _bandEnergy(frequencyData, start, end) {
    if (!frequencyData || frequencyData.length === 0) return 0;

    const hi = Math.min(end, frequencyData.length);
    const lo = Math.max(0, Math.min(start, hi - 1));
    if (hi <= lo) return 0;

    let sum = 0;
    let count = 0;
    for (let i = lo; i < hi; i += 1) {
      sum += frequencyData[i];
      count += 1;
    }
    return count > 0 ? (sum / count) / 255 : 0;
  }
}

export { MoodBackground };
export default MoodBackground;
