import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import worldData from 'world-atlas/countries-110m.json';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  GlobalGridSample,
  RadarFrame,
  RadarMetadata,
  TerrainProfileResponse,
} from '../types/scivision';
import {
  CLIMATE_LAYERS,
  buildRadarTileUrl,
  formatUtcShort,
  getLayerMeta,
  interpolateGridValue,
  latLonToVector3,
  sampleValueColor,
  vector3ToLatLon,
  type ClimateLayerId,
} from '../utils/climateAdapters';
import { EarthFallback2D } from './EarthFallback2D';

interface EarthClimateGlobeProps {
  activeLayer: ClimateLayerId;
  onChangeLayer: (layer: ClimateLayerId) => void;
  globalGrid: GlobalGridSample[];
  globalGridValidTime: string | null;
  radar: RadarMetadata | null;
  irFrames?: RadarFrame[];
  radarFrameIndex: number;
  onChangeRadarFrameIndex: (idx: number) => void;
  radarPlaying: boolean;
  onToggleRadarPlaying: () => void;
  selectedLat: number;
  selectedLon: number;
  selectedLocationLabel: string;
  liveTempC?: number | null;
  terrain?: TerrainProfileResponse | null;
  autoFlyTrigger?: string;
  onSelectLocation: (lat: number, lon: number) => void;
}

const EARTH_RADIUS = 1.8;
const OVERLAY_RADIUS = 1.825;
const WIND_RADIUS = 1.86;
const DEFAULT_CAM_POS = new THREE.Vector3(0.4, 1.35, 4.95);

// Reusable module-scope math helpers (zero GC inside render loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _vec3D = new THREE.Vector3();
const _vec3E = new THREE.Vector3();
const _vec3Scale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createBaseEarthCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Deep ocean gradient
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, '#091529');
  grad.addColorStop(0.25, '#071225');
  grad.addColorStop(0.5, '#051020');
  grad.addColorStop(0.75, '#071225');
  grad.addColorStop(1, '#0c1c34');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle scientific graticule
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.10)';
  ctx.lineWidth = 0.8;
  for (let lon = -180; lon <= 180; lon += 30) {
    const x = ((lon + 180) / 360) * width;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = ((90 - lat) / 180) * height;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  // Equator accent
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.22)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(0, height / 2);
  ctx.lineTo(width, height / 2);
  ctx.stroke();

  // Real Natural Earth 1:110m vector boundaries (world-atlas)
  const topo = worldData as unknown as Topology<{ countries: GeometryCollection }>;
  const countries = feature(topo, topo.objects.countries);

  const projectX = (lon: number) => ((lon + 180) / 360) * width;
  const projectY = (lat: number) => ((90 - lat) / 180) * height;

  const traceRing = (ring: number[][]) => {
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      const x = projectX(lon);
      const y = projectY(lat);
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        const prevLon = ring[i - 1][0];
        if (Math.abs(lon - prevLon) > 180) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
    }
  };

  ctx.fillStyle = '#152238';
  ctx.strokeStyle = '#3b82f6';
  ctx.lineWidth = 0.75;

  for (const f of countries.features) {
    const geom = f.geometry;
    if (!geom) continue;
    ctx.beginPath();
    if (geom.type === 'Polygon') {
      for (const ring of geom.coordinates) traceRing(ring);
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        for (const ring of poly) traceRing(ring);
      }
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(147, 197, 253, 0.36)';
    ctx.stroke();
  }

  return canvas;
}

function paintGridOverlay(
  canvas: HTMLCanvasElement,
  samples: GlobalGridSample[],
  layer: Exclude<ClimateLayerId, 'base' | 'radar' | 'ir'>
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!samples.length) return;

  const smallW = 144;
  const smallH = 72;
  const off = document.createElement('canvas');
  off.width = smallW;
  off.height = smallH;
  const octx = off.getContext('2d');
  if (!octx) return;
  const img = octx.createImageData(smallW, smallH);

  for (let py = 0; py < smallH; py++) {
    const lat = 90 - ((py + 0.5) / smallH) * 180;
    for (let px = 0; px < smallW; px++) {
      const lon = ((px + 0.5) / smallW) * 360 - 180;
      const val = interpolateGridValue(lat, lon, samples, layer);
      if (val === null) continue;
      const [r, g, b, a] = sampleValueColor(layer, val);
      const idx = (py * smallW + px) * 4;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = b;
      img.data[idx + 3] = a;
    }
  }
  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
}

