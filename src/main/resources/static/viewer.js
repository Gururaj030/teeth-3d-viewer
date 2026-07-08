import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

let renderer, scene, camera, controls, transform;
let currentObject = null;
let fitState = null;
let selectable = [];          // meshes that can be picked
let selection = [];           // currently selected mesh(es)
let selGroup = null;          // temp pivot group used for multi-selection
let originalTransforms = [];  // { mesh, pos, quat, scale } for reset
let selectionListener = null;

// Gum (gingiva) skinning: nearby gum vertices follow a moved tooth, weight
// fading to 0 a few tooth-widths away, so the tissue stretches to close the
// socket instead of leaving a hole. See buildGumSkin() / applyGumSkinForTooth().
let gumSkin = null;       // { gum, fullBindPositions, byTooth: Map<Mesh, {indices, weights, bindPositions}> }
let gumDirtyTooth = null; // tooth pending a gum-shape update, applied once per rendered frame

const HILITE = new THREE.Color(0x3e9bd6);   // subtle blue tint on the selected surface (matches UI brand blue)
const OUTLINE_COLOR = 0x2c7fb0;             // bright blue selection border (matches UI brand-dark)

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let down = null, moved = false;

export function initViewer(container) {
	scene = new THREE.Scene();

	camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100000);
	camera.position.set(0, 0, 120);

	renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
	renderer.setPixelRatio(window.devicePixelRatio);
	renderer.setSize(container.clientWidth, container.clientHeight);
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.05;
	container.appendChild(renderer.domElement);

	// Soft studio environment for realistic reflections on enamel & gum.
	const pmrem = new THREE.PMREMGenerator(renderer);
	scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

	controls = new OrbitControls(camera, renderer.domElement);
	controls.enableDamping = true;
	controls.dampingFactor = 0.08;

	transform = new TransformControls(camera, renderer.domElement);
	transform.setSize(0.9);
	transform.addEventListener('dragging-changed', (e) => { controls.enabled = !e.value; });
	// live-update the readout (dimensions) as the user moves/scales
	transform.addEventListener('objectChange', () => {
		if (gumSkin && gumSkin.byTooth.has(transform.object)) gumDirtyTooth = transform.object;
		if (selectionListener) selectionListener(buildInfo());
	});
	scene.add(transform);

	scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4450, 0.5));
	const key = new THREE.DirectionalLight(0xffffff, 1.1);
	key.position.set(0.6, 1.2, 0.8);
	camera.add(key);
	const fill = new THREE.DirectionalLight(0xfff2ec, 0.5);
	fill.position.set(-0.8, 0.2, 0.6);
	camera.add(fill);
	scene.add(camera);

	// picking
	const el = renderer.domElement;
	el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; moved = false; });
	el.addEventListener('pointermove', (e) => {
		if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) moved = true;
	});
	el.addEventListener('pointerup', (e) => {
		if (moved || transform.dragging) return;
		pick(e, container);
	});

	const resize = () => {
		const w = container.clientWidth, h = container.clientHeight;
		if (!w || !h) return;
		camera.aspect = w / h; camera.updateProjectionMatrix();
		renderer.setSize(w, h);
	};
	window.addEventListener('resize', resize);
	new ResizeObserver(resize).observe(container);

	(function animate() {
		requestAnimationFrame(animate);
		controls.update();
		if (gumDirtyTooth) { applyGumSkinForTooth(gumDirtyTooth); gumDirtyTooth = null; }
		renderer.render(scene, camera);
	})();
}

function pick(e, container) {
	const rect = container.getBoundingClientRect();
	pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
	pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
	raycaster.setFromCamera(pointer, camera);
	const hits = raycaster.intersectObjects(selectable, false);
	if (hits.length) setSelection([hits[0].object]);
	else deselect();
}

/** Select one or more meshes. A single sub-part attaches the gizmo directly;
 *  multiple parts are gathered under a temporary pivot group at their centre. */
