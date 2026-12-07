import * as THREE from 'three';

/**
 * SceneManager — Initializes and manages the core Three.js scene.
 *
 * White background, perspective camera, subtle directional + ambient light,
 * automatic resize handling, and a requestAnimationFrame render loop.
 */
class SceneManager {
  constructor() {
    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xffffff);
    this.scene.fog = new THREE.Fog(0xffffff, 18, 60);

    // Camera
    const aspect = window.innerWidth / window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(50, aspect, 0.1, 1000);
    this.camera.position.set(0.35, 0.12, 10.8);
    this.camera.lookAt(0, 0, 0);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Lighting — subtle, for 3D text depth perception
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    this.scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.4);
    directionalLight.position.set(5, 10, 7);
    this.scene.add(directionalLight);

    // Clock for deltaTime
    this.clock = new THREE.Clock();

    // Per-frame callbacks
    this._updateCallbacks = [];

    // Resize handling
    this._onResize = this._handleResize.bind(this);
    window.addEventListener('resize', this._onResize);

    // State
    this._running = false;
    this._animFrameId = null;
  }

  /**
   * Mount the renderer's canvas into the DOM.
   * @param {HTMLElement} container — the element to append the canvas to
   */
  mount(container) {
    container.appendChild(this.renderer.domElement);
    // Match container size on mount
    this._handleResize();
  }

  /**
   * Register a callback to be invoked every frame.
   * @param {(deltaTime: number) => void} fn
   */
  onUpdate(fn) {
    this._updateCallbacks.push(fn);
  }

  /**
   * Remove a previously registered update callback.
   * @param {(deltaTime: number) => void} fn
   */
  offUpdate(fn) {
    this._updateCallbacks = this._updateCallbacks.filter((cb) => cb !== fn);
  }

  /** Start the render loop. */
  start() {
    if (this._running) return;
    this._running = true;
    this.clock.start();
    this._loop();
  }

  /** Stop the render loop. */
  stop() {
    this._running = false;
    if (this._animFrameId !== null) {
      cancelAnimationFrame(this._animFrameId);
      this._animFrameId = null;
    }
  }

  /** Dispose renderer and detach listeners. */
  dispose() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }

  // ── Private ──────────────────────────────────────────────

  _loop() {
    if (!this._running) return;
    this._animFrameId = requestAnimationFrame(() => this._loop());

    const delta = this.clock.getDelta();

    // Invoke all update callbacks
    for (const cb of this._updateCallbacks) {
      cb(delta);
    }

    this.renderer.render(this.scene, this.camera);
  }

  _handleResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }
}

export default SceneManager;
