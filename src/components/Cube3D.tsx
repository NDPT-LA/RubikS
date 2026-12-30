import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CubeState, getStickerCoords, parseAlg } from '../cube/cubeState';
import type { BaseMove, ParsedMove } from '../cube/cubeState';
import {
  createRealisticHandsSystem,
  updateRealisticHandsFrame,
} from '../cube/realisticHands';
import type { RealisticHandsSystem } from '../cube/realisticHands';
import { COLORS } from '../cube/types';
import type { ColorCode } from '../cube/types';
import type { MoveExecutionStep } from '../data/fingertricks';
import { DEFAULT_HAND_DIMENSIONS } from '../data/handModel';
import type { HandDimensionsMm } from '../data/handModel';

export type CubeViewPreset = 'cfop' | 'hands' | 'top' | 'bottom' | 'back';

interface Cube3DProps {
  stickers: ColorCode[];
  /** Optional single move to animate smoothly from pre-move state into `stickers` */
  activeMove?: { move: string; nonce: number } | null;
  animationDurationMs?: number;
  className?: string;
  height?: number;
  interactive?: boolean;
  /** Optional preset viewing angle trigger */
  viewPreset?: CubeViewPreset | null;
  /** When true, renders 25-bone rigged photorealistic human hands scaled 1:1 to WRM V11 (55.5mm) */
  show3DHands?: boolean;
  /** Real-world human hand dimensions in mm (scaled accurately against 55.5mm WRM V11) */
  handDimensions?: HandDimensionsMm;
  /** Optional X-Ray hand translucency (1.0 = opaque real skin, ~0.50 = translucent X-Ray) */
  handsOpacity?: number;
  /** Active fingertrick execution step synced with `activeMove` for 3D finger animations */
  fingerStep?: MoveExecutionStep | null;
}

const STICKER_COORDS = getStickerCoords();

function createRoundedStickerGeometry(size: number, radius: number): THREE.ShapeGeometry {
  const s = size / 2;
  const r = Math.min(radius, s * 0.42);
  const shape = new THREE.Shape();
  shape.moveTo(-s + r, -s);
  shape.lineTo(s - r, -s);
  shape.quadraticCurveTo(s, -s, s, -s + r);
  shape.lineTo(s, s - r);
  shape.quadraticCurveTo(s, s, s - r, s);
  shape.lineTo(-s + r, s);
  shape.quadraticCurveTo(-s, s, -s, s - r);
  shape.lineTo(-s, -s + r);
  shape.quadraticCurveTo(-s, -s, -s + r, -s);
  return new THREE.ShapeGeometry(shape, 6);
}

interface MoveAnimSpec {
  axis: THREE.Vector3;
  angle: number;
  filter: (x: number, y: number, z: number) => boolean;
}