function setSelection(meshes) {
	deselect();
	if (!meshes.length) return;
	selection = meshes.slice();
	selection.forEach(highlight);

	const single = selection[0];
	if (selection.length === 1 && single === currentObject) {
		// whole single-mesh model
		transform.attach(single);
	} else if (selection.length === 1) {
		transform.attach(single);
	} else {
		// multi-select: reparent all into a pivot group centred on the group bbox
		const box = new THREE.Box3();
		selection.forEach((m) => box.expandByObject(m));
		selGroup = new THREE.Group();
		selGroup.position.copy(box.getCenter(new THREE.Vector3()));
		scene.add(selGroup);
		selection.forEach((m) => selGroup.attach(m)); // keeps world transform
		transform.attach(selGroup);
	}
	if (selectionListener) selectionListener(buildInfo());
}

/** Select every tooth (excludes the gum). */
export function selectAllTeeth() {
	if (selectable.length) setSelection(selectable);
}

export function deselect() {
	selection.forEach(unhighlight);
	transform.detach();
	if (selGroup) {
		// reparent teeth back to the model, preserving their edited world transforms
		selection.forEach((m) => currentObject.attach(m));
		scene.remove(selGroup);
		selGroup = null;
	}
	selection = [];
	if (selectionListener) selectionListener(null);
}

function highlight(m) {
	if (m.material && m.material.emissive) {
		m.material.emissive.copy(HILITE);
		m.material.emissiveIntensity = 0.22;
	}
	addOutline(m);
}
function unhighlight(m) {
	if (m.material && m.material.emissive) {
		m.material.emissive.setHex(0x000000);
		m.material.emissiveIntensity = 1;
	}
	removeOutline(m);
}

// Inverted-hull outline: a slightly enlarged blue shell rendered back-faces-only,
// so a crisp blue border shows around the selected mesh's silhouette.
function addOutline(m) {
	if (m.userData.outline) return;
	const om = new THREE.Mesh(
		m.geometry,
		new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide, depthWrite: false }),
	);
	om.scale.setScalar(1.05);   // 5% larger shell → even blue border around the part
	om.renderOrder = 1;
	om.userData.isOutline = true;
	m.add(om);
	m.userData.outline = om;
}
function removeOutline(m) {
	const om = m.userData.outline;
	if (om) { m.remove(om); om.material.dispose(); m.userData.outline = null; }
}

/** Intrinsic size of a mesh (orientation-independent): geometry extent × world scale. */
function meshDims(m) {
	if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
	const s = m.geometry.boundingBox.getSize(new THREE.Vector3());
	const ws = m.getWorldScale(new THREE.Vector3());
	return { x: s.x * Math.abs(ws.x), y: s.y * Math.abs(ws.y), z: s.z * Math.abs(ws.z) };
}

/** Describe the current selection for the UI (name/count + dimensions in model units). */
function buildInfo() {
	if (!selection.length) return null;
	if (selection.length === 1) {
		const m = selection[0];
		return { type: 'single', name: m.name || 'part', count: 1, dims: meshDims(m) };
	}
	const box = new THREE.Box3();
	selection.forEach((m) => box.expandByObject(m));
	const s = box.getSize(new THREE.Vector3());
	return { type: 'all', name: 'All teeth', count: selection.length, dims: { x: s.x, y: s.y, z: s.z } };
}

export function onSelectionChange(cb) { selectionListener = cb; }
export function setTransformMode(mode) { transform.setMode(mode); } // translate | rotate | scale

export function resetParts() {
	for (const o of originalTransforms) {
		o.mesh.position.copy(o.pos);
		o.mesh.quaternion.copy(o.quat);
		o.mesh.scale.copy(o.scale);
	}
	if (gumSkin) {
		gumSkin.gum.geometry.attributes.position.array.set(gumSkin.fullBindPositions);
		gumSkin.gum.geometry.attributes.position.needsUpdate = true;
		gumSkin.gum.geometry.computeVertexNormals();
	}
}

/** Bind each gum vertex to its nearest tooth (within a falloff radius derived
 *  from the average tooth footprint) so moving that tooth later drags the
 *  bound gum vertices along, weighted by proximity — closing the socket
 *  instead of leaving a hole. Runs once per model load. */
