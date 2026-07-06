import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

let renderer, scene, camera, controls, transform;
let currentObject = null;
let fitState = null;
let selectable = [];          // meshes that can be picked
let selected = null;          // currently selected mesh
let originalTransforms = [];  // { mesh, pos, quat, scale } for reset
let selectionListener = null;

const BASE_COLOR = 0xdcd6c8;
const HILITE = new THREE.Color(0x39d0c4);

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
	container.appendChild(renderer.domElement);

	controls = new OrbitControls(camera, renderer.domElement);
	controls.enableDamping = true;
	controls.dampingFactor = 0.08;

	transform = new TransformControls(camera, renderer.domElement);
	transform.setSize(0.9);
	transform.addEventListener('dragging-changed', (e) => { controls.enabled = !e.value; });
	scene.add(transform);

	scene.add(new THREE.HemisphereLight(0xffffff, 0x2a3340, 1.15));
	const key = new THREE.DirectionalLight(0xffffff, 1.5);
	key.position.set(1, 1.4, 1);
	camera.add(key);
	const rim = new THREE.DirectionalLight(0x88aaff, 0.5);
	rim.position.set(-1, 0.5, -1);
	camera.add(rim);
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
		renderer.render(scene, camera);
	})();
}

function pick(e, container) {
	const rect = container.getBoundingClientRect();
	pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
	pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
	raycaster.setFromCamera(pointer, camera);
	const hits = raycaster.intersectObjects(selectable, false);
	if (hits.length) selectMesh(hits[0].object);
	else deselect();
}

function selectMesh(mesh) {
	if (selected === mesh) return;
	clearHighlight();
	selected = mesh;
	mesh.material.emissive.copy(HILITE);
	mesh.material.emissiveIntensity = 0.55;
	transform.attach(mesh);
	if (selectionListener) selectionListener(mesh.name || 'part');
}

export function deselect() {
	clearHighlight();
	transform.detach();
	selected = null;
	if (selectionListener) selectionListener(null);
}

function clearHighlight() {
	if (selected && selected.material && selected.material.emissive) {
		selected.material.emissive.setHex(0x000000);
		selected.material.emissiveIntensity = 1;
	}
}

export function onSelectionChange(cb) { selectionListener = cb; }
export function setTransformMode(mode) { transform.setMode(mode); } // translate | rotate | scale

export function resetParts() {
	for (const o of originalTransforms) {
		o.mesh.position.copy(o.pos);
		o.mesh.quaternion.copy(o.quat);
		o.mesh.scale.copy(o.scale);
	}
}

export function loadScan(url, format) {
	clearCurrent();
	const fmt = (format || '').toLowerCase();
	return new Promise((resolve, reject) => {
		const onErr = (err) => reject(err);
		if (fmt === 'stl') {
			new STLLoader().load(url, (g) => { finish(new THREE.Mesh(smooth(g), mat())); resolve(); }, undefined, onErr);
		} else if (fmt === 'ply') {
			new PLYLoader().load(url, (g) => {
				const vc = !!g.getAttribute('color');
				finish(new THREE.Mesh(smooth(g), mat(vc))); resolve();
			}, undefined, onErr);
		} else if (fmt === 'obj') {
			new OBJLoader().load(url, (group) => {
				group.traverse((c) => { if (c.isMesh) { c.geometry.computeVertexNormals(); c.material = mat(); } });
				finish(group); resolve();
			}, undefined, onErr);
		} else if (fmt === 'glb' || fmt === 'gltf') {
			new GLTFLoader().load(url, (gltf) => { finish(gltf.scene); resolve(); }, undefined, onErr);
		} else reject(new Error('Unsupported format: ' + fmt));
	});
}

function smooth(g) { g.computeVertexNormals(); return g; }
function mat(vertexColors = false) {
	return new THREE.MeshStandardMaterial({
		color: vertexColors ? 0xffffff : BASE_COLOR,
		vertexColors, roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide,
	});
}

function finish(object) {
	scene.add(object);
	currentObject = object;

	// For flat multi-mesh models (our OBJ arches) and single meshes, move each
	// part's geometry onto its own centroid so the gizmo + rotate/scale pivot
	// sit on the tooth itself, not the arch centre.
	const parts = [];
	object.traverse((c) => { if (c.isMesh) parts.push(c); });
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
}

export function applyView(view) {
	if (!fitState) return;
	const d = fitState.distance, c = fitState.center;
	const dirs = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0] };
	const dir = dirs[view] || dirs.front;
	camera.position.set(c.x + dir[0] * d, c.y + dir[1] * d, c.z + dir[2] * d);
	camera.up.set(0, 1, 0);
	if (view === 'top') camera.up.set(0, 0, -1);
	if (view === 'bottom') camera.up.set(0, 0, 1);
	controls.target.copy(c); camera.lookAt(c); controls.update();
}

export function resetView() { applyView('front'); }

export function setWireframe(on) {
	if (!currentObject) return;
	currentObject.traverse((c) => {
		if (c.isMesh) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => { m.wireframe = on; });
	});
}

export function hasSelectableParts() { return selectable.length > 1; }