async function paintRadarOverlay(
  canvas: HTMLCanvasElement,
  radar: RadarMetadata,
  frame: RadarFrame,
  colorSchemeOverride: number | null,
  isCancelled: () => boolean
): Promise<boolean> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const z = 2;
  const n = 4; // 4×4 Web Mercator tiles covering the planet
  const scheme = colorSchemeOverride ?? radar.colorScheme;
  const promises: Array<Promise<{ img: HTMLImageElement; tx: number; ty: number } | null>> = [];
  for (let ty = 0; ty < n; ty++) {
    for (let tx = 0; tx < n; tx++) {
      const url = buildRadarTileUrl(radar.host, frame, z, tx, ty, 256, scheme);
      promises.push(
        new Promise((resolve) => {
          const im = new Image();
          im.crossOrigin = 'anonymous';
          im.onload = () => resolve({ img: im, tx, ty });
          im.onerror = () => resolve(null);
          im.src = url;
        })
      );
    }
  }

  const loaded = await Promise.all(promises);
  if (isCancelled()) return false;

  const w = canvas.width;
  const h = canvas.height;
  const mercLat = (pyNorm: number) => {
    const yMerc = Math.PI * (1 - 2 * pyNorm);
    return (Math.atan(Math.sinh(yMerc)) * 180) / Math.PI;
  };

  let count = 0;
  for (const t of loaded) {
    if (!t) continue;
    count++;
    const latTop = mercLat(t.ty / n);
    const latBot = mercLat((t.ty + 1) / n);
    const yTop = ((90 - latTop) / 180) * h;
    const yBot = ((90 - latBot) / 180) * h;
    ctx.drawImage(t.img, (t.tx / n) * w, yTop, w / n, Math.max(1, yBot - yTop));
  }
  return count > 0;
}