function buildGumSkin(gum, teeth) {
	if (!gum || !teeth.length) return null;
	gum.updateMatrixWorld(true);
	teeth.forEach((t) => { t.updateMatrix(); t.updateMatrixWorld(true); t.userData.bindMatrix = t.matrix.clone(); });

	const gPos = gum.geometry.attributes.position;
	const fullBindPositions = new Float32Array(gPos.array);

	// Falloff radius: ~0.6x the average tooth footprint, roughly matching a
	// real interdental gum-margin width regardless of the file's units.
	const box = new THREE.Box3().setFromObject(gum);
	teeth.forEach((t) => box.expandByObject(t));
	const maxDim = box.getSize(new THREE.Vector3()).length();
	const R = Math.max((maxDim / teeth.length) * 0.6, 1e-6);
	const cell = R;
	const cellKey = (x, y, z) => `${Math.floor(x / cell)}_${Math.floor(y / cell)}_${Math.floor(z / cell)}`;

	// Real clinical scans pack far more vertices than a falloff radius of a
	// few mm needs to resolve — cap the sampled tooth points so binding stays
	// fast (sub-second) regardless of source scan density.
	const SAMPLE_BUDGET = 40000;
	let totalToothVerts = 0;
	teeth.forEach((t) => { totalToothVerts += t.geometry.attributes.position.count; });
	const stride = Math.max(1, Math.floor(totalToothVerts / SAMPLE_BUDGET));

	// Spatial hash of every tooth's (sampled) vertices, in gum-local space.
	const gumInv = new THREE.Matrix4().copy(gum.matrixWorld).invert();
	const grid = new Map();
	const tmp = new THREE.Vector3();
	teeth.forEach((tooth, ti) => {
		const m = new THREE.Matrix4().multiplyMatrices(gumInv, tooth.matrixWorld);
		const tPos = tooth.geometry.attributes.position;
		for (let i = 0; i < tPos.count; i += stride) {
			tmp.fromBufferAttribute(tPos, i).applyMatrix4(m);
			const k = cellKey(tmp.x, tmp.y, tmp.z);
			let arr = grid.get(k);
			if (!arr) { arr = []; grid.set(k, arr); }
			arr.push(ti, tmp.x, tmp.y, tmp.z);
		}
	});

	// For every gum vertex, find the nearest tooth within R and record a
	// smoothstep falloff weight (1 at the boundary, 0 at distance R).
	const byToothIdx = new Map(); // toothIndex -> { indices: number[], weights: number[] }
	const gv = new THREE.Vector3();
	for (let i = 0; i < gPos.count; i++) {
		gv.fromBufferAttribute(gPos, i);
		const cx = Math.floor(gv.x / cell), cy = Math.floor(gv.y / cell), cz = Math.floor(gv.z / cell);
		let bestTi = -1, bestD2 = Infinity;
		for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
			const arr = grid.get(`${cx + dx}_${cy + dy}_${cz + dz}`);
			if (!arr) continue;
			for (let j = 0; j < arr.length; j += 4) {
				const ddx = gv.x - arr[j + 1], ddy = gv.y - arr[j + 2], ddz = gv.z - arr[j + 3];
				const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
				if (d2 < bestD2) { bestD2 = d2; bestTi = arr[j]; }
			}
		}
		if (bestTi < 0 || bestD2 > R * R) continue;
		const t = Math.max(0, 1 - Math.sqrt(bestD2) / R);
		const w = t * t * (3 - 2 * t); // smoothstep
		let rec = byToothIdx.get(bestTi);
		if (!rec) { rec = { indices: [], weights: [] }; byToothIdx.set(bestTi, rec); }
		rec.indices.push(i);
		rec.weights.push(w);
	}

	// Freeze bind positions for just the affected gum vertices, keyed by tooth mesh.
	const byTooth = new Map();
	for (const [ti, rec] of byToothIdx) {
		const bp = new Float32Array(rec.indices.length * 3);
		rec.indices.forEach((vi, k) => {
			bp[k * 3] = fullBindPositions[vi * 3];
			bp[k * 3 + 1] = fullBindPositions[vi * 3 + 1];
			bp[k * 3 + 2] = fullBindPositions[vi * 3 + 2];
		});
		byTooth.set(teeth[ti], { indices: Int32Array.from(rec.indices), weights: Float32Array.from(rec.weights), bindPositions: bp });
	}

	return { gum, fullBindPositions, byTooth };
}

