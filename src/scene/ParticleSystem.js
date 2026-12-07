import * as THREE from 'three';

/**
 * ParticleSystem — Subtle background particles that respond to mood.
 *
 * Mood behaviors:
 *   romantic    → tiny warm-gray dots drifting slowly upward
 *   melancholic → thin vertical lines falling like rain
 *   energetic   → geometric shapes bursting outward on beat
 *   dramatic    → sparse dots rising slowly like embers
 *
 * All particles are small, gray/black on a white background.
 */

const PARTICLE_COUNT = {
  romantic: 60,
  melancholic: 80,
  energetic: 40,
  dramatic: 30,
};

const PARTICLE_COLOR = {
  romantic: 0xb0b0b0,    // warm gray
  melancholic: 0x999999,  // medium gray
  energetic: 0x333333,    // dark gray
  dramatic: 0x555555,     // charcoal
};

class ParticleSystem {
  /**
   * @param {THREE.Scene} scene
   */
  constructor(scene) {
    this.scene = scene;
    this._mood = 'romantic';
    this._group = new THREE.Group();
    this.scene.add(this._group);

    // Per-particle data for custom motion
    this._particleData = [];

    // Energetic burst pool
    this._bursts = [];

    // Build the initial particle set
    this._build(this._mood);
  }

  /**
   * Switch to a new mood. Rebuilds the particle pool.
   * @param {'romantic'|'melancholic'|'energetic'|'dramatic'} mood
   */
  setMood(mood) {
    if (mood === this._mood) return;
    this._mood = mood;
    this._clear();
    this._build(mood);
  }

  /**
   * Trigger a beat-synced burst (only meaningful in energetic mood).
   */
  triggerBeat() {
    if (this._mood !== 'energetic') return;
    this._spawnBurst();
  }

  /**
   * Called every frame.
   * @param {number} dt — deltaTime in seconds
   */
  update(dt) {
    switch (this._mood) {
      case 'romantic':
        this._updateRomantic(dt);
        break;
      case 'melancholic':
        this._updateMelancholic(dt);
        break;
      case 'energetic':
        this._updateEnergetic(dt);
        break;
      case 'dramatic':
        this._updateDramatic(dt);
        break;
    }
  }

  /** Remove all particles from the scene. */
  dispose() {
    this._clear();
    this.scene.remove(this._group);
  }

  // ── Builders ─────────────────────────────────────────────

  _clear() {
    while (this._group.children.length > 0) {
      const child = this._group.children[0];
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
      this._group.remove(child);
    }
    this._particleData = [];
    this._bursts = [];
  }

  _build(mood) {
    const count = PARTICLE_COUNT[mood] || 40;
    const color = PARTICLE_COLOR[mood] || 0x999999;

    switch (mood) {
      case 'romantic':
        this._buildDots(count, color, 0.03);
        break;
      case 'melancholic':
        this._buildRainLines(count, color);
        break;
      case 'energetic':
        // Energetic uses on-demand bursts; seed a few idle particles
        this._buildDots(Math.floor(count / 2), color, 0.02);
        break;
      case 'dramatic':
        this._buildDots(count, color, 0.04);
        break;
    }
  }