function getMoveAnimSpec(parsed: ParsedMove): MoveAnimSpec {
  const { base, amount } = parsed;
  const turns = amount === 1 ? 1 : amount === 2 ? 2 : -1;
  const q = Math.PI / 2;

  switch (base as BaseMove) {
    case 'R': return { axis: new THREE.Vector3(1, 0, 0), angle: -q * turns, filter: (x) => x === 1 };
    case 'L': return { axis: new THREE.Vector3(1, 0, 0), angle: q * turns, filter: (x) => x === -1 };
    case 'U': return { axis: new THREE.Vector3(0, 1, 0), angle: -q * turns, filter: (_, y) => y === 1 };
    case 'D': return { axis: new THREE.Vector3(0, 1, 0), angle: q * turns, filter: (_, y) => y === -1 };
    case 'F': return { axis: new THREE.Vector3(0, 0, 1), angle: -q * turns, filter: (_, __, z) => z === 1 };
    case 'B': return { axis: new THREE.Vector3(0, 0, 1), angle: q * turns, filter: (_, __, z) => z === -1 };
    case 'r': return { axis: new THREE.Vector3(1, 0, 0), angle: -q * turns, filter: (x) => x >= 0 };
    case 'l': return { axis: new THREE.Vector3(1, 0, 0), angle: q * turns, filter: (x) => x <= 0 };
    case 'u': return { axis: new THREE.Vector3(0, 1, 0), angle: -q * turns, filter: (_, y) => y >= 0 };
    case 'd': return { axis: new THREE.Vector3(0, 1, 0), angle: q * turns, filter: (_, y) => y <= 0 };
    case 'f': return { axis: new THREE.Vector3(0, 0, 1), angle: -q * turns, filter: (_, __, z) => z >= 0 };
    case 'b': return { axis: new THREE.Vector3(0, 0, 1), angle: q * turns, filter: (_, __, z) => z <= 0 };
    case 'M': return { axis: new THREE.Vector3(1, 0, 0), angle: q * turns, filter: (x) => x === 0 };
    case 'E': return { axis: new THREE.Vector3(0, 1, 0), angle: q * turns, filter: (_, y) => y === 0 };
    case 'S': return { axis: new THREE.Vector3(0, 0, 1), angle: -q * turns, filter: (_, __, z) => z === 0 };
    case 'x': return { axis: new THREE.Vector3(1, 0, 0), angle: -q * turns, filter: () => true };
    case 'y': return { axis: new THREE.Vector3(0, 1, 0), angle: -q * turns, filter: () => true };
    case 'z': return { axis: new THREE.Vector3(0, 0, 1), angle: -q * turns, filter: () => true };
  }
}

function computeCameraZ(aspect: number, withHands: boolean, handLengthMm: number): number {
  if (!withHands) {
    const safeA = Math.max(0.7, aspect);
    return safeA < 1.1 ? 8.6 * (1.1 / safeA) : 8.6;
  }
  // Keep 55.5mm WRM V11 cube a CONSTANT reference size across XS..L so user immediately sees
  // their real-scale human hands shrink/grow around the cube! Gently pull back only for XL (>202mm).
  const xlPullback = Math.max(0, (handLengthMm - 202) / 30) * 1.4;
  const baseZ = 14.8 + xlPullback;
  const safeAspect = Math.max(0.72, aspect);
  return safeAspect < 1.24 ? baseZ * (1.24 / safeAspect) : baseZ;
}

