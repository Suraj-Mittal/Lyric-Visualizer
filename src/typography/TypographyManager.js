import * as THREE from 'three';
import gsap from 'gsap';

/**
 * TypographyManager — 3D lyric renderer.
 *
 * Each lyric line is a small cluster of canvas-textured planes placed in 3D
 * space. The camera gently pans and changes angle per lyric mood so the scene
 * feels like a COTODAMA-style typography chamber rather than layered DOM text.
 */

const MOOD_TEMPLATE = {
  romantic: 'A',
  melancholic: 'A',
  dramatic: 'B',
  energetic: 'C',
};

const LINE_LAYOUTS = {
  romantic: [
    { x: -1.8, y: 0.6, z: 0.2, ry: -0.15, rx: 0.02 },
    { x: 1.5, y: 0.15, z: -1.0, ry: 0.14, rx: -0.02 },
    { x: -0.8, y: -0.65, z: -2.0, ry: -0.05, rx: 0.03 },
  ],
  melancholic: [
    { x: -1.4, y: 0.85, z: -0.2, ry: -0.12, rx: 0.05 },
    { x: 1.7, y: 0.05, z: -1.4, ry: 0.18, rx: -0.04 },
    { x: 0.1, y: -0.75, z: -2.5, ry: 0.02, rx: 0.04 },
  ],
  dramatic: [
    { x: -2.1, y: 0.4, z: 0.35, ry: -0.28, rx: 0.05 },
    { x: 1.9, y: -0.15, z: -1.1, ry: 0.22, rx: -0.06 },
    { x: -0.15, y: -0.95, z: -2.2, ry: 0.06, rx: 0.04 },
  ],
  energetic: [
    { x: -1.9, y: 0.95, z: 0.3, ry: -0.42, rx: -0.06 },
    { x: 2.25, y: 0.2, z: -1.2, ry: 0.35, rx: 0.05 },
    { x: -0.65, y: -0.95, z: -2.4, ry: -0.2, rx: 0.06 },
  ],
};

const CAMERA_PRESETS = {
  romantic: { x: 0.18, y: 0.12, z: 10.4, lx: 0.0, ly: 0.05, lz: -0.8 },
  melancholic: { x: -0.6, y: 0.82, z: 11.1, lx: 0.0, ly: -0.18, lz: -1.7 },
  dramatic: { x: 0.95, y: 0.35, z: 10.0, lx: 0.0, ly: 0.04, lz: -1.1 },
  energetic: { x: 0.3, y: -0.35, z: 9.2, lx: 0.0, ly: -0.08, lz: -1.2 },
};

const STAGE_SCALE = 2.2;
const STAGE_ROW_DEPTH = 3.0;
const STAGE_ROW_X = 2.4;
const CAMERA_FOLLOW_STRENGTH = 2.25;
const FOCUS_FOLLOW_STRENGTH = 1.6;
const MIN_SENTENCE_SPACING = 3.45;
const PATH_DIRECTIONS = [
  new THREE.Vector3(1, 0.12, -0.75),
  new THREE.Vector3(0.75, -0.08, -1),
  new THREE.Vector3(-0.9, 0.06, -0.9),
  new THREE.Vector3(-0.65, -0.1, -1),
  new THREE.Vector3(0.55, 0.14, -1.05),
  new THREE.Vector3(-1, 0.04, -0.7),
];

class TypographyManager {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;

    this._group = new THREE.Group();
    this.scene.add(this._group);

    this._currentLine = null;
    this._currentMood = 'romantic';
    this._lineIndex = 0;
    this._time = 0;
    this._autoHideTimer = null;
    this._lineShownAt = 0;
    this._currentLineDuration = 0;
    this._lastLayout = null;
    this._pathIndex = 0;

    this._cameraTarget = camera.position.clone();
    this._cameraLookAt = new THREE.Vector3(0, 0, 0);
    this._focusPoint = new THREE.Vector3(0, 0, 0);
    this._focusTarget = new THREE.Vector3(0, 0, 0);
    this._travelDirection = new THREE.Vector3(0.2, 0, -1).normalize();
    this._holdMotion = {
      lateralStart: -0.55,
      lateralEnd: 0.55,
      verticalStart: 0,
      verticalEnd: 0,
      driftBoost: 0,
    };
    this._lineDistanceOffset = 0;