  _buildDots(count, color, size) {
    const geo = new THREE.CircleGeometry(size, 8);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.15 + Math.random() * 0.25,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 10,
        -1 - Math.random() * 3,
      );
      this._group.add(mesh);
      this._particleData.push({
        mesh,
        vx: (Math.random() - 0.5) * 0.1,
        vy: 0.05 + Math.random() * 0.15,
        baseOpacity: mat.opacity,
      });
    }
  }

  _buildRainLines(count, color) {
    for (let i = 0; i < count; i++) {
      const height = 0.15 + Math.random() * 0.3;
      const geo = new THREE.PlaneGeometry(0.005, height);
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.1 + Math.random() * 0.2,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(
        (Math.random() - 0.5) * 16,
        5 + Math.random() * 5,
        -1 - Math.random() * 3,
      );
      this._group.add(mesh);
      this._particleData.push({
        mesh,
        vy: -(0.8 + Math.random() * 1.2),
        baseOpacity: mat.opacity,
      });
    }
  }

  // ── Updaters ─────────────────────────────────────────────

  _updateRomantic(dt) {
    for (const p of this._particleData) {
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;

      // Gentle sway
      p.mesh.position.x += Math.sin(Date.now() * 0.0005 + p.mesh.position.y) * 0.002;

      // Wrap around when off-screen
      if (p.mesh.position.y > 6) {
        p.mesh.position.y = -6;
        p.mesh.position.x = (Math.random() - 0.5) * 16;
      }
    }
  }

  _updateMelancholic(dt) {
    for (const p of this._particleData) {
      p.mesh.position.y += p.vy * dt;

      // Reset when below view
      if (p.mesh.position.y < -6) {
        p.mesh.position.y = 6 + Math.random() * 3;
        p.mesh.position.x = (Math.random() - 0.5) * 16;
      }
    }
  }

  _updateEnergetic(dt) {
    // Ambient idle particles drift randomly
    for (const p of this._particleData) {
      p.mesh.position.x += (p.vx || 0) * dt;
      p.mesh.position.y += (p.vy || 0) * dt;
      if (Math.abs(p.mesh.position.x) > 9 || Math.abs(p.mesh.position.y) > 6) {
        p.mesh.position.set(
          (Math.random() - 0.5) * 6,
          (Math.random() - 0.5) * 4,
          -1 - Math.random() * 2,
        );
      }
    }

    // Update bursts
    for (let i = this._bursts.length - 1; i >= 0; i--) {
      const burst = this._bursts[i];
      burst.life -= dt;
      if (burst.life <= 0) {
        // Remove burst particles
        for (const bp of burst.particles) {
          if (bp.geometry) bp.geometry.dispose();
          if (bp.material) bp.material.dispose();
          this._group.remove(bp);
        }
        this._bursts.splice(i, 1);
        continue;
      }
      const progress = 1 - burst.life / burst.maxLife;
      for (let j = 0; j < burst.particles.length; j++) {
        const bp = burst.particles[j];
        const dir = burst.directions[j];
        const speed = burst.speed * (1 - progress * 0.5);
        bp.position.x += dir.x * speed * dt;
        bp.position.y += dir.y * speed * dt;
        bp.material.opacity = (1 - progress) * 0.4;
        bp.scale.setScalar(1 + progress * 0.5);
      }
    }
  }

  _updateDramatic(dt) {
    for (const p of this._particleData) {
      // Slow upward rise like embers
      p.mesh.position.y += p.vy * 0.3 * dt;
      // Very slight horizontal wander
      p.mesh.position.x += Math.sin(Date.now() * 0.0003 + p.mesh.id) * 0.001;

      // Flicker opacity
      p.mesh.material.opacity =
        p.baseOpacity * (0.6 + 0.4 * Math.sin(Date.now() * 0.002 + p.mesh.id * 7));

      if (p.mesh.position.y > 7) {
        p.mesh.position.y = -7;
        p.mesh.position.x = (Math.random() - 0.5) * 14;
      }
    }
  }

  // ── Burst (energetic) ────────────────────────────────────

  _spawnBurst() {
    const count = 12 + Math.floor(Math.random() * 8);
    const geo = new THREE.CircleGeometry(0.025, 6); // hexagonal feel
    const particles = [];
    const directions = [];

    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: PARTICLE_COLOR.energetic,
        transparent: true,
        opacity: 0.4,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 1,
        -0.5,
      );
      this._group.add(mesh);
      particles.push(mesh);

      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      directions.push({
        x: Math.cos(angle),
        y: Math.sin(angle),
      });
    }

    this._bursts.push({
      particles,
      directions,
      speed: 4 + Math.random() * 3,
      life: 0.6,
      maxLife: 0.6,
    });
  }
}

export default ParticleSystem;