export const Cube3D: React.FC<Cube3DProps> = ({
  stickers,
  activeMove = null,
  animationDurationMs = 260,
  className = '',
  height = 320,
  interactive = true,
  viewPreset = null,
  show3DHands = false,
  handDimensions = DEFAULT_HAND_DIMENSIONS,
  handsOpacity = 1.0,
  fingerStep = null,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stickerMeshesRef = useRef<THREE.Mesh[]>([]);
  const cubieGroupsRef = useRef<Array<{ group: THREE.Group; pos: [number, number, number] }>>([]);
  const pivotRef = useRef<THREE.Group | null>(null);
  const cubeRootRef = useRef<THREE.Group | null>(null);
  const handsRef = useRef<RealisticHandsSystem | null>(null);
  const orbitGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const show3DHandsRef = useRef<boolean>(show3DHands);
  show3DHandsRef.current = show3DHands;
  const handDimRef = useRef<HandDimensionsMm>(handDimensions);
  handDimRef.current = handDimensions;
  const handsOpacityRef = useRef<number>(handsOpacity);
  handsOpacityRef.current = handsOpacity;
  const lastNonceRef = useRef<number>(-1);
  const fingerStepRef = useRef<MoveExecutionStep | null>(fingerStep);
  fingerStepRef.current = fingerStep;

  const initRotX = show3DHands ? 0.42 : 0.48;
  const initRotY = show3DHands ? -0.32 : -0.62;
  const orbitRef = useRef({ rotX: initRotX, rotY: initRotY, targetX: initRotX, targetY: initRotY });

  const animStateRef = useRef<{
    running: boolean;
    startTime: number;
    duration: number;
    spec: MoveAnimSpec | null;
    attached: THREE.Group[];
    finalStickers: ColorCode[] | null;
  }>({
    running: false,
    startTime: -1,
    duration: 240,
    spec: null,
    attached: [],
    finalStickers: null,
  });

  const applyStickersToMeshes = (cols: ColorCode[]) => {
    const meshes = stickerMeshesRef.current;
    if (meshes.length !== 54) return;
    for (let i = 0; i < 54; i++) {
      const mat = meshes[i].material as THREE.MeshStandardMaterial;
      const meta = COLORS[cols[i]] ?? COLORS.W;
      mat.color.set(meta.hex);
    }
  };

  // Setup Three.js studio scene once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    const initW = Math.max(120, el.clientWidth || 320);
    const initH = Math.max(120, el.clientHeight || height);
    const aspect = initW / initH;
    const camera = new THREE.PerspectiveCamera(34, aspect, 0.1, 140);
    camera.position.set(
      0,
      show3DHandsRef.current ? -0.25 : 0,
      computeCameraZ(aspect, show3DHandsRef.current, handDimRef.current.lengthMm)
    );
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.86;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    // Studio IBL environment map (crisp reflections on UV-coated WRM V11 + subtle skin bounce!)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    // Sculpted cinematic 3-point lighting: deep realistic knuckle/tendon shadows without blowing out skin!
    const hemiLight = new THREE.HemisphereLight(0xffeede, 0x2a1a14, 0.34);
    scene.add(hemiLight);
    const keyLight = new THREE.DirectionalLight(0xfff6ea, 0.88);
    keyLight.position.set(6, 9, 8);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.24);
    fillLight.position.set(-8, 3, 5);
    scene.add(fillLight);
    const rimLight = new THREE.DirectionalLight(0xfed7aa, 0.34);
    rimLight.position.set(-1, -4, -9);
    scene.add(rimLight);

    const orbitGroup = new THREE.Group();
    scene.add(orbitGroup);
    orbitGroupRef.current = orbitGroup;

    const cubeRoot = new THREE.Group();
    orbitGroup.add(cubeRoot);
    cubeRootRef.current = cubeRoot;

    // Solid matte-black internal speedcube core sphere: eliminates hollow gaps at 45° mid-turn!
    const coreGeo = new THREE.SphereGeometry(1.16, 20, 20);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x090c12,
      roughness: 0.72,
      metalness: 0.1,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    cubeRoot.add(coreMesh);

    const pivot = new THREE.Group();
    cubeRoot.add(pivot);
    pivotRef.current = pivot;

    // Build 26 WRM V11 cubies (3.0 units = 55.5 mm, 1 cubie = 18.5 mm)
    const bodyGeo = new THREE.BoxGeometry(0.945, 0.945, 0.945);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x0e1218,
      roughness: 0.36,
      metalness: 0.1,
    });
    const stickerGeo = createRoundedStickerGeometry(0.835, 0.125);

    const cubieMap = new Map<string, THREE.Group>();
    const cubieList: Array<{ group: THREE.Group; pos: [number, number, number] }> = [];

    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          if (x === 0 && y === 0 && z === 0) continue;
          const g = new THREE.Group();
          g.position.set(x, y, z);
          const body = new THREE.Mesh(bodyGeo, bodyMat);
          g.add(body);
          cubeRoot.add(g);
          cubieMap.set(`${x},${y},${z}`, g);
          cubieList.push({ group: g, pos: [x, y, z] });
        }
      }
    }
    cubieGroupsRef.current = cubieList;

    // Attach 54 UV-coated glossy speedcube tiles to their exact cubies
    const meshes: THREE.Mesh[] = new Array(54);
    for (const sc of STICKER_COORDS) {
      const cubie = cubieMap.get(`${sc.pos[0]},${sc.pos[1]},${sc.pos[2]}`)!;
      const mat = new THREE.MeshPhysicalMaterial({
        color: COLORS[stickers[sc.index]]?.hex ?? '#ffffff',
        roughness: 0.2,
        metalness: 0.02,
        clearcoat: 0.65,
        clearcoatRoughness: 0.12,
      });
      const mesh = new THREE.Mesh(stickerGeo, mat);
      const offset = 0.48;
      mesh.position.set(sc.normal[0] * offset, sc.normal[1] * offset, sc.normal[2] * offset);

      if (sc.normal[0] === 1) mesh.rotation.y = Math.PI / 2;
      else if (sc.normal[0] === -1) mesh.rotation.y = -Math.PI / 2;
      else if (sc.normal[1] === 1) mesh.rotation.x = -Math.PI / 2;
      else if (sc.normal[1] === -1) mesh.rotation.x = Math.PI / 2;
      else if (sc.normal[2] === -1) mesh.rotation.y = Math.PI;

      cubie.add(mesh);
      meshes[sc.index] = mesh;
    }
    stickerMeshesRef.current = meshes;

    // Pointer orbit controls
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (!interactive) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      orbitRef.current.targetY += dx * 0.011;
      orbitRef.current.targetX = Math.max(-1.45, Math.min(1.45, orbitRef.current.targetX + dy * 0.011));
    };
    const onPointerUp = () => {
      dragging = false;
    };

    const dom = renderer.domElement;
    dom.style.touchAction = 'none';
    dom.style.cursor = interactive ? 'grab' : 'default';
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    // Crisp Retina ResizeObserver with constant-WRM-V11 framing
    const ro = new ResizeObserver(() => {
      if (!el) return;
      const w = el.clientWidth;
      const h = el.clientHeight || height;
      if (w > 0 && h > 0) {
        const nextAspect = w / h;
        camera.aspect = nextAspect;
        camera.position.z = computeCameraZ(
          nextAspect,
          show3DHandsRef.current,
          handDimRef.current.lengthMm
        );
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h, false);
      }
    });
    ro.observe(el);

    // Render loop
    let rafId = 0;
    const render = (now: number) => {
      rafId = requestAnimationFrame(render);

      const o = orbitRef.current;
      o.rotX += (o.targetX - o.rotX) * 0.16;
      o.rotY += (o.targetY - o.rotY) * 0.16;
      orbitGroup.rotation.set(o.rotX, o.rotY, 0);

      const anim = animStateRef.current;
      if (anim.running && anim.spec && pivotRef.current && cubeRootRef.current) {
        if (anim.startTime < 0) anim.startTime = now;
        const elapsed = Math.max(0, now - anim.startTime);
        const t = Math.min(1, elapsed / anim.duration);
        const eased = 1 - Math.pow(1 - t, 3);
        pivotRef.current.setRotationFromAxisAngle(anim.spec.axis, anim.spec.angle * eased);

        if (handsRef.current && handsRef.current.root.visible) {
          updateRealisticHandsFrame(
            handsRef.current,
            fingerStepRef.current,
            handDimRef.current,
            handsOpacityRef.current,
            t
          );
        }

        if (t >= 1) {
          pivotRef.current.rotation.set(0, 0, 0);
          pivotRef.current.quaternion.identity();
          for (const g of anim.attached) {
            cubeRootRef.current.add(g);
            const orig = cubieGroupsRef.current.find((c) => c.group === g);
            if (orig) {
              g.position.set(orig.pos[0], orig.pos[1], orig.pos[2]);
              g.rotation.set(0, 0, 0);
              g.quaternion.identity();
            }
          }
          anim.attached = [];
          anim.running = false;
          anim.spec = null;
          anim.startTime = -1;
          if (anim.finalStickers) {
            applyStickersToMeshes(anim.finalStickers);
            anim.finalStickers = null;
          }
        }
      } else if (handsRef.current && handsRef.current.root.visible) {
        updateRealisticHandsFrame(
          handsRef.current,
          fingerStepRef.current,
          handDimRef.current,
          handsOpacityRef.current,
          0.72
        );
      }

      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      envTarget.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      bodyGeo.dispose();
      bodyMat.dispose();
      stickerGeo.dispose();
      handsRef.current?.dispose();
      handsRef.current = null;
      meshes.forEach((m) => (m.material as THREE.Material).dispose());
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lazily mount & dynamically update 25-bone photorealistic 3D hands, real-mm size, X-Ray opacity & camera framing
  useEffect(() => {
    if (show3DHands && !handsRef.current && orbitGroupRef.current) {
      const hands = createRealisticHandsSystem(() => {
        if (handsRef.current && handsRef.current.root.visible) {
          updateRealisticHandsFrame(
            handsRef.current,
            fingerStepRef.current,
            handDimRef.current,
            handsOpacityRef.current,
            0.72
          );
        }
      });
      orbitGroupRef.current.add(hands.root);
      handsRef.current = hands;
    }
    if (handsRef.current) {
      handsRef.current.root.visible = show3DHands;
      if (show3DHands && handsRef.current.ready) {
        updateRealisticHandsFrame(
          handsRef.current,
          fingerStepRef.current,
          handDimensions,
          handsOpacity,
          0.72
        );
      }
    }
    if (cameraRef.current) {
      cameraRef.current.position.y = show3DHands ? -0.25 : 0;
      cameraRef.current.position.z = computeCameraZ(
        cameraRef.current.aspect,
        show3DHands,
        handDimensions.lengthMm
      );
      cameraRef.current.updateProjectionMatrix();
    }
  }, [show3DHands, fingerStep, handDimensions, handsOpacity]);

  // View presets
  useEffect(() => {
    if (!viewPreset) return;
    if (viewPreset === 'hands') {
      orbitRef.current.targetX = 0.42;
      orbitRef.current.targetY = -0.32;
    } else if (viewPreset === 'cfop') {
      orbitRef.current.targetX = 0.48;
      orbitRef.current.targetY = -0.62;
    } else if (viewPreset === 'top') {
      orbitRef.current.targetX = 1.24;
      orbitRef.current.targetY = 0;
    } else if (viewPreset === 'bottom') {
      orbitRef.current.targetX = -1.12;
      orbitRef.current.targetY = -0.32;
    } else if (viewPreset === 'back') {
      orbitRef.current.targetX = 0.36;
      orbitRef.current.targetY = 2.78;
    }
  }, [viewPreset]);

  // Update stickers & trigger crisp non-overlapping turn animation ONLY on fresh `activeMove.nonce`!
  useEffect(() => {
    const anim = animStateRef.current;
    if (anim.running && pivotRef.current && cubeRootRef.current) {
      pivotRef.current.rotation.set(0, 0, 0);
      pivotRef.current.quaternion.identity();
      for (const g of anim.attached) {
        cubeRootRef.current.add(g);
        const orig = cubieGroupsRef.current.find((c) => c.group === g);
        if (orig) {
          g.position.set(orig.pos[0], orig.pos[1], orig.pos[2]);
          g.rotation.set(0, 0, 0);
          g.quaternion.identity();
        }
      }
      anim.attached = [];
      anim.running = false;
      anim.spec = null;
      anim.startTime = -1;
    }

    const isFreshMove = Boolean(activeMove && activeMove.move && activeMove.nonce !== lastNonceRef.current);

    if (isFreshMove && activeMove && pivotRef.current && cubeRootRef.current) {
      const parsed = parseAlg(activeMove.move);
      if (parsed.length === 1) {
        lastNonceRef.current = activeMove.nonce;
        const inv = new CubeState(stickers).applyMove(
          parsed[0].base,
          ((4 - parsed[0].amount) % 4) as 1 | 2 | 3
        );
        applyStickersToMeshes(inv.stickers);

        const spec = getMoveAnimSpec(parsed[0]);
        const attached: THREE.Group[] = [];
        pivotRef.current.rotation.set(0, 0, 0);
        pivotRef.current.quaternion.identity();
        for (const c of cubieGroupsRef.current) {
          if (spec.filter(c.pos[0], c.pos[1], c.pos[2])) {
            pivotRef.current.add(c.group);
            attached.push(c.group);
          }
        }
        anim.running = true;
        anim.startTime = -1;
        anim.duration = Math.max(120, animationDurationMs);
        anim.spec = spec;
        anim.attached = attached;
        anim.finalStickers = stickers.slice();
        return;
      }
    }

    applyStickersToMeshes(stickers);
  }, [stickers, activeMove, animationDurationMs]);

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className={`w-full select-none ${className}`}
      aria-label="3D Rubik Cube Viewer"
    />
  );
};