/** Re-drag the gum vertices bound to `tooth` to follow its current transform,
 *  blended between its bind pose (weight 0) and fully-transformed (weight 1). */
function applyGumSkinForTooth(tooth) {
	const rec = gumSkin && gumSkin.byTooth.get(tooth);
	if (!rec) return;
	tooth.updateMatrix();
	const delta = new THREE.Matrix4().multiplyMatrices(tooth.matrix, new THREE.Matrix4().copy(tooth.userData.bindMatrix).invert());
	const gPos = gumSkin.gum.geometry.attributes.position;
	const { indices, weights, bindPositions } = rec;
	const bindP = new THREE.Vector3(), moved = new THREE.Vector3();
	for (let k = 0; k < indices.length; k++) {
		bindP.set(bindPositions[k * 3], bindPositions[k * 3 + 1], bindPositions[k * 3 + 2]);
		moved.copy(bindP).applyMatrix4(delta).lerp(bindP, 1 - weights[k]);
		gPos.setXYZ(indices[k], moved.x, moved.y, moved.z);
	}
	gPos.needsUpdate = true;
	gumSkin.gum.geometry.computeVertexNormals();
}

export function loadScan(url, format) {
	clearCurrent();
	const fmt = (format || '').toLowerCase();
	return new Promise((resolve, reject) => {
		const onErr = (err) => reject(err);
		if (fmt === 'stl') {
			new STLLoader().load(url, (g) => { finish(new THREE.Mesh(smooth(g), materialFor('bone'))); resolve(); }, undefined, onErr);
		} else if (fmt === 'ply') {
			new PLYLoader().load(url, (g) => {
				const vc = !!g.getAttribute('color');
				finish(new THREE.Mesh(smooth(g), vc ? vertexColorMat() : materialFor('bone'))); resolve();
			}, undefined, onErr);
		} else if (fmt === 'obj') {
			new OBJLoader().load(url, (group) => {
				group.traverse((c) => { if (c.isMesh) { c.geometry.computeVertexNormals(); c.material = materialFor(c.name); } });
				finish(group); resolve();
			}, undefined, onErr);
		} else if (fmt === 'glb' || fmt === 'gltf') {
			new GLTFLoader().load(url, (gltf) => { finish(gltf.scene); resolve(); }, undefined, onErr);
		} else reject(new Error('Unsupported format: ' + fmt));
	});
}

function smooth(g) { g.computeVertexNormals(); return g; }

// Pick a realistic material from a mesh/object name: pink gum, white enamel,
// ivory bone as the fallback. Each call returns a fresh material so a single
// mesh can be highlighted without affecting the others.
function materialFor(name) {
	const n = (name || '').toLowerCase();
	if (n.includes('gum') || n.includes('gingiva')) {
		return new THREE.MeshPhysicalMaterial({
			color: 0xd07d76, roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.5,
			sheen: 0.4, sheenColor: new THREE.Color(0xff9a90), side: THREE.DoubleSide,
		});
	}
	if (/tooth|teeth|incisor|canine|premolar|molar|crown|enamel/.test(n)) {
		return new THREE.MeshPhysicalMaterial({
			color: 0xf3efe4, roughness: 0.28, clearcoat: 0.5, clearcoatRoughness: 0.28,
			metalness: 0.0, side: THREE.DoubleSide,
		});
	}
	// bone / single-mesh scans (e.g. the real mandible cast) → warm ivory
	return new THREE.MeshPhysicalMaterial({
		color: 0xe9e0cd, roughness: 0.42, clearcoat: 0.2, clearcoatRoughness: 0.45, side: THREE.DoubleSide,
	});
}

function vertexColorMat() {
	return new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.5, side: THREE.DoubleSide });
}

