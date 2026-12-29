import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CubeState, getStickerCoords, parseAlg } from '../cube/cubeState';
import type { BaseMove, ParsedMove } from '../cube/cubeState';
import { COLORS } from '../cube/types';
import type { ColorCode } from '../cube/types';

interface Cube3DProps {
  stickers: ColorCode[];
  /** Optional single move to animate smoothly from `stickers` before snapping to next state */
  activeMove?: { move: string; nonce: number } | null;
  animationDurationMs?: number;
  className?: string;
  height?: number;
  interactive?: boolean;
  /** Optional preset viewing angle trigger */
  viewPreset?: 'cfop' | 'top' | 'bottom' | 'back' | null;
}

const STICKER_COORDS = getStickerCoords();

function createRoundedStickerGeometry(size: number, radius: number): THREE.ShapeGeometry {
  const s = size / 2;
  const r = Math.min(radius, s * 0.4);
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
  return new THREE.ShapeGeometry(shape, 5);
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

export const Cube3D: React.FC<Cube3DProps> = ({
  stickers,
  activeMove = null,
  animationDurationMs = 260,
  className = '',
  height = 320,
  interactive = true,
  viewPreset = null,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stickerMeshesRef = useRef<THREE.Mesh[]>([]);
  const cubieGroupsRef = useRef<Array<{ group: THREE.Group; pos: [number, number, number] }>>([]);
  const pivotRef = useRef<THREE.Group | null>(null);
  const cubeRootRef = useRef<THREE.Group | null>(null);
  const orbitRef = useRef({ rotX: 0.48, rotY: -0.62, targetX: 0.48, targetY: -0.62 });
  const animStateRef = useRef<{
    running: boolean;
    startTime: number;
    duration: number;
    spec: MoveAnimSpec | null;
    attached: THREE.Group[];
    finalStickers: ColorCode[] | null;
  }>({
    running: false,
    startTime: 0,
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

  // Setup Three.js scene once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, el.clientWidth / (el.clientHeight || height), 0.1, 100);
    camera.position.set(0, 0, 8.6);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(el.clientWidth, el.clientHeight || height);
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    // Studio lighting
    const ambient = new THREE.AmbientLight(0xffffff, 0.85);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.72);
    keyLight.position.set(5, 8, 9);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.35);
    rimLight.position.set(-6, -4, -6);
    scene.add(rimLight);

    const orbitGroup = new THREE.Group();
    scene.add(orbitGroup);

    const cubeRoot = new THREE.Group();
    orbitGroup.add(cubeRoot);
    cubeRootRef.current = cubeRoot;

    const pivot = new THREE.Group();
    cubeRoot.add(pivot);
    pivotRef.current = pivot;

    // Build 26 cubies
    const bodyGeo = new THREE.BoxGeometry(0.94, 0.94, 0.94);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x0f131a,
      roughness: 0.42,
      metalness: 0.12,
    });
    const stickerGeo = createRoundedStickerGeometry(0.81, 0.11);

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

    // Attach 54 stickers to their exact cubies
    const meshes: THREE.Mesh[] = new Array(54);
    for (const sc of STICKER_COORDS) {
      const cubie = cubieMap.get(`${sc.pos[0]},${sc.pos[1]},${sc.pos[2]}`)!;
      const mat = new THREE.MeshStandardMaterial({
        color: COLORS[stickers[sc.index]]?.hex ?? '#ffffff',
        roughness: 0.22,
        metalness: 0.04,
      });
      const mesh = new THREE.Mesh(stickerGeo, mat);
      const offset = 0.478;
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

    // ResizeObserver
    const ro = new ResizeObserver(() => {
      if (!el) return;
      const w = el.clientWidth;
      const h = el.clientHeight || height;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    ro.observe(el);

    // Render loop
    let rafId = 0;
    const render = (now: number) => {
      rafId = requestAnimationFrame(render);

      // Smooth orbit damping
      const o = orbitRef.current;
      o.rotX += (o.targetX - o.rotX) * 0.16;
      o.rotY += (o.targetY - o.rotY) * 0.16;
      orbitGroup.rotation.set(o.rotX, o.rotY, 0);

      // Step move animation if running
      const anim = animStateRef.current;
      if (anim.running && anim.spec && pivotRef.current && cubeRootRef.current) {
        const elapsed = now - anim.startTime;
        const t = Math.min(1, elapsed / anim.duration);
        // Cubic ease-out
        const eased = 1 - Math.pow(1 - t, 3);
        pivotRef.current.setRotationFromAxisAngle(anim.spec.axis, anim.spec.angle * eased);

        if (t >= 1) {
          // Detach cubies back to cubeRoot cleanly at exact integer positions
          pivotRef.current.rotation.set(0, 0, 0);
          for (const g of anim.attached) {
            cubeRootRef.current.add(g);
            const orig = cubieGroupsRef.current.find((c) => c.group === g);
            if (orig) {
              g.position.set(orig.pos[0], orig.pos[1], orig.pos[2]);
              g.rotation.set(0, 0, 0);
            }
          }
          anim.attached = [];
          anim.running = false;
          anim.spec = null;
          if (anim.finalStickers) {
            applyStickersToMeshes(anim.finalStickers);
            anim.finalStickers = null;
          }
        }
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
      bodyGeo.dispose();
      bodyMat.dispose();
      stickerGeo.dispose();
      meshes.forEach((m) => (m.material as THREE.Material).dispose());
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // View presets
  useEffect(() => {
    if (!viewPreset) return;
    if (viewPreset === 'cfop') {
      orbitRef.current.targetX = 0.48;
      orbitRef.current.targetY = -0.62;
    } else if (viewPreset === 'top') {
      orbitRef.current.targetX = 1.28;
      orbitRef.current.targetY = 0;
    } else if (viewPreset === 'bottom') {
      orbitRef.current.targetX = -1.15;
      orbitRef.current.targetY = -0.5;
    } else if (viewPreset === 'back') {
      orbitRef.current.targetX = 0.45;
      orbitRef.current.targetY = 2.52;
    }
  }, [viewPreset]);

  // Update stickers when no animation is running (or trigger smooth turn animation!)
  useEffect(() => {
    const anim = animStateRef.current;
    // Cancel any ongoing animation first
    if (anim.running && pivotRef.current && cubeRootRef.current) {
      pivotRef.current.rotation.set(0, 0, 0);
      for (const g of anim.attached) {
        cubeRootRef.current.add(g);
        const orig = cubieGroupsRef.current.find((c) => c.group === g);
        if (orig) {
          g.position.set(orig.pos[0], orig.pos[1], orig.pos[2]);
          g.rotation.set(0, 0, 0);
        }
      }
      anim.attached = [];
      anim.running = false;
    }

    if (activeMove && activeMove.move && pivotRef.current && cubeRootRef.current) {
      const parsed = parseAlg(activeMove.move);
      if (parsed.length === 1) {
        // Show pre-move stickers, animate turn, then snap to post-move stickers!
        const inv = new CubeState(stickers).applyMove(
          parsed[0].base,
          ((4 - parsed[0].amount) % 4) as 1 | 2 | 3
        );
        applyStickersToMeshes(inv.stickers);

        const spec = getMoveAnimSpec(parsed[0]);
        const attached: THREE.Group[] = [];
        pivotRef.current.rotation.set(0, 0, 0);
        for (const c of cubieGroupsRef.current) {
          if (spec.filter(c.pos[0], c.pos[1], c.pos[2])) {
            pivotRef.current.add(c.group);
            attached.push(c.group);
          }
        }
        anim.running = true;
        anim.startTime = performance.now();
        anim.duration = animationDurationMs;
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