export function EarthClimateGlobe({
  activeLayer,
  onChangeLayer,
  globalGrid,
  globalGridValidTime,
  radar,
  irFrames = [],
  radarFrameIndex,
  onChangeRadarFrameIndex,
  radarPlaying,
  onToggleRadarPlaying,
  selectedLat,
  selectedLon,
  selectedLocationLabel,
  liveTempC,
  terrain,
  autoFlyTrigger,
  onSelectLocation,
}: EarthClimateGlobeProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const labelRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [mode2D, setMode2D] = useState(false);
  const [quality, setQuality] = useState<'standard' | 'low'>('standard');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudExpanded, setHudExpanded] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [radarStatusNote, setRadarStatusNote] = useState<string | null>(null);
  const lastFlyKeyRef = useRef<string>('');

  const onSelectLocationRef = useRef(onSelectLocation);
  onSelectLocationRef.current = onSelectLocation;

  const sceneRefs = useRef<{
    overlayCanvas: HTMLCanvasElement;
    overlayTexture: THREE.CanvasTexture;
    overlayMesh: THREE.Mesh;
    windInstanced: THREE.InstancedMesh;
    pinGroup: THREE.Group;
    reliefRing: THREE.Mesh;
    controls: OrbitControls;
    requestRender: () => void;
    camera: THREE.PerspectiveCamera;
    targetCamPos: THREE.Vector3 | null;
    renderer: THREE.WebGLRenderer;
    isSoftwareGl: boolean;
  } | null>(null);

  const allRadarFrames = radar ? [...radar.past, ...radar.nowcast] : [];
  const safeRadarIndex =
    allRadarFrames.length > 0
      ? Math.max(0, Math.min(radarFrameIndex, allRadarFrames.length - 1))
      : 0;
  const currentRadarFrame = allRadarFrames.length > 0 ? allRadarFrames[safeRadarIndex] : null;

  // Respect prefers-reduced-motion on initial autoRotate
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (mq?.matches) setAutoRotate(false);
  }, []);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {
        /* ignore unsupported fullscreen */
      });
    } else {
      document.exitFullscreen?.().catch(() => {
        /* ignore */
      });
    }
  }, []);

  // Mount Three.js scene once (stable lifecycle; layer updates mutate textures in place)
  useEffect(() => {
    if (mode2D || webglError) return;
    const mount = canvasMountRef.current;
    if (!mount) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'default',
      });
    } catch {
      setWebglError('WebGL is unavailable on this browser or graphics driver.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    const maxDpr = isSoftwareGl ? 1 : quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(maxDpr);

    const width = mount.clientWidth || 720;
    const height = mount.clientHeight || 440;
    renderer.setSize(width, height);
    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050912');

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.copy(DEFAULT_CAM_POS);

    // Balanced scientific lighting rig (warm solar key + cool hemisphere fill + rim)
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.35);
    keyLight.position.set(6, 3.5, 5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x22d3ee, 0.45);
    rimLight.position.set(-5, 1.5, -4);
    scene.add(rimLight);

    // Subtle instanced starfield background
    const starCount = 320;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 18 + (i % 7) * 2.5;
      const u = ((i * 73) % 360) * (Math.PI / 180);
      const v = Math.acos(2 * (((i * 37) % 100) / 100) - 1);
      starPositions[i * 3] = r * Math.sin(v) * Math.cos(u);
      starPositions[i * 3 + 1] = r * Math.cos(v);
      starPositions[i * 3 + 2] = r * Math.sin(v) * Math.sin(u);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0x94a3b8,
      size: 0.06,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // Earth globe sphere with real Natural Earth 1:110m texture
    const earthCanvas = createBaseEarthCanvas(1024, 512);
    const earthTexture = new THREE.CanvasTexture(earthCanvas);
    earthTexture.colorSpace = THREE.SRGBColorSpace;
    earthTexture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 48, 32);
    const earthMat = new THREE.MeshStandardMaterial({
      map: earthTexture,
      roughness: 0.78,
      metalness: 0.08,
    });
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    earthMesh.name = 'scivision-earth-base';
    scene.add(earthMesh);

    // Dynamic climate/radar overlay sphere (updated independently without rebuilding Earth!)
    const overlayCanvas = document.createElement('canvas');
    overlayCanvas.width = 512;
    overlayCanvas.height = 256;
    const overlayTexture = new THREE.CanvasTexture(overlayCanvas);
    overlayTexture.colorSpace = THREE.SRGBColorSpace;
    overlayTexture.minFilter = THREE.LinearFilter;
    overlayTexture.magFilter = THREE.LinearFilter;

    const overlayGeo = new THREE.SphereGeometry(OVERLAY_RADIUS, 48, 32);
    const overlayMat = new THREE.MeshBasicMaterial({
      map: overlayTexture,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const overlayMesh = new THREE.Mesh(overlayGeo, overlayMat);
    overlayMesh.renderOrder = 2;
    overlayMesh.visible = false;
    scene.add(overlayMesh);

    // Subtle atmospheric Fresnel limb glow
    const atmosGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.07, 40, 24);
    const atmosMat = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          float fresnel = pow(0.62 - dot(vNormal, normalize(vViewPos)), 3.2);
          gl_FragColor = vec4(0.18, 0.70, 0.96, clamp(fresnel * 0.55, 0.0, 0.48));
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const atmosMesh = new THREE.Mesh(atmosGeo, atmosMat);
    atmosMesh.renderOrder = 1;
    scene.add(atmosMesh);

    // Wind vector InstancedMesh (max 100 directional needles oriented by real wind bearing)
    const arrowGeo = new THREE.ConeGeometry(0.022, 0.14, 6);
    arrowGeo.translate(0, 0.04, 0);
    const arrowMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    const windInstanced = new THREE.InstancedMesh(arrowGeo, arrowMat, 100);
    windInstanced.count = 0;
    windInstanced.frustumCulled = false;
    windInstanced.renderOrder = 3;
    scene.add(windInstanced);

    // Composite 3-part selected location pin (ring base + vertical stem + marker bead)
    const pinGroup = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.042, 0.062, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const pinRing = new THREE.Mesh(ringGeo, ringMat);
    pinRing.rotation.x = Math.PI / 2;

    const stemGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.16, 8);
    const stemMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.35,
      metalness: 0.7,
    });
    const pinStem = new THREE.Mesh(stemGeo, stemMat);
    pinStem.position.y = 0.08;

    const beadGeo = new THREE.SphereGeometry(0.03, 14, 12);
    const beadMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x0e7490,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.2,
    });
    const reliefRingGeo = new THREE.RingGeometry(0.088, 0.112, 32);
    const reliefRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const reliefRing = new THREE.Mesh(reliefRingGeo, reliefRingMat);
    reliefRing.rotation.x = Math.PI / 2;
    reliefRing.position.y = 0.004;

    const pinBead = new THREE.Mesh(beadGeo, beadMat);
    pinBead.position.y = 0.17;
    pinGroup.add(pinRing, reliefRing, pinStem, pinBead);
    pinGroup.renderOrder = 4;
    scene.add(pinGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 2.6;
    controls.maxDistance = 8.0;
    controls.rotateSpeed = 0.65;
    controls.zoomSpeed = 0.85;
    controls.autoRotate = false;
    controls.autoRotateSpeed = 0.5;

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;
    let lastTime = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.1, (now - lastTime) / 1000);
        lastTime = now;

        const state = sceneRefs.current;
        if (state?.targetCamPos) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, state.targetCamPos.x, 5, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, state.targetCamPos.y, 5, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, state.targetCamPos.z, 5, dt);
          if (camera.position.distanceTo(state.targetCamPos) < 0.02) {
            camera.position.copy(state.targetCamPos);
            state.targetCamPos = null;
          } else {
            renderDirty = true;
          }
        }

        const changed = controls.update();
        if (changed && (controls.autoRotate || controls.enableDamping)) {
          renderDirty = true;
        }
        renderer.render(scene, camera);

        // Project 3D pin tip to screen space for the floating HTML location label (zero React rerenders)
        const labelEl = labelRef.current;
        if (labelEl) {
          _vec3B.set(0, 0.24, 0).applyMatrix4(pinGroup.matrixWorld);
          _vec3C.copy(pinGroup.position).normalize(); // surface normal
          _vec3D.copy(camera.position).sub(pinGroup.position).normalize(); // to camera
          const facing = _vec3C.dot(_vec3D);
          if (facing > 0.08) {
            _vec3B.project(camera);
            const sx = (_vec3B.x * 0.5 + 0.5) * mount.clientWidth;
            const sy = (-_vec3B.y * 0.5 + 0.5) * mount.clientHeight;
            labelEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
            labelEl.style.opacity = '1';
          } else {
            labelEl.style.opacity = '0';
          }
        }

        const done = () => {
          renderBusy = false;
          if (renderDirty || controls.autoRotate) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    controls.addEventListener('start', () => {
      if (sceneRefs.current) sceneRefs.current.targetCamPos = null;
    });
    controls.addEventListener('change', requestRender);

    // Click vs drag detection for accurate location selection on the sphere
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved > 5) return; // Ignore orbit drags
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(earthMesh, false);
      if (hits.length > 0) {
        const p = hits[0].point;
        const { lat, lon } = vector3ToLatLon(p.x, p.y, p.z);
        onSelectLocationRef.current(lat, lon);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL rendering context was lost. Switched to 2D fallback.');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const onResize = () => {
      if (!mount || disposed) return;
      const w = mount.clientWidth || 720;
      const h = mount.clientHeight || 440;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);

    sceneRefs.current = {
      overlayCanvas,
      overlayTexture,
      overlayMesh,
      windInstanced,
      pinGroup,
      reliefRing,
      controls,
      requestRender,
      camera,
      targetCamPos: null,
      renderer,
      isSoftwareGl,
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      earthGeo.dispose();
      earthMat.dispose();
      earthTexture.dispose();
      overlayGeo.dispose();
      overlayMat.dispose();
      overlayTexture.dispose();
      atmosGeo.dispose();
      atmosMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      arrowGeo.dispose();
      arrowMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      reliefRingGeo.dispose();
      reliefRingMat.dispose();
      stemGeo.dispose();
      stemMat.dispose();
      beadGeo.dispose();
      beadMat.dispose();
      renderer.dispose();
      sceneRefs.current = null;
    };
  }, [mode2D, webglError, quality]);

  // Update autoRotate flag without rebuilding scene
  useEffect(() => {
    const s = sceneRefs.current;
    if (!s) return;
    s.controls.autoRotate = !s.isSoftwareGl && autoRotate;
    s.requestRender();
  }, [autoRotate]);

  // Update selected location marker + smooth damped auto fly-to on search/selection change
  useEffect(() => {
    const s = sceneRefs.current;
    if (!s) return;
    const [x, y, z] = latLonToVector3(selectedLat, selectedLon, EARTH_RADIUS + 0.01);
    s.pinGroup.position.set(x, y, z);
    _vec3A.set(x, y, z).normalize();
    _quat.setFromUnitVectors(_up, _vec3A);
    s.pinGroup.quaternion.copy(_quat);
    s.pinGroup.updateMatrixWorld(true);

    const flyKey = `${selectedLat.toFixed(3)},${selectedLon.toFixed(3)}|${autoFlyTrigger ?? ''}`;
    if (flyKey !== lastFlyKeyRef.current) {
      lastFlyKeyRef.current = flyKey;
      const [cx, cy, cz] = latLonToVector3(selectedLat, selectedLon, 4.35);
      if (s.isSoftwareGl) {
        s.camera.position.set(cx, cy, cz);
        s.targetCamPos = null;
      } else {
        s.targetCamPos = new THREE.Vector3(cx, cy, cz);
      }
      s.controls.target.set(0, 0, 0);
    }

    s.requestRender();
  }, [selectedLat, selectedLon, autoFlyTrigger, mode2D, webglError, quality]);

  // Scale & tint surrounding terrain relief ring based on Open-Meteo DEM grid
  useEffect(() => {
    const s = sceneRefs.current;
    if (!s) return;
    const relief = terrain?.reliefM ?? null;
    const mat = s.reliefRing.material as THREE.MeshBasicMaterial;
    if (relief === null || !Number.isFinite(relief)) {
      s.reliefRing.scale.set(1, 1, 1);
      mat.color.setHex(0x38bdf8);
      mat.opacity = 0.25;
    } else if (relief >= 1500) {
      const scale = Math.min(2.2, 1.35 + relief / 5000);
      s.reliefRing.scale.set(scale, scale, 1);
      mat.color.setHex(0xf59e0b);
      mat.opacity = 0.72;
    } else if (relief >= 500) {
      s.reliefRing.scale.set(1.25, 1.25, 1);
      mat.color.setHex(0x2dd4bf);
      mat.opacity = 0.55;
    } else {
      s.reliefRing.scale.set(1, 1, 1);
      mat.color.setHex(0x22d3ee);
      mat.opacity = 0.35;
    }
    s.requestRender();
  }, [terrain, mode2D, webglError, quality]);

  // Layer-only updates (never rebuilds the Earth scene!)
  useEffect(() => {
    const s = sceneRefs.current;
    if (!s) return;
    let cancelled = false;
    setRadarStatusNote(null);

    if (activeLayer === 'base') {
      s.overlayMesh.visible = false;
      s.windInstanced.count = 0;
      s.requestRender();
      return;
    }

    if (activeLayer === 'radar') {
      s.windInstanced.count = 0;
      if (!radar || !currentRadarFrame) {
        s.overlayMesh.visible = false;
        setRadarStatusNote('No radar frames currently returned by RainViewer.');
        s.requestRender();
        return;
      }
      setRadarStatusNote('Loading radar tiles…');
      void paintRadarOverlay(s.overlayCanvas, radar, currentRadarFrame, null, () => cancelled).then(
        (ok) => {
          if (cancelled || !sceneRefs.current) return;
          sceneRefs.current.overlayTexture.needsUpdate = true;
          sceneRefs.current.overlayMesh.visible = ok;
          setRadarStatusNote(
            ok ? null : 'Radar tiles could not be loaded (RainViewer network or rate limit).'
          );
          sceneRefs.current.requestRender();
        }
      );
      return () => {
        cancelled = true;
      };
    }

    if (activeLayer === 'ir') {
      s.windInstanced.count = 0;
      const latestIr = irFrames[irFrames.length - 1] ?? null;
      if (!radar || !latestIr) {
        s.overlayMesh.visible = false;
        setRadarStatusNote(
          'RainViewer returned 0 global IR satellite frames on the current public feed. See the IMD INSAT panel below.'
        );
        s.requestRender();
        return;
      }
      setRadarStatusNote('Loading infrared satellite tiles…');
      void paintRadarOverlay(s.overlayCanvas, radar, latestIr, 0, () => cancelled).then((ok) => {
        if (cancelled || !sceneRefs.current) return;
        sceneRefs.current.overlayTexture.needsUpdate = true;
        sceneRefs.current.overlayMesh.visible = ok;
        setRadarStatusNote(
          ok ? null : 'Infrared satellite tiles could not be loaded from RainViewer.'
        );
        sceneRefs.current.requestRender();
      });
      return () => {
        cancelled = true;
      };
    }

    // Open-Meteo model grid layers (temp, humidity, wind, cloud, precipitation)
    paintGridOverlay(s.overlayCanvas, globalGrid, activeLayer);
    s.overlayTexture.needsUpdate = true;
    s.overlayMesh.visible = globalGrid.length > 0;

    if (activeLayer === 'wind' && globalGrid.length > 0) {
      let idx = 0;
      for (const pt of globalGrid) {
        if (idx >= 100 || pt.windSpeedKmh === null || pt.windDirectionDeg === null) continue;
        const [px, py, pz] = latLonToVector3(pt.lat, pt.lon, WIND_RADIUS);
        _vec3A.set(px, py, pz).normalize(); // surface normal
        // Local north tangent vector
        _vec3B.copy(_up).addScaledVector(_vec3A, -_vec3A.y);
        if (_vec3B.lengthSq() < 1e-4) _vec3B.set(1, 0, 0);
        _vec3B.normalize();
        _vec3C.crossVectors(_vec3B, _vec3A).normalize(); // east
        // Meteorological wind bearing is "coming from", so downwind = bearing + 180
        const downwindRad = (((pt.windDirectionDeg + 180) % 360) * Math.PI) / 180;
        _vec3D
          .copy(_vec3B)
          .multiplyScalar(Math.cos(downwindRad))
          .addScaledVector(_vec3C, Math.sin(downwindRad))
          .normalize();
        _quat.setFromUnitVectors(_up, _vec3D);
        const scaleLen = Math.max(0.65, Math.min(2.1, pt.windSpeedKmh / 22));
        _vec3E.set(px, py, pz);
        _vec3Scale.set(1, scaleLen, 1);
        _mat4.compose(_vec3E, _quat, _vec3Scale);
        s.windInstanced.setMatrixAt(idx, _mat4);
        const [r, g, b] = sampleValueColor('wind', pt.windSpeedKmh);
        _color.setRGB(r / 255, g / 255, b / 255);
        s.windInstanced.setColorAt(idx, _color);
        idx++;
      }
      s.windInstanced.count = idx;
      s.windInstanced.instanceMatrix.needsUpdate = true;
      if (s.windInstanced.instanceColor) s.windInstanced.instanceColor.needsUpdate = true;
    } else {
      s.windInstanced.count = 0;
    }

    s.requestRender();
    return () => {
      cancelled = true;
    };
  }, [activeLayer, globalGrid, radar, currentRadarFrame, irFrames, mode2D, webglError, quality]);

  const handleResetCamera = () => {
    const s = sceneRefs.current;
    if (!s) return;
    s.targetCamPos = DEFAULT_CAM_POS.clone();
    s.controls.target.set(0, 0, 0);
    s.requestRender();
  };

  const handleFocusLocation = () => {
    const s = sceneRefs.current;
    if (!s) return;
    const [x, y, z] = latLonToVector3(selectedLat, selectedLon, 4.35);
    s.targetCamPos = new THREE.Vector3(x, y, z);
    s.controls.target.set(0, 0, 0);
    s.requestRender();
  };

  const layerMeta = getLayerMeta(activeLayer);

  return (
    <div
      ref={containerRef}
      className={`relative flex flex-col overflow-hidden rounded-xl border border-dark-outline-variant bg-[#050912] ${
        isFullscreen ? 'h-screen w-screen rounded-none border-0' : 'h-[520px] w-full'
      }`}
    >
      {/* Top minimal viewport bar (solid rgba surface, no backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute top-0 right-0 left-0 z-10 flex flex-wrap items-start justify-between gap-3 p-3">
        <div className="pointer-events-auto rounded-lg border border-dark-outline-variant bg-[#060911]/90 px-3 py-2">
          <div className="flex items-center gap-2 font-mono text-[11px] text-dark-primary">
            <span>{layerMeta.classification}</span>
            <span aria-hidden="true">·</span>
            <span className="text-dark-on-surface-variant">{layerMeta.provider}</span>
          </div>
          <div className="font-title text-[13px] font-semibold text-dark-on-surface">
            {layerMeta.label}
          </div>
          <div className="font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
            {activeLayer === 'radar'
              ? currentRadarFrame
                ? `Frame ${formatUtcShort(currentRadarFrame.isoTime)} (${currentRadarFrame.kind})`
                : 'No live radar frame available'
              : activeLayer === 'ir'
              ? irFrames.length > 0
                ? `IR frame ${formatUtcShort(irFrames[irFrames.length - 1].isoTime)}`
                : '0 public IR frames currently returned'
              : activeLayer === 'base'
              ? 'Natural Earth 1:110m vector boundaries'
              : `Model grid valid: ${formatUtcShort(globalGridValidTime)} · ${globalGrid.length} pts`}
          </div>
          {terrain && terrain.centerElevationM !== null && (
            <div className="mt-1 border-t border-dark-outline-variant/60 pt-1 font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
              DEM: {Math.round(terrain.centerElevationM)} m
              {terrain.reliefM !== null ? ` · Relief ${Math.round(terrain.reliefM)} m (±${terrain.radiusDeg}°)` : ''}
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-[#060911]/90 p-1">
          <button
            type="button"
            onClick={() => {
              if (webglError) {
                setWebglError(null);
                setMode2D(false);
              } else {
                setMode2D((v) => !v);
              }
            }}
            className="rounded-md px-2.5 py-1.5 font-mono text-[11px] text-dark-on-surface-variant transition-colors hover:bg-dark-surface-container hover:text-dark-on-surface"
            title={
              webglError
                ? 'Retry WebGL 3D globe rendering'
                : 'Toggle between interactive 3D globe and 2D equirectangular map'
            }
          >
            {mode2D || webglError ? '3D' : '2D'}
          </button>
          {!mode2D && !webglError && (
            <>
              <button
                type="button"
                onClick={() => setQuality((q) => (q === 'standard' ? 'low' : 'standard'))}
                className="rounded-md px-2 py-1.5 font-mono text-[11px] text-dark-on-surface-variant transition-colors hover:bg-dark-surface-container hover:text-dark-on-surface"
                title="Toggle rendering pixel density for integrated GPUs"
              >
                {quality === 'standard' ? 'HiDPI' : 'Eco'}
              </button>
              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                className={`rounded-md px-2 py-1.5 font-mono text-[11px] transition-colors ${
                  autoRotate
                    ? 'bg-dark-primary/15 text-dark-primary'
                    : 'text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface'
                }`}
                title="Toggle slow globe rotation"
              >
                {autoRotate ? 'Spin On' : 'Spin'}
              </button>
              <button
                type="button"
                onClick={handleFocusLocation}
                className="rounded-md px-2 py-1.5 font-mono text-[11px] text-dark-on-surface-variant transition-colors hover:bg-dark-surface-container hover:text-dark-on-surface"
                title={`Focus camera on ${selectedLocationLabel}`}
              >
                Focus
              </button>
              <button
                type="button"
                onClick={handleResetCamera}
                className="rounded-md p-1.5 text-dark-on-surface-variant transition-colors hover:bg-dark-surface-container hover:text-dark-on-surface"
                aria-label="Reset camera"
                title="Reset camera"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="rounded-md p-1.5 text-dark-on-surface-variant transition-colors hover:bg-dark-surface-container hover:text-dark-on-surface"
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Main viewport stage */}
      {mode2D || webglError ? (
        <div className="flex-1 pt-14 pb-24">
          <EarthFallback2D
            activeLayer={activeLayer}
            globalGrid={globalGrid}
            radar={radar}
            radarFrame={currentRadarFrame}
            irFrames={irFrames}
            selectedLat={selectedLat}
            selectedLon={selectedLon}
            selectedLocationLabel={selectedLocationLabel}
            liveTempC={liveTempC}
            onSelectLocation={onSelectLocation}
            reason={webglError ?? 'Flat map projection active'}
          />
        </div>
      ) : (
        <div className="relative h-full w-full">
          <div
            ref={canvasMountRef}
            role="application"
            aria-label={`Interactive 3D Earth climate globe showing ${layerMeta.label}. Use the 2D toggle for an accessible flat projection or search locations above.`}
            className="h-full w-full cursor-grab active:cursor-grabbing"
          />
          <div
            ref={labelRef}
            style={{ opacity: 0, left: 0, top: 0 }}
            className="pointer-events-none absolute z-10 whitespace-nowrap rounded border border-dark-primary/50 bg-[#060911]/92 px-2 py-1 font-mono text-[11px] text-dark-on-surface transition-opacity duration-150"
          >
            <span className="font-semibold">{selectedLocationLabel}</span>
            {typeof liveTempC === 'number' && Number.isFinite(liveTempC) && (
              <span className="ml-1.5 text-dark-primary tabular-nums">
                {liveTempC.toFixed(1)}°C
              </span>
            )}
          </div>
        </div>
      )}

      {/* Subtle status overlay for radar loading/empty state */}
      {radarStatusNote && (
        <div className="pointer-events-none absolute top-20 left-1/2 z-10 -translate-x-1/2 rounded-md border border-amber-500/40 bg-[#1a1305]/95 px-3 py-1 font-mono text-[11px] text-amber-200">
          {radarStatusNote}
        </div>
      )}

      {/* Bottom collapsible control dock (zero viewport center occlusion) */}
      <div className="absolute right-3 bottom-3 left-3 z-10 flex flex-col items-center gap-1.5">
        <button
          type="button"
          onClick={() => setHudExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-t-md border border-dark-outline-variant bg-[#060911]/95 px-3 py-1 font-mono text-[10px] text-dark-on-surface-variant hover:text-dark-on-surface"
        >
          <SlidersHorizontal className="h-3 w-3" />
          <span>{hudExpanded ? 'Hide Layers & Legend' : 'Show Layers & Legend'}</span>
        </button>

        {hudExpanded && (
          <div className="flex w-full max-w-[920px] flex-col gap-2.5 rounded-xl border border-dark-outline-variant bg-[#060911]/94 p-3">
            {/* Layer switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Earth climate layers">
                {CLIMATE_LAYERS.map((layer) => {
                  const active = layer.id === activeLayer;
                  return (
                    <button
                      key={layer.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => onChangeLayer(layer.id)}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1.5 font-label text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-dark-primary/18 text-dark-primary border border-dark-primary/40'
                          : 'border border-transparent text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface'
                      }`}
                    >
                      {layer.shortLabel}
                    </button>
                  );
                })}
              </div>

              {/* Dynamic legend */}
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-0.5">
                  {layerMeta.legendStops.map((s) => (
                    <div key={s.label} className="flex flex-col items-center gap-0.5">
                      <span
                        className="h-2 w-7 first:rounded-l last:rounded-r"
                        style={{ backgroundColor: s.color }}
                      />
                      <span className="font-mono text-[9px] text-dark-on-surface-variant tabular-nums">
                        {s.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Radar timeline playback when radar layer active */}
            {activeLayer === 'radar' && allRadarFrames.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 border-t border-dark-outline-variant pt-2">
                <button
                  type="button"
                  onClick={onToggleRadarPlaying}
                  className="inline-flex items-center gap-1.5 rounded-md border border-dark-outline-variant bg-dark-surface-container px-2.5 py-1 font-label text-[11px] text-dark-on-surface hover:border-dark-primary"
                >
                  {radarPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  <span>{radarPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, allRadarFrames.length - 1)}
                  value={safeRadarIndex}
                  onChange={(e) => onChangeRadarFrameIndex(Number(e.target.value))}
                  className="sci-slider min-w-[160px] flex-1"
                  aria-label="Radar timeline frame"
                />
                <span className="font-mono text-[10px] tabular-nums text-dark-on-surface-variant">
                  {safeRadarIndex + 1}/{allRadarFrames.length} ·{' '}
                  {currentRadarFrame ? formatUtcShort(currentRadarFrame.isoTime) : '—'}
                </span>
              </div>
            )}

            {/* Coverage, resolution & caveat line */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-dark-on-surface-variant">
              <span>
                {layerMeta.coverage} · {layerMeta.resolution} · {layerMeta.caveat}
              </span>
              <span className="font-mono tabular-nums text-dark-on-surface-variant/80">
                Pin: {selectedLat.toFixed(2)}°, {selectedLon.toFixed(2)}° · Drag to rotate · Click globe to sample
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
export default EarthClimateGlobe;