function finish(object) {
	scene.add(object);
	currentObject = object;

	// For flat multi-mesh models (our OBJ arches) and single meshes, move each
	// part's geometry onto its own centroid so the gizmo + rotate/scale pivot
	// sit on the tooth itself, not the arch centre.
	const parts = [];
	object.traverse((c) => { if (c.isMesh) parts.push(c); });
	// Give each mesh its own material instance so one part can be highlighted
	// without affecting others (glTF shares materials across meshes by default).
	for (const m of parts) {
		if (m.material) m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone();
	}
	const flat = parts.every((m) => m === object || m.parent === object);
	if (flat) {
		for (const m of parts) {
			if (!m.geometry) continue;
			m.geometry.computeBoundingBox();
			const cc = new THREE.Vector3();
			m.geometry.boundingBox.getCenter(cc);
			m.geometry.translate(-cc.x, -cc.y, -cc.z);
			m.position.add(cc);
		}
	}

	// recenter the whole model at the origin
	const box = new THREE.Box3().setFromObject(object);
	const center = box.getCenter(new THREE.Vector3());
	object.position.sub(center);

	// collect selectable meshes (exclude gum), record originals
	selectable = []; originalTransforms = [];
	object.traverse((c) => {
		if (c.isMesh) {
			if ((c.name || '').toLowerCase() !== 'gum') selectable.push(c);
			originalTransforms.push({
				mesh: c, pos: c.position.clone(), quat: c.quaternion.clone(), scale: c.scale.clone(),
			});
		}
	});
	// if it's a single-mesh model, allow selecting the whole thing
	if (selectable.length === 0) {
		object.traverse((c) => { if (c.isMesh) selectable.push(c); });
	}

	const gumMesh = parts.find((m) => (m.name || '').toLowerCase() === 'gum');
	gumSkin = gumMesh ? buildGumSkin(gumMesh, selectable) : null;
	gumDirtyTooth = null;

	const rc = new THREE.Box3().setFromObject(object);
	const size = rc.getSize(new THREE.Vector3());
	const maxDim = Math.max(size.x, size.y, size.z) || 1;
	const dist = (maxDim / 2) / Math.tan((camera.fov * Math.PI / 180) / 2) * 1.7;
	fitState = { center: new THREE.Vector3(0, 0, 0), distance: dist };
	camera.near = dist / 1000; camera.far = dist * 1000; camera.updateProjectionMatrix();
	applyView('front');
}

function clearCurrent() {
	deselect();
	if (!currentObject) return;
	scene.remove(currentObject);
	currentObject.traverse((c) => {
		if (c.geometry) c.geometry.dispose();
		if (c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => m.dispose());
	});
	currentObject = null; selectable = []; fitState = null;
	gumSkin = null; gumDirtyTooth = null;
}

/** Move the camera to a named preset angle. By default snaps to the original
 *  fitted distance; pass `preserveZoom: true` to keep the current zoom level
 *  (used when switching angles via the view tabs, as opposed to Reset view). */
export function applyView(view, { preserveZoom = false } = {}) {
	if (!fitState) return;
	const c = fitState.center;
	const d = preserveZoom ? camera.position.distanceTo(c) : fitState.distance;
	const dirs = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0] };
	const dir = dirs[view] || dirs.front;
	camera.position.set(c.x + dir[0] * d, c.y + dir[1] * d, c.z + dir[2] * d);
	camera.up.set(0, 1, 0);
	if (view === 'top') camera.up.set(0, 0, -1);
	if (view === 'bottom') camera.up.set(0, 0, 1);
	controls.target.copy(c); camera.lookAt(c); controls.update();
}

export function resetView() { applyView('front'); }

/** Dolly the camera toward/away from the current orbit target.
 *  factor < 1 zooms in (moves closer), factor > 1 zooms out. */
export function zoomBy(factor) {
	const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
	const dist = Math.min(Math.max(offset.length() * factor, 1e-6), 1e9);
	offset.setLength(dist);
	camera.position.copy(controls.target).add(offset);
	controls.update();
}

export function setWireframe(on) {
	if (!currentObject) return;
	currentObject.traverse((c) => {
		if (c.isMesh) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => { m.wireframe = on; });
	});
}

export function hasSelectableParts() { return selectable.length > 1; }