    this._canvas = document.createElement('canvas');
    this._ctx = this._canvas.getContext('2d');
  }

  showLine(text, mood, duration) {
    this._currentMood = mood;
    const template = MOOD_TEMPLATE[mood] || 'A';
    const visibleFor = Math.min(Math.max(duration * 1.75, 4.0), 12.0);

    clearTimeout(this._autoHideTimer);

    if (this._currentLine) {
      this._exitLine(this._currentLine, template);
      this._currentLine = null;
    }

    this._lineDistanceOffset = this._computeSentenceDistanceOffset(text);

    const line = this._createLine(text, mood, template);
    this._group.add(line.group);
    this._currentLine = line;
    this._lineIndex += 1;
    this._lineShownAt = this._time;
    this._currentLineDuration = visibleFor;

    this._enterLine(line, template, duration);
    this._setCameraTarget(mood, line.group.position, template);
    this._configureHoldMotion(line.group.position, template);
    this._lastLayout = line.group.position.clone();

    this._autoHideTimer = setTimeout(() => {
      if (this._currentLine === line) {
        this._exitLine(line, template);
        this._currentLine = null;
      }
    }, Math.round(visibleFor * 1000));
  }

  showPreviousLine(_text) {
    // The 3D layout carries its own depth and ghosting.
  }

  clear() {
    clearTimeout(this._autoHideTimer);
    this._autoHideTimer = null;

    while (this._group.children.length > 0) {
      const child = this._group.children[0];
      this._disposeGroup(child);
      this._group.remove(child);
    }

    this._currentLine = null;
    this._lineIndex = 0;
    this._lastLayout = null;
    this._pathIndex = 0;
    this._focusPoint.set(0, 0, 0);
    this._focusTarget.set(0, 0, 0);
    this._travelDirection.set(0.2, 0, -1).normalize();
    this._holdMotion = {
      lateralStart: -0.55,
      lateralEnd: 0.55,
      verticalStart: 0,
      verticalEnd: 0,
      driftBoost: 0,
    };
    this._lineDistanceOffset = 0;
  }

  update(dt) {
    this._time += dt;

    if (this._currentLine) {
      const focusLerp = 1 - Math.exp(-dt * FOCUS_FOLLOW_STRENGTH);
      this._focusPoint.lerp(this._focusTarget, focusLerp);

      const up = new THREE.Vector3(0, 1, 0);
      const side = new THREE.Vector3().crossVectors(this._travelDirection, up).normalize();
      const moodBias = this._currentMood === 'energetic' ? 0.85 : this._currentMood === 'dramatic' ? 0.68 : 0.54;
      const age = Math.max(0, this._time - this._lineShownAt);
      const phase = Math.min(1, age / Math.max(0.001, this._currentLineDuration));
      const holdPhase = this._easeInOutCubic(phase);

      // Visible cinematic crawl while the line is active.
      const slowForward = Math.min(1.6, age * (0.35 + this._holdMotion.driftBoost));
      const lateralSweep = THREE.MathUtils.lerp(this._holdMotion.lateralStart, this._holdMotion.lateralEnd, holdPhase);
      const verticalSweep = THREE.MathUtils.lerp(this._holdMotion.verticalStart, this._holdMotion.verticalEnd, holdPhase);
      const moodPush = this._currentMood === 'energetic' ? 0.22 : this._currentMood === 'dramatic' ? 0.14 : 0.08;

      const followTarget = new THREE.Vector3(
        this._focusPoint.x - this._travelDirection.x * (2.0 + slowForward) + side.x * (moodBias + lateralSweep + moodPush),
        this._focusPoint.y + 0.68 + verticalSweep,
        this._focusPoint.z - this._travelDirection.z * (2.0 + slowForward) + side.z * (moodBias + lateralSweep + moodPush) + 6.0 + this._lineDistanceOffset,
      );
      const followAmount = 1 - Math.exp(-dt * CAMERA_FOLLOW_STRENGTH);

      this.camera.position.lerp(followTarget, followAmount);
      this._cameraLookAt.lerp(this._focusPoint, followAmount);
    }

    // Keep the camera gently breathing while the current lyric is visible.
    if (this._currentLine) {
      const age = Math.max(0, this._time - this._lineShownAt);
      const phase = Math.min(1, age / Math.max(0.001, this._currentLineDuration));
      const drift = this._currentMood === 'energetic' ? 0.08 : this._currentMood === 'dramatic' ? 0.06 : 0.05;
      const focus = this._focusPoint;

      this._cameraLookAt.x = focus.x + Math.sin(this._time * 0.28) * drift * 0.16;
      this._cameraLookAt.y = focus.y + Math.cos(this._time * 0.23) * drift * 0.11;
      this._cameraLookAt.z = focus.z - phase * 0.22;

      this.camera.lookAt(this._cameraLookAt.x, this._cameraLookAt.y, this._cameraLookAt.z);
    }
  }

  _setCameraTarget(mood, anchor, template) {
    const last = this._lastLayout || anchor;
    const travel = new THREE.Vector3(anchor.x - last.x, anchor.y - last.y, anchor.z - last.z);
    if (travel.lengthSq() < 0.0001) {
      travel.set(0.3, 0, -1);
    }
    travel.normalize();
    this._travelDirection.copy(travel);
    this._focusTarget.set(anchor.x, anchor.y, anchor.z);

    if (this._lineIndex === 1) {
      this._focusPoint.copy(this._focusTarget);
    }

    const preset = CAMERA_PRESETS[mood] || CAMERA_PRESETS.romantic;
    const side = new THREE.Vector3().crossVectors(travel, new THREE.Vector3(0, 1, 0)).normalize();

    // Seed a stable target near the new path direction; update() will smooth-chase this.
    this._cameraTarget.set(
      anchor.x - travel.x * 1.75 + side.x * (template === 'C' ? 0.65 : 0.48) + preset.x * 0.12,
      anchor.y + (template === 'C' ? 0.82 : 0.68) + preset.y * 0.12,
      anchor.z - travel.z * 1.2 + side.z * (template === 'C' ? 0.65 : 0.48) + 6.0 + this._lineDistanceOffset,
    );
  }

  _configureHoldMotion(anchor, template) {
    const side = new THREE.Vector3().crossVectors(this._travelDirection, new THREE.Vector3(0, 1, 0)).normalize();
    const fromFocus = this.camera.position.clone().sub(anchor);
    const sideDot = fromFocus.dot(side);
    const sideSign = sideDot >= 0 ? 1 : -1;

    // If camera starts on the right, pan right->left. If it starts on left, pan left->right.
    const lateralAmp = template === 'C' ? 1.15 : template === 'B' ? 0.95 : 0.78;
    const lateralStart = sideSign * lateralAmp;
    const lateralEnd = -sideSign * lateralAmp;

    // Randomly introduce top->bottom or bottom->top sweeps.
    const doVerticalSweep = Math.random() < 0.45;
    let verticalStart = 0;
    let verticalEnd = 0;
    if (doVerticalSweep) {
      const verticalSign = this.camera.position.y >= anchor.y ? 1 : -1;
      const verticalAmp = template === 'C' ? 0.55 : 0.4;
      verticalStart = verticalSign * verticalAmp;
      verticalEnd = -verticalSign * verticalAmp;
    }

    this._holdMotion = {
      lateralStart,
      lateralEnd,
      verticalStart,
      verticalEnd,
      driftBoost: doVerticalSweep ? 0.08 : 0,
    };
  }

  _enterLine(line, template, duration) {
    const { group, chunks } = line;
    const entryTime = Math.min(duration * 0.38, template === 'C' ? 1.0 : 1.65);

    group.scale.setScalar(0.72);
    group.rotation.y = template === 'C' ? -0.3 : template === 'B' ? 0.16 : -0.08;

    gsap.to(group.scale, {
      x: 1,
      y: 1,
      z: 1,
      duration: entryTime,
      ease: 'power3.out',
    });
    gsap.to(group.rotation, {
      x: 0,
      y: 0,
      duration: entryTime,
      ease: template === 'C' ? 'power4.out' : 'power2.out',
    });

    chunks.forEach((mesh, index) => {
      const delay = index * Math.max(0.06, entryTime / Math.max(chunks.length * 2.5, 3));
      gsap.fromTo(mesh.position, {
        x: mesh.position.x + (template === 'C' ? -0.65 : 0.22),
        y: mesh.position.y + 0.18,
        z: mesh.position.z + 0.55,
      }, {
        x: mesh.position.x,
        y: mesh.position.y,
        z: mesh.position.z,
        duration: entryTime,
        delay,
        ease: template === 'C' ? 'power4.out' : 'power2.out',
      });
      gsap.fromTo(mesh.material, { opacity: 0 }, { opacity: 1, duration: entryTime * 0.8, delay, ease: 'power2.out' });
    });
  }

  _exitLine(line, template) {
    if (!line) return;

    const { group, chunks } = line;
    const duration = template === 'C' ? 0.65 : 0.95;

    gsap.to(group.position, {
      x: group.position.x + (template === 'C' ? -1.4 : -1.0),
      y: group.position.y + (template === 'C' ? 0.85 : 0.48),
      z: group.position.z - 2.0,
      duration,
      ease: 'power2.in',
    });
    gsap.to(group.rotation, {
      y: group.rotation.y + (template === 'C' ? 0.7 : 0.34),
      duration,
      ease: 'power2.in',
    });
    chunks.forEach((mesh) => {
      gsap.to(mesh.material, { opacity: 0, duration, ease: 'power1.in' });
    });

    setTimeout(() => this._disposeGroup(group), Math.round(duration * 1000) + 20);
  }

  _createLine(text, mood, template) {
    const group = new THREE.Group();
    const layout = this._nextLayout(mood);
    const chunks = this._buildChunks(text);
    const meshes = [];
    const widths = [];
    const cleanedLine = this._sanitizeDisplayText(text || '');
    const wordCount = cleanedLine ? cleanedLine.split(' ').filter(Boolean).length : 0;
    const longFactor = Math.max(0, Math.min(1, Math.max((cleanedLine.length - 42) / 70, (wordCount - 10) / 14)));
    const tiltDamping = 1 - (longFactor * 0.55);

    group.position.set(layout.x, layout.y, layout.z);
    group.rotation.y = (layout.ry || 0) * tiltDamping;
    group.rotation.x = (layout.rx || 0) * tiltDamping;

    const gap = chunks.length > 1 ? (template === 'C' ? 0.6 : 0.75) : 0;

    let totalWidth = 0;

    chunks.forEach((chunk, index) => {
      const displayChunk = this._sanitizeDisplayText(chunk);
      const mesh = this._createTextMesh(displayChunk, template, index === 0 && chunks.length === 1 ? 'solo' : 'chunk');
      mesh.rotation.y = ((index - (chunks.length - 1) / 2) * 0.05) * tiltDamping;
      group.add(mesh);
      meshes.push(mesh);
      widths.push(mesh.userData.planeWidth || 0);
      totalWidth += mesh.userData.planeWidth || 0;
      if (index < chunks.length - 1) {
        totalWidth += gap;
      }
    });

    let cursor = -totalWidth / 2;
    meshes.forEach((mesh, index) => {
      const width = widths[index] || 0;
      mesh.position.x = cursor + width / 2;
      mesh.position.z = -(index * 0.28);
      cursor += width + gap;
    });

    return { group, chunks: meshes };
  }

  _nextLayout(mood) {
    const layouts = LINE_LAYOUTS[mood] || LINE_LAYOUTS.romantic;
    const base = layouts[0];

    if (!this._lastLayout) {
      return {
        x: base.x * STAGE_SCALE,
        y: base.y * STAGE_SCALE,
        z: base.z * STAGE_SCALE,
        ry: base.ry || 0,
        rx: base.rx || 0,
      };
    }

    const moodStep = mood === 'energetic'
      ? 3.8
      : mood === 'dramatic'
        ? 3.4
        : mood === 'melancholic'
          ? 3.1
          : 3.25;

    let direction = PATH_DIRECTIONS[this._pathIndex % PATH_DIRECTIONS.length].clone().normalize();
    this._pathIndex += 1;

    let candidate = new THREE.Vector3(
      this._lastLayout.x + direction.x * moodStep,
      this._lastLayout.y + direction.y * (moodStep * 0.55),
      this._lastLayout.z + direction.z * (moodStep * 0.95),
    );

    // Keep each new sentence just outside the active viewport, then let the camera chase it.
    if (!this._isOutOfView(candidate)) {
      candidate = candidate.add(direction.multiplyScalar(1.6));
    }

    let clamped = new THREE.Vector3(
      Math.max(-6.0, Math.min(6.0, candidate.x)),
      Math.max(-2.6, Math.min(2.6, candidate.y)),
      Math.max(-12.0, Math.min(2.2, candidate.z)),
    );

    // Near corridor edges, clamping can compress spacing. Retry with alternate
    // directions to preserve a consistent visual distance between lines.
    let tries = 0;
    while (clamped.distanceTo(this._lastLayout) < MIN_SENTENCE_SPACING && tries < PATH_DIRECTIONS.length) {
      const alt = PATH_DIRECTIONS[(this._pathIndex + tries) % PATH_DIRECTIONS.length].clone().normalize();
      let altCandidate = this._lastLayout.clone().add(alt.multiplyScalar(MIN_SENTENCE_SPACING * 1.08));
      if (!this._isOutOfView(altCandidate)) {
        altCandidate = altCandidate.add(alt.multiplyScalar(1.25));
      }

      clamped.set(
        Math.max(-6.0, Math.min(6.0, altCandidate.x)),
        Math.max(-2.6, Math.min(2.6, altCandidate.y)),
        Math.max(-12.0, Math.min(2.2, altCandidate.z)),
      );
      tries += 1;
    }

    return {
      x: clamped.x,
      y: clamped.y,
      z: clamped.z,
      ry: (base.ry || 0) + Math.sin(this._lineIndex * 0.3) * 0.04,
      rx: (base.rx || 0) + Math.cos(this._lineIndex * 0.3) * 0.02,
    };
  }

  _isOutOfView(position) {
    const projected = position.clone().project(this.camera);
    const outsideX = Math.abs(projected.x) > 1.08;
    const outsideY = Math.abs(projected.y) > 1.08;
    const outsideNearFar = projected.z < -1 || projected.z > 1;
    return outsideX || outsideY || outsideNearFar;
  }

  _buildChunks(text) {
    const cleaned = (text || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return [''];

    // Render each lyric line as one sentence block; avoid phrase splitting.
    return [cleaned];
  }

  _sanitizeDisplayText(text) {
    // Commas create excessive visual pauses in this spaced 3D layout.
    return (text || '').replace(/[\u002C\u060C]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  _computeSentenceDistanceOffset(text) {
    const cleaned = this._sanitizeDisplayText(text || '');
    const words = cleaned ? cleaned.split(' ').filter(Boolean).length : 0;
    const chars = cleaned.length;

    // Short lines stay close; longer lines get pushed further for legibility.
    const wordFactor = Math.max(0, Math.min(1, (words - 6) / 10));
    const charFactor = Math.max(0, Math.min(1, (chars - 26) / 44));
    const factor = Math.max(wordFactor, charFactor);
    const eased = Math.pow(factor, 0.88);

    return THREE.MathUtils.lerp(0.0, 2.85, eased);
  }

  _createTextMesh(text, template, kind) {
    const canvas = this._canvas;
    const ctx = this._ctx;
    const fontWeight = kind === 'solo' ? 900 : 800;
    const baseSize = kind === 'solo' ? 88 : 72;
    const length = (text || '').trim().length;
    const fontSize = Math.max(44, baseSize * (length > 44 ? 0.82 : length > 24 ? 0.92 : 1));
    const padding = Math.max(40, Math.round(fontSize * 0.85));

    ctx.font = `${fontWeight} ${fontSize}px Inter, -apple-system, sans-serif`;
    const baseSpace = Math.max(6, ctx.measureText(' ').width);
    const wordGapPx = kind === 'solo' ? baseSpace * 1.65 : baseSpace * 1.45;

    const words = (text || '').split(' ').filter(Boolean);
    const measuredWords = words.map((w) => ({ word: w, width: ctx.measureText(w).width }));
    const textWidth = measuredWords.length > 0
      ? measuredWords.reduce((sum, item) => sum + item.width, 0) + (measuredWords.length - 1) * wordGapPx
      : ctx.measureText(text).width;

    const width = Math.ceil(textWidth + padding * 2);
    const height = Math.ceil(fontSize * 1.5 + padding * 2);

    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.font = `${fontWeight} ${fontSize}px Inter, -apple-system, sans-serif`;
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (measuredWords.length > 0) {
      let x = padding;
      for (const item of measuredWords) {
        ctx.fillText(item.word, x, height / 2);
        x += item.width + wordGapPx;
      }
    } else {
      ctx.fillText(text, padding, height / 2);
    }

    const textureCanvas = document.createElement('canvas');
    textureCanvas.width = width;
    textureCanvas.height = height;
    textureCanvas.getContext('2d').drawImage(canvas, 0, 0);

    const texture = new THREE.CanvasTexture(textureCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;

    const aspect = width / height;
    const planeHeight = kind === 'solo' ? 1.65 : 1.22;
    const planeWidth = planeHeight * aspect;

    const geometry = new THREE.PlaneGeometry(planeWidth, planeHeight);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.planeWidth = planeWidth;
    mesh.userData.planeHeight = planeHeight;
    mesh.userData._textureCanvas = textureCanvas;
    return mesh;
  }

  _disposeGroup(group) {
    if (!group) return;
    group.traverse((child) => {
      if (child.isMesh) {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (child.material.map) child.material.map.dispose();
          child.material.dispose();
        }
      }
    });
    if (group.parent) {
      group.parent.remove(group);
    }
  }

  _easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
}

export { TypographyManager };
export default TypographyManager;
