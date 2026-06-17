// ==========================================
// NEON ARENA - 3D FPS GAME ENGINE
// ==========================================

// --- Game State Variables ---
let gameState = 'MENU'; // MENU, PLAYING, GAMEOVER
let lastTime = 0;
let playerHealth = 100;
const maxPlayerHealth = 100;
let ammo = 10;
const maxAmmo = 10;
let reloadTimer = 0;
const reloadDuration = 1.2; // seconds
let shootCooldown = 0.25; // seconds
let shootTimer = 0;

// Scoring & Stats
let startTime = 0;
let statsTimeElapsed = 0;
let shotsFired = 0;
let shotsHit = 0;

// Bounding & Physics
const playerPos = new THREE.Vector3(0, 1.6, 35);
let cameraRotationY = 0; // Yaw angle (look left/right)
let cameraRotationX = 0; // Pitch angle (look up/down)
let shakeIntensity = 0;
const playerVelocity = new THREE.Vector3(0, 0, 0);
let weaponGroup;
let muzzleFlashLight;
let weaponRecoil = 0.0;
let muzzleFlashTimer = 0.0;

// Arena bounds & obstacles
const ARENA_LIMIT = 47.0; // boundary check limit
const pillars = [
    { x: -18, z: -18, size: 3.5, height: 12 },
    { x: 18, z: -18, size: 3.5, height: 12 },
    { x: -18, z: 18, size: 3.5, height: 12 },
    { x: 18, z: 18, size: 3.5, height: 12 }
];

// Enemy Variables
let enemyAlive = true;
let enemyHealth = 100;
let enemyState = 'PATROL'; // PATROL, CHASE, ATTACK
let enemySpeed = 9.0;
const enemyPos = new THREE.Vector3(0, 1.8, -30);
let patrolTarget = new THREE.Vector3();
let patrolWaitTimer = 0;
let enemyShootTimer = 0;
const enemyShootCooldown = 1.6; // time between enemy shots
let enemyHitFlashTimer = 0;

// Pools for dynamic objects
const lasers = [];
const particles = [];

// Three.js Core Objects
let scene, camera, renderer;
let enemyGroup;
let enemyBodyMaterial, enemyVisorMaterial, enemyThruster;
let dirLight, playerPointLight, enemyPointLight;

// Keyboard input state
const keys = {};

// ==========================================
// AUDIO SYNTHESIZER MODULE (Web Audio API)
// ==========================================
class SoundSystem {
    constructor() {
        this.ctx = null;
        this.ambientOsc = null;
        this.ambientGain = null;
        this.lfo = null;
    }
    
    init() {
        if (this.ctx) return;
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.startAmbient();
    }
    
    startAmbient() {
        if (!this.ctx) return;
        
        // Looping synth drone
        this.ambientOsc = this.ctx.createOscillator();
        this.ambientGain = this.ctx.createGain();
        
        this.ambientOsc.type = 'sawtooth';
        this.ambientOsc.frequency.value = 55; // Low A1 note
        
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 110;
        
        this.ambientGain.gain.value = 0.08; // quiet bg volume
        
        this.ambientOsc.connect(filter);
        filter.connect(this.ambientGain);
        this.ambientGain.connect(this.ctx.destination);
        this.ambientOsc.start();
        
        // Pulsing Filter LFO
        this.lfo = this.ctx.createOscillator();
        const lfoGain = this.ctx.createGain();
        this.lfo.frequency.value = 0.25; // 4 second cycle
        lfoGain.gain.value = 40;
        
        this.lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        this.lfo.start();
    }
    
    stopAmbient() {
        try {
            if (this.ambientOsc) this.ambientOsc.stop();
            if (this.lfo) this.lfo.stop();
        } catch(e) {}
    }
    
    playLaser(isPlayer) {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        
        osc.type = isPlayer ? 'sawtooth' : 'square';
        osc.frequency.setValueAtTime(isPlayer ? 900 : 380, now);
        osc.frequency.exponentialRampToValueAtTime(isPlayer ? 150 : 90, now + 0.15);
        
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
        
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.15);
    }
    
    playHit() {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(280, now);
        osc.frequency.setValueAtTime(120, now + 0.06);
        
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.08);
        
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.08);
    }
    
    playDamage() {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        
        // High intensity red damage buzz
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(110, now);
        osc.frequency.linearRampToValueAtTime(70, now + 0.22);
        
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 400;
        
        gain.gain.setValueAtTime(0.35, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.25);
        
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        
        osc.start(now);
        osc.stop(now + 0.25);
    }
    
    playExplosion() {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        
        // Synthesizing white noise buffer for explosion rumble
        const bufferSize = this.ctx.sampleRate * 0.7; 
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }
        
        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;
        
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(800, now);
        filter.frequency.exponentialRampToValueAtTime(60, now + 0.6);
        
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.6, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.7);
        
        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        
        noise.start(now);
        noise.stop(now + 0.7);
    }
    
    playGameOver(victory) {
        if (!this.ctx) return;
        this.stopAmbient();
        
        const now = this.ctx.currentTime;
        // Cyberpunk synth chords
        const notes = victory ? [261.63, 329.63, 392.00, 523.25] : [196.00, 185.00, 174.61, 130.81];
        
        notes.forEach((freq, idx) => {
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = victory ? 'sine' : 'sawtooth';
            osc.frequency.setValueAtTime(freq, now + idx * 0.2);
            
            gain.gain.setValueAtTime(0.2, now + idx * 0.2);
            gain.gain.exponentialRampToValueAtTime(0.01, now + idx * 0.2 + 0.5);
            
            const filter = this.ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 600;
            
            osc.connect(filter);
            filter.connect(gain);
            gain.connect(this.ctx.destination);
            
            osc.start(now + idx * 0.2);
            osc.stop(now + idx * 0.2 + 0.5);
        });
    }
}

const sounds = new SoundSystem();

// ==========================================
// INITIALIZE THREE.JS SCENE
// ==========================================
function initEngine() {
    const container = document.getElementById('game-container');
    
    // Create Scene with dark violet exponential fog
    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x05020c, 0.018);
    
    // Create Perspective Camera
    camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.rotation.order = 'YXZ'; // Yaw first
    camera.position.copy(playerPos);
    
    // Setup Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    
    // --- LIGHTING ---
    // Minimal atmospheric ambient light
    const ambientLight = new THREE.AmbientLight(0x0d0624);
    scene.add(ambientLight);
    
    // Directional shadow casting light
    dirLight = new THREE.DirectionalLight(0x4a2a7a, 0.8);
    dirLight.position.set(20, 40, 20);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 0.5;
    dirLight.shadow.camera.far = 150;
    const d = 50;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    scene.add(dirLight);
    
    // Dynamic Point Light attached to player (glows around player)
    playerPointLight = new THREE.PointLight(0x00f0ff, 1.8, 12);
    scene.add(playerPointLight);
    
    // Dynamic Point Light attached to enemy (glowing red hover light)
    enemyPointLight = new THREE.PointLight(0xff007f, 2.5, 20);
    scene.add(enemyPointLight);

    // --- ARENA ENVIRONMENT ---
    buildArenaGrid();
    
    // --- WEAPON VIEWMODEL ATTACHMENT ---
    weaponGroup = new THREE.Group();
    
    // Main gun casing (dark metallic)
    const gunBodyGeo = new THREE.BoxGeometry(0.1, 0.1, 0.45);
    const gunBodyMat = new THREE.MeshStandardMaterial({
        color: 0x181528,
        metalness: 0.85,
        roughness: 0.25
    });
    const gunBodyMesh = new THREE.Mesh(gunBodyGeo, gunBodyMat);
    gunBodyMesh.castShadow = true;
    weaponGroup.add(gunBodyMesh);
    
    // Glowing laser emitter barrel
    const barrelGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.35, 8);
    barrelGeo.rotateX(Math.PI / 2);
    const barrelMat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff
    });
    const barrelMesh = new THREE.Mesh(barrelGeo, barrelMat);
    barrelMesh.position.set(0, 0.01, -0.28);
    weaponGroup.add(barrelMesh);
    
    // Futuristic neon frame trim
    const trimGeo = new THREE.BoxGeometry(0.104, 0.04, 0.2);
    const trimMat = new THREE.MeshBasicMaterial({
        color: 0x8b00ff
    });
    const trimMesh = new THREE.Mesh(trimGeo, trimMat);
    trimMesh.position.set(0, 0.045, -0.05);
    weaponGroup.add(trimMesh);
    
    // Muzzle Flash point light attached to barrel tip
    muzzleFlashLight = new THREE.PointLight(0x00f0ff, 4.0, 8);
    muzzleFlashLight.position.set(0, 0, -0.5);
    muzzleFlashLight.visible = false;
    weaponGroup.add(muzzleFlashLight);
    
    // Position weapon in the bottom right of player view
    weaponGroup.position.set(0.28, -0.24, -0.55);
    camera.add(weaponGroup);
    scene.add(camera); // Add camera so children can render
    
    // --- KEYBOARD LISTENERS ---
    window.addEventListener('keydown', (e) => {
        keys[e.code] = true;
        
        // Support Enter key for starting/restarting game
        if (e.code === 'Enter' && (gameState === 'MENU' || gameState === 'GAMEOVER')) {
            startGame();
        }
        
        // Prevent default actions for control keys in active game
        if (gameState === 'PLAYING' && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
            e.preventDefault();
        }
    });
    window.addEventListener('keyup', (e) => {
        keys[e.code] = false;
    });
    
    // --- MOUSE & POINTER LOCK LISTENERS ---
    // Request pointer lock on canvas click
    renderer.domElement.addEventListener('click', () => {
        if (gameState === 'PLAYING') {
            if (document.pointerLockElement !== renderer.domElement) {
                renderer.domElement.requestPointerLock();
            }
        }
    });
    
    // Mouse movement: rotates camera (Yaw & Pitch)
    window.addEventListener('mousemove', (e) => {
        if (gameState === 'PLAYING' && document.pointerLockElement === renderer.domElement) {
            const sensitivity = 0.0022; // rotation sensitivity
            cameraRotationY -= e.movementX * sensitivity;
            cameraRotationX -= e.movementY * sensitivity;
            
            // Limit looking straight up or straight down (avoid gimbal lock)
            const limit = Math.PI / 2.25; // approx 80 degrees
            cameraRotationX = Math.max(-limit, Math.min(limit, cameraRotationX));
        }
    });
    
    // Mouse clicks fire lasers
    window.addEventListener('mousedown', (e) => {
        if (gameState === 'PLAYING' && document.pointerLockElement === renderer.domElement) {
            if (e.button === 0) { // Left click
                keys['Space'] = true; // trigger shoot
            }
        }
    });
    window.addEventListener('mouseup', (e) => {
        if (e.button === 0) {
            keys['Space'] = false;
        }
    });
    
    // Window Resize Support
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });
}

// ==========================================
// BUILD ARENA MAP
// ==========================================
function buildArenaGrid() {
    // 1. Dark floor plane
    const floorGeo = new THREE.PlaneGeometry(120, 120);
    const floorMat = new THREE.MeshStandardMaterial({
        color: 0x070412,
        roughness: 0.8,
        metalness: 0.2
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    
    // 2. Neon Cyan Grid Helper overlay
    const gridHelper = new THREE.GridHelper(100, 50, 0x00f0ff, 0x1d0f3a);
    gridHelper.position.y = 0.01; // slightly above floor
    scene.add(gridHelper);
    
    // 3. Glowing boundaries / Outer Walls
    const wallHeight = 7.0;
    const wallGeoN = new THREE.BoxGeometry(100, wallHeight, 2);
    const wallGeoE = new THREE.BoxGeometry(2, wallHeight, 100);
    
    const wallMat = new THREE.MeshStandardMaterial({
        color: 0x0f0b24,
        roughness: 0.6,
        metalness: 0.8
    });
    
    // Border coordinates
    const wallPlacements = [
        { mesh: new THREE.Mesh(wallGeoN, wallMat), x: 0, z: -50 },
        { mesh: new THREE.Mesh(wallGeoN, wallMat), x: 0, z: 50 },
        { mesh: new THREE.Mesh(wallGeoE, wallMat), x: -50, z: 0 },
        { mesh: new THREE.Mesh(wallGeoE, wallMat), x: 50, z: 0 }
    ];
    
    wallPlacements.forEach(w => {
        w.mesh.position.set(w.x, wallHeight / 2, w.z);
        w.mesh.castShadow = true;
        w.mesh.receiveShadow = true;
        scene.add(w.mesh);
        
        // Add neon cyber trims along the top edge of walls
        let trimGeo;
        if (w.mesh.geometry.parameters.width === 100) {
            trimGeo = new THREE.BoxGeometry(100, 0.25, 0.25);
        } else {
            trimGeo = new THREE.BoxGeometry(0.25, 0.25, 100);
        }
        
        const trimMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
        const trimMesh = new THREE.Mesh(trimGeo, trimMat);
        trimMesh.position.set(w.x, wallHeight, w.z);
        scene.add(trimMesh);
    });
    
    // 4. Columns / Pillars cover points inside arena
    pillars.forEach(p => {
        const pGeo = new THREE.BoxGeometry(p.size * 2, p.height, p.size * 2);
        const pMat = new THREE.MeshStandardMaterial({
            color: 0x130e2e,
            roughness: 0.5,
            metalness: 0.7
        });
        const pMesh = new THREE.Mesh(pGeo, pMat);
        pMesh.position.set(p.x, p.height / 2, p.z);
        pMesh.castShadow = true;
        pMesh.receiveShadow = true;
        scene.add(pMesh);
        
        // Neon Pink Glowing trims on the four vertical edges of each pillar
        const trimOffset = p.size;
        const verticalTrimGeo = new THREE.BoxGeometry(0.2, p.height, 0.2);
        const verticalTrimMat = new THREE.MeshBasicMaterial({ color: 0xff007f });
        
        const corners = [
            { x: p.x - trimOffset, z: p.z - trimOffset },
            { x: p.x + trimOffset, z: p.z - trimOffset },
            { x: p.x - trimOffset, z: p.z + trimOffset },
            { x: p.x + trimOffset, z: p.z + trimOffset }
        ];
        
        corners.forEach(c => {
            const vTrim = new THREE.Mesh(verticalTrimGeo, verticalTrimMat);
            vTrim.position.set(c.x, p.height / 2, c.z);
            scene.add(vTrim);
        });
    });
}

// ==========================================
// BUILD AI OPPONENT HOVER DRONE MODEL
// ==========================================
function spawnEnemyModel() {
    enemyGroup = new THREE.Group();
    enemyGroup.position.copy(enemyPos);
    
    // Body Core: Shiny round drone eyeball
    const coreGeo = new THREE.SphereGeometry(1.0, 18, 18);
    enemyBodyMaterial = new THREE.MeshStandardMaterial({
        color: 0x242038,
        metalness: 0.9,
        roughness: 0.2
    });
    const coreMesh = new THREE.Mesh(coreGeo, enemyBodyMaterial);
    coreMesh.castShadow = true;
    enemyGroup.add(coreMesh);
    
    // Glowing Visor / Cyber Eye
    const visorGeo = new THREE.CylinderGeometry(0.28, 0.28, 1.4, 16);
    visorGeo.rotateX(Math.PI / 2); // align looking forward
    enemyVisorMaterial = new THREE.MeshBasicMaterial({
        color: 0xff0050
    });
    const visorMesh = new THREE.Mesh(visorGeo, enemyVisorMaterial);
    visorMesh.position.set(0, 0.15, -0.4);
    enemyGroup.add(visorMesh);
    
    // Hover Ring around Core
    const ringGeo = new THREE.TorusGeometry(1.3, 0.08, 8, 32);
    ringGeo.rotateX(Math.PI / 2); // rotate horizontally
    const ringMat = new THREE.MeshStandardMaterial({
        color: 0x4a475e,
        metalness: 0.8,
        roughness: 0.3
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    enemyGroup.add(ringMesh);
    
    // Side Wing Shields
    const wingGeo = new THREE.BoxGeometry(0.18, 1.2, 0.4);
    const leftWing = new THREE.Mesh(wingGeo, ringMat);
    leftWing.position.set(-1.4, 0, 0);
    leftWing.castShadow = true;
    const rightWing = leftWing.clone();
    rightWing.position.set(1.4, 0, 0);
    enemyGroup.add(leftWing);
    enemyGroup.add(rightWing);
    
    // Bottom Jet Exhaust (Visual Only)
    const exhaustGeo = new THREE.ConeGeometry(0.3, 0.6, 8);
    exhaustGeo.rotateX(Math.PI); // point down
    const exhaustMat = new THREE.MeshBasicMaterial({
        color: 0xff4000
    });
    enemyThruster = new THREE.Mesh(exhaustGeo, exhaustMat);
    enemyThruster.position.set(0, -1.0, 0);
    enemyGroup.add(enemyThruster);
    
    scene.add(enemyGroup);
}

// ==========================================
// PHYSICS: COLLISION RESOLUTION (Sliding)
// ==========================================
function resolveCollisions(pos, radius) {
    // 1. Boundary Wall Collision
    if (pos.x < -ARENA_LIMIT) pos.x = -ARENA_LIMIT;
    if (pos.x > ARENA_LIMIT) pos.x = ARENA_LIMIT;
    if (pos.z < -ARENA_LIMIT) pos.z = -ARENA_LIMIT;
    if (pos.z > ARENA_LIMIT) pos.z = ARENA_LIMIT;
    
    // 2. Pillars Collision
    pillars.forEach(p => {
        // Find nearest point on AABB square footprint
        const minX = p.x - p.size;
        const maxX = p.x + p.size;
        const minZ = p.z - p.size;
        const maxZ = p.z + p.size;
        
        const closestX = Math.max(minX, Math.min(pos.x, maxX));
        const closestZ = Math.max(minZ, Math.min(pos.z, maxZ));
        
        const diffX = pos.x - closestX;
        const diffZ = pos.z - closestZ;
        const distSq = diffX * diffX + diffZ * diffZ;
        
        if (distSq < radius * radius) {
            const dist = Math.sqrt(distSq);
            if (dist === 0) {
                // Pos is perfectly inside center, push outwards
                pos.x += radius;
            } else {
                // Push pos away along collision normal
                const overlap = radius - dist;
                pos.x += (diffX / dist) * overlap;
                pos.z += (diffZ / dist) * overlap;
            }
        }
    });
}

// Check segment intersection against pillars to model sight blocker
function hasLineOfSight(p1, p2) {
    const dx = p2.x - p1.x;
    const dz = p2.z - p1.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq === 0) return true;
    
    for (const p of pillars) {
        // Project pillar center onto the line segment p1-p2
        const tpx = p.x - p1.x;
        const tpz = p.z - p1.z;
        
        let t = (tpx * dx + tpz * dz) / lenSq;
        t = Math.max(0, Math.min(1, t)); // clamp to line segment limits
        
        const projX = p1.x + t * dx;
        const projZ = p1.z + t * dz;
        
        // Pillar radius check (size * 1.05 to buffer coordinates)
        const radiusBuffer = p.size * 1.05;
        const distSq = (p.x - projX) ** 2 + (p.z - projZ) ** 2;
        
        if (distSq < radiusBuffer * radiusBuffer) {
            return false; // Obstruction hit
        }
    }
    return true; // Clear line of sight
}

// Select random patrol target away from obstacles
function selectPatrolTarget() {
    let valid = false;
    let attempts = 0;
    while (!valid && attempts < 20) {
        attempts++;
        const targetX = (Math.random() - 0.5) * 80;
        const targetZ = (Math.random() - 0.5) * 80;
        
        // Check distance to pillars
        let tooClose = false;
        pillars.forEach(p => {
            const d = Math.hypot(p.x - targetX, p.z - targetZ);
            if (d < p.size + 4.0) tooClose = true;
        });
        
        if (!tooClose) {
            patrolTarget.set(targetX, 1.8, targetZ);
            valid = true;
        }
    }
    if (!valid) {
        // Fallback target in coordinates
        patrolTarget.set(0, 1.8, 0);
    }
}

// ==========================================
// SPAWN PROJECTILE (Laser Cylinder)
// ==========================================
function spawnLaser(origin, dir, isPlayer) {
    const length = 2.4;
    const radius = 0.07;
    
    // Cylindrical shape directed forward
    const laserGeo = new THREE.CylinderGeometry(radius, radius, length, 6);
    laserGeo.rotateX(Math.PI / 2); // lay flat
    
    const laserMat = new THREE.MeshBasicMaterial({
        color: isPlayer ? 0x00f0ff : 0xff0050
    });
    
    const mesh = new THREE.Mesh(laserGeo, laserMat);
    mesh.position.copy(origin);
    
    const target = new THREE.Vector3().addVectors(origin, dir);
    mesh.lookAt(target);
    
    const speed = 75.0; // speed units
    const velocity = dir.clone().normalize().multiplyScalar(speed);
    
    const laser = {
        mesh: mesh,
        velocity: velocity,
        isPlayer: isPlayer,
        life: 1.8 // expires in 1.8 seconds max
    };
    
    scene.add(mesh);
    lasers.push(laser);
    sounds.playLaser(isPlayer);
}

// ==========================================
// SPAWN EXPLOSION PARTICLES
// ==========================================
function spawnExplosion(pos, colorHex, count = 25) {
    const size = 0.16;
    const geo = new THREE.BoxGeometry(size, size, size);
    
    for (let i = 0; i < count; i++) {
        const mat = new THREE.MeshBasicMaterial({
            color: colorHex,
            transparent: true,
            opacity: 1
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.copy(pos);
        
        // Spherical randomized velocities
        const vel = new THREE.Vector3(
            (Math.random() - 0.5) * 8.5,
            (Math.random() - 0.3) * 6.0 + 1.0, // force slight upwards bounce
            (Math.random() - 0.5) * 8.5
        );
        
        const part = {
            mesh: mesh,
            velocity: vel,
            life: 1.0,
            decay: 1.2 + Math.random() * 2.0
        };
        
        scene.add(mesh);
        particles.push(part);
    }
}

// ==========================================
// PLAYER DAMAGE & HEALTH MANAGEMENT
// ==========================================
function damagePlayer(amount) {
    if (gameState !== 'PLAYING') return;
    
    playerHealth = Math.max(0, playerHealth - amount);
    
    // Sound FX
    sounds.playDamage();
    
    // Screen Shake effect trigger
    shakeIntensity = 1.0;
    
    // Visual overlay indicator pulse red
    const flash = document.getElementById('damage-flash');
    flash.style.opacity = '1';
    
    // Update player health indicators
    document.getElementById('player-health-bar').style.width = `${playerHealth}%`;
    document.getElementById('player-hp-text').textContent = `${playerHealth}%`;
    
    if (playerHealth <= 0) {
        endGame(false);
    }
}

function damageEnemy(amount) {
    if (gameState !== 'PLAYING' || !enemyAlive) return;
    
    enemyHealth = Math.max(0, enemyHealth - amount);
    shotsHit++;
    
    // Visual reaction: Hit Flash Timer (flicker white)
    enemyHitFlashTimer = 0.12;
    
    // Audio confirmation
    sounds.playHit();
    
    // Update HP indicators
    document.getElementById('enemy-health-bar').style.width = `${enemyHealth}%`;
    document.getElementById('enemy-hp-text').textContent = `${enemyHealth}%`;
    
    if (enemyHealth <= 0) {
        enemyAlive = false;
        sounds.playExplosion();
        spawnExplosion(enemyGroup.position, 0xff007f, 60);
        
        // Remove drone mesh from grid
        scene.remove(enemyGroup);
        enemyPointLight.intensity = 0;
        
        endGame(true);
    }
}

// ==========================================
// GAME STATE FLOWS
// ==========================================
function startGame() {
    sounds.init();
    
    // Reset core player variables
    playerHealth = 100;
    ammo = 10;
    reloadTimer = 0;
    shootTimer = 0;
    shakeIntensity = 0;
    
    // Reset stats
    startTime = Date.now();
    shotsFired = 0;
    shotsHit = 0;
    statsTimeElapsed = 0;
    
    playerPos.set(0, 1.6, 35);
    cameraRotationY = 0;
    cameraRotationX = 0;
    camera.position.copy(playerPos);
    camera.rotation.set(0, 0, 0);
    
    // Reset enemy variables
    enemyAlive = true;
    enemyHealth = 100;
    enemyState = 'PATROL';
    enemyPos.set(0, 1.8, -30);
    selectPatrolTarget();
    enemyShootTimer = 1.0; // initial grace window before shooting
    enemyHitFlashTimer = 0;
    
    // Clean laser/particle containers
    lasers.forEach(l => scene.remove(l.mesh));
    lasers.length = 0;
    
    particles.forEach(p => scene.remove(p.mesh));
    particles.length = 0;
    
    // Recreate drone if needed
    if (enemyGroup) {
        scene.remove(enemyGroup);
    }
    spawnEnemyModel();
    enemyPointLight.intensity = 2.5;
    
    // Reset UI Health Display fills
    document.getElementById('player-health-bar').style.width = '100%';
    document.getElementById('player-hp-text').textContent = '100%';
    document.getElementById('enemy-health-bar').style.width = '100%';
    document.getElementById('enemy-hp-text').textContent = '100%';
    document.getElementById('ammo-value').textContent = '10';
    document.getElementById('weapon-charge-bar').style.width = '100%';
    
    // Toggle screens view
    document.getElementById('menu-screen').classList.add('hidden');
    document.getElementById('gameover-screen').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');
    
    gameState = 'PLAYING';
    lastTime = performance.now();
}

function endGame(victory) {
    gameState = 'GAMEOVER';
    sounds.playGameOver(victory);
    
    statsTimeElapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    const acc = Math.max(1, shotsFired);
    const accuracy = Math.round((shotsHit / acc) * 100);
    
    // Update stats scoreboard
    document.getElementById('gameover-title').textContent = victory ? 'VICTORY' : 'DEFEAT';
    document.getElementById('gameover-subtitle').textContent = victory ? 'GRID SANITIZED' : 'SYSTEM SHUTDOWN';
    document.getElementById('stat-accuracy').textContent = `${accuracy}%`;
    document.getElementById('stat-time').textContent = `${statsTimeElapsed}s`;
    
    // Hide HUD panels, show gameover overlay
    document.getElementById('hud').classList.add('hidden');
    document.getElementById('gameover-screen').classList.remove('hidden');
}

// ==========================================
// RADAR MINIMAP DRAWING
// ==========================================
const radarCanvas = document.getElementById('radar-canvas');
const radarCtx = radarCanvas.getContext('2d');

function updateRadar() {
    radarCtx.clearRect(0, 0, 120, 120);
    
    const cx = 60;
    const cy = 60;
    const radarRadius = 55;
    
    // Radar concentric circles
    radarCtx.strokeStyle = 'rgba(0, 240, 255, 0.15)';
    radarCtx.lineWidth = 1;
    
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, radarRadius, 0, Math.PI * 2);
    radarCtx.stroke();
    
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, radarRadius / 2, 0, Math.PI * 2);
    radarCtx.stroke();
    
    radarCtx.beginPath();
    radarCtx.moveTo(cx - radarRadius, cy);
    radarCtx.lineTo(cx + radarRadius, cy);
    radarCtx.moveTo(cx, cy - radarRadius);
    radarCtx.lineTo(cx, cy + radarRadius);
    radarCtx.stroke();
    
    // Scanning sweep sweep line
    const sweepAngle = (performance.now() / 800) % (Math.PI * 2);
    radarCtx.strokeStyle = 'rgba(0, 240, 255, 0.25)';
    radarCtx.beginPath();
    radarCtx.moveTo(cx, cy);
    radarCtx.lineTo(cx + Math.cos(sweepAngle) * radarRadius, cy + Math.sin(sweepAngle) * radarRadius);
    radarCtx.stroke();
    
    // Center Player marker (green-cyan triangle pointing up)
    radarCtx.fillStyle = '#00f0ff';
    radarCtx.beginPath();
    radarCtx.moveTo(cx, cy - 5);
    radarCtx.lineTo(cx - 4, cy + 4);
    radarCtx.lineTo(cx + 4, cy + 4);
    radarCtx.closePath();
    radarCtx.fill();
    
    // Enemy marker (Red blinking dot based on relative coordinates)
    if (enemyAlive && enemyGroup) {
        const dx = enemyGroup.position.x - playerPos.x;
        const dz = enemyGroup.position.z - playerPos.z;
        
        // Rotate relative coord based on current player yaw facing direction
        const cosY = Math.cos(-cameraRotationY);
        const sinY = Math.sin(-cameraRotationY);
        const relX = dx * cosY - dz * sinY;
        const relY = dx * sinY + dz * cosY;
        
        const scaleFactor = radarRadius / 75.0; // scale 75m to boundary limit
        const ex = cx + relX * scaleFactor;
        const ey = cy + relY * scaleFactor;
        
        // Keep dot indicator on radar screen
        const distSq = (ex - cx) ** 2 + (ey - cy) ** 2;
        if (distSq < radarRadius * radarRadius) {
            // Pulse opacity
            const blink = Math.sin(performance.now() / 150) * 0.4 + 0.6;
            radarCtx.fillStyle = `rgba(255, 0, 127, ${blink})`;
            radarCtx.shadowColor = '#ff007f';
            radarCtx.shadowBlur = 6;
            
            radarCtx.beginPath();
            radarCtx.arc(ex, ey, 4.5, 0, Math.PI * 2);
            radarCtx.fill();
            radarCtx.shadowBlur = 0; // reset shadow
        }
    }
}

// ==========================================
// CORE UPDATES & PHYSICS TICK
// ==========================================
function update(time) {
    requestAnimationFrame(update);
    
    if (gameState !== 'PLAYING') return;
    
    const dt = Math.min((time - lastTime) / 1000, 0.1); // cap dt at 100ms
    lastTime = time;
    
    // --- damage flash screen recovery ---
    const flash = document.getElementById('damage-flash');
    if (parseFloat(flash.style.opacity) > 0) {
        flash.style.opacity = Math.max(0, parseFloat(flash.style.opacity) - dt * 4.0);
    }
    
    // Weapon Recoil recovery
    if (weaponRecoil > 0) {
        weaponRecoil -= dt * 6.0;
        if (weaponRecoil < 0) weaponRecoil = 0;
    }
    
    // Muzzle flash visibility timer
    if (muzzleFlashTimer > 0) {
        muzzleFlashTimer -= dt;
        if (muzzleFlashTimer <= 0) {
            muzzleFlashLight.visible = false;
        }
    }
    
    // --- PLAYER MOVEMENT ---
    const rotationSpeed = 2.0; // radian units per second
    
    // Rotation input: Arrow keys (Left/Right)
    if (keys['ArrowLeft'] || keys['KeyA']) {
        cameraRotationY += rotationSpeed * dt;
    }
    if (keys['ArrowRight'] || keys['KeyD']) {
        cameraRotationY -= rotationSpeed * dt;
    }
    camera.rotation.set(cameraRotationX, cameraRotationY, 0);
    
    // Calculate movement direction relative to camera angle
    const forwardVec = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), cameraRotationY);
    
    // Smooth movement physics: apply drag/friction
    const friction = 7.5;
    playerVelocity.addScaledVector(playerVelocity, -friction * dt);
    
    const acceleration = 95.0; // m/s^2 acceleration force
    if (keys['ArrowUp'] || keys['KeyW']) {
        playerVelocity.addScaledVector(forwardVec, acceleration * dt);
    }
    if (keys['ArrowDown'] || keys['KeyS']) {
        playerVelocity.addScaledVector(forwardVec, -acceleration * dt);
    }
    
    // Clamp speed limits
    const maxSpeed = 15.0;
    if (playerVelocity.length() > maxSpeed) {
        playerVelocity.setLength(maxSpeed);
    }
    
    // Apply velocity step to player coordinate
    playerPos.addScaledVector(playerVelocity, dt);
    
    // Resolve wall and cover collision boundaries
    resolveCollisions(playerPos, 1.4);
    
    // Apply camera shake logic to player position coords
    camera.position.copy(playerPos);
    if (shakeIntensity > 0) {
        shakeIntensity -= dt * 3.5;
        camera.position.x += (Math.random() - 0.5) * shakeIntensity * 0.6;
        camera.position.y += (Math.random() - 0.5) * shakeIntensity * 0.6;
        camera.position.z += (Math.random() - 0.5) * shakeIntensity * 0.6;
    }
    
    // --- ANIMATE WEAPON VIEWMODEL ---
    if (weaponGroup) {
        // Apply walk bobbing animation if moving
        const velocity2D = Math.hypot(playerVelocity.x, playerVelocity.z);
        let bobX = 0;
        let bobY = 0;
        if (velocity2D > 0.5) {
            bobX = Math.sin(time * 0.008) * 0.015;
            bobY = Math.cos(time * 0.016) * 0.015;
        }
        
        // Recoil translates gun backward along Z and pitches it up slightly
        weaponGroup.position.set(0.28 + bobX, -0.24 + bobY, -0.55 + weaponRecoil * 0.15);
        weaponGroup.rotation.x = -weaponRecoil * 0.25;
        weaponGroup.rotation.y = weaponRecoil * 0.05;
    }
    
    // Attach dynamic lighting overlay to follow camera
    playerPointLight.position.copy(playerPos);
    
    // --- SHOOTING & WEAPONS STATS ---
    shootTimer -= dt;
    
    // Weapon reload controller
    if (reloadTimer > 0) {
        reloadTimer -= dt;
        const reloadPct = (1 - reloadTimer / reloadDuration) * 100;
        document.getElementById('weapon-charge-bar').style.width = `${reloadPct}%`;
        document.getElementById('ammo-value').textContent = 'RELOAD';
        
        if (reloadTimer <= 0) {
            ammo = maxAmmo;
            document.getElementById('ammo-value').textContent = ammo;
            document.getElementById('weapon-charge-bar').style.width = '100%';
        }
    } else {
        // Spacebar shooting handler
        if (keys['Space'] && shootTimer <= 0) {
            if (ammo > 0) {
                ammo--;
                shotsFired++;
                shootTimer = shootCooldown;
                
                // Trigger viewmodel recoil & muzzle flash light
                weaponRecoil = 1.0;
                muzzleFlashLight.visible = true;
                muzzleFlashTimer = 0.05;
                
                // Shoot ray direction vector (use actual camera direction, allowing vertical aiming)
                const laserDir = new THREE.Vector3();
                camera.getWorldDirection(laserDir);
                
                // Offset spawn point in front of camera lens (use weapon position as reference)
                const spawnPos = camera.position.clone()
                    .addScaledVector(laserDir, 0.75);
                
                // Align slightly lower to follow gun visual barrel
                spawnPos.y -= 0.24; 
                
                spawnLaser(spawnPos, laserDir, true);
                
                document.getElementById('ammo-value').textContent = ammo;
                document.getElementById('weapon-charge-bar').style.width = `${(ammo / maxAmmo) * 100}%`;
                
                // Empty trigger reload
                if (ammo === 0) {
                    reloadTimer = reloadDuration;
                }
            } else {
                reloadTimer = reloadDuration;
            }
        }
    }
    
    // --- DRONE AI BEHAVIOR LOGIC ---
    if (enemyAlive && enemyGroup) {
        // Hover float oscillations
        enemyPos.y = 1.8 + Math.sin(performance.now() / 250) * 0.15;
        
        // Spin thruster cone scale for visual flame flutter
        const glowScale = 1.0 + Math.sin(performance.now() / 45) * 0.2;
        enemyThruster.scale.set(glowScale, 1.0, glowScale);
        
        // Distance check
        const distToPlayer = enemyPos.distanceTo(playerPos);
        const hasSight = hasLineOfSight(enemyPos, playerPos);
        
        // Trigger states based on distance & visibility
        if (hasSight && distToPlayer < 38.0) {
            if (distToPlayer < 14.0) {
                enemyState = 'ATTACK';
            } else {
                enemyState = 'CHASE';
            }
        } else {
            if (enemyState !== 'PATROL') {
                enemyState = 'PATROL';
                selectPatrolTarget();
                patrolWaitTimer = 0;
            }
        }
        
        // State Machine Execution
        if (enemyState === 'PATROL') {
            // Patrol movement
            const dToTarget = enemyPos.distanceTo(patrolTarget);
            if (dToTarget < 2.0) {
                patrolWaitTimer -= dt;
                if (patrolWaitTimer <= 0) {
                    selectPatrolTarget();
                    patrolWaitTimer = Math.random() * 2.0 + 1.0;
                }
            } else {
                const pDir = new THREE.Vector3().subVectors(patrolTarget, enemyPos);
                pDir.y = 0;
                pDir.normalize();
                
                // Translate drone position
                enemyPos.addScaledVector(pDir, (enemySpeed - 3.0) * dt);
                
                // Align look rotation smoothly
                enemyGroup.lookAt(patrolTarget);
            }
        } 
        else if (enemyState === 'CHASE') {
            // Chase towards player position coords
            const cDir = new THREE.Vector3().subVectors(playerPos, enemyPos);
            cDir.y = 0;
            cDir.normalize();
            
            // Move close to shoot range
            enemyPos.addScaledVector(cDir, enemySpeed * dt);
            enemyGroup.lookAt(new THREE.Vector3(playerPos.x, enemyPos.y, playerPos.z));
        }
        else if (enemyState === 'ATTACK') {
            // Rotate towards player pos, stay stationary
            enemyGroup.lookAt(new THREE.Vector3(playerPos.x, enemyPos.y, playerPos.z));
        }
        
        // Resolve cover colliders
        resolveCollisions(enemyPos, 1.8);
        enemyGroup.position.copy(enemyPos);
        
        // Update enemy dynamic light
        enemyPointLight.position.copy(enemyPos);
        
        // Enemy shooting trigger cooldown
        enemyShootTimer -= dt;
        if ((enemyState === 'CHASE' || enemyState === 'ATTACK') && enemyShootTimer <= 0 && hasSight) {
            enemyShootTimer = enemyShootCooldown + Math.random() * 0.4;
            
            const eLaserDir = new THREE.Vector3().subVectors(playerPos, enemyPos).normalize();
            const eSpawn = enemyPos.clone().addScaledVector(eLaserDir, 1.2);
            eSpawn.y = enemyPos.y + 0.15;
            
            spawnLaser(eSpawn, eLaserDir, false);
        }
        
        // Enemy hit color flicker timer
        if (enemyHitFlashTimer > 0) {
            enemyHitFlashTimer -= dt;
            enemyBodyMaterial.emissive.setHex(0xffffff);
            enemyVisorMaterial.color.setHex(0xffffff);
        } else {
            enemyBodyMaterial.emissive.setHex(0x1a0f35); // normal metallic purple glow
            enemyVisorMaterial.color.setHex(0xff0050); // normal red eye
        }
    }
    
    // --- UPDATE PROJECTILES (Lasers) ---
    for (let i = lasers.length - 1; i >= 0; i--) {
        const l = lasers[i];
        l.life -= dt;
        
        if (l.life <= 0) {
            scene.remove(l.mesh);
            l.mesh.geometry.dispose();
            l.mesh.material.dispose();
            lasers.splice(i, 1);
            continue;
        }
        
        // Translate coordinates
        l.mesh.position.addScaledVector(l.velocity, dt);
        const lPos = l.mesh.position;
        
        // 1. Boundary walls collision hit check
        if (Math.abs(lPos.x) > 49.5 || Math.abs(lPos.z) > 49.5) {
            spawnExplosion(lPos, l.isPlayer ? 0x00f0ff : 0xff0050, 10);
            sounds.playHit();
            
            scene.remove(l.mesh);
            l.mesh.geometry.dispose();
            l.mesh.material.dispose();
            lasers.splice(i, 1);
            continue;
        }
        
        // 2. Pillars collision check
        let hitObstacle = false;
        for (const p of pillars) {
            const minX = p.x - p.size;
            const maxX = p.x + p.size;
            const minZ = p.z - p.size;
            const maxZ = p.z + p.size;
            
            if (lPos.x >= minX && lPos.x <= maxX &&
                lPos.z >= minZ && lPos.z <= maxZ &&
                lPos.y >= 0 && lPos.y <= p.height) {
                hitObstacle = true;
                break;
            }
        }
        
        if (hitObstacle) {
            spawnExplosion(lPos, l.isPlayer ? 0x00f0ff : 0xff0050, 10);
            sounds.playHit();
            
            scene.remove(l.mesh);
            l.mesh.geometry.dispose();
            l.mesh.material.dispose();
            lasers.splice(i, 1);
            continue;
        }
        
        // 3. Entity damage checks
        if (l.isPlayer) {
            // Hit enemy
            if (enemyAlive && enemyGroup) {
                const distToDrone = lPos.distanceTo(enemyPos);
                if (distToDrone < 1.7) {
                    damageEnemy(15);
                    spawnExplosion(lPos, 0x00f0ff, 20);
                    
                    scene.remove(l.mesh);
                    l.mesh.geometry.dispose();
                    l.mesh.material.dispose();
                    lasers.splice(i, 1);
                }
            }
        } else {
            // Hit player camera
            const distToCam = lPos.distanceTo(playerPos);
            if (distToCam < 1.3) {
                damagePlayer(12);
                spawnExplosion(lPos, 0xff0050, 20);
                
                scene.remove(l.mesh);
                l.mesh.geometry.dispose();
                l.mesh.material.dispose();
                lasers.splice(i, 1);
            }
        }
    }
    
    // --- UPDATE PARTICLES ---
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= p.decay * dt;
        
        if (p.life <= 0) {
            scene.remove(p.mesh);
            p.mesh.geometry.dispose();
            p.mesh.material.dispose();
            particles.splice(i, 1);
        } else {
            // Fall under gravity acceleration
            p.velocity.y -= 12.0 * dt;
            p.mesh.position.addScaledVector(p.velocity, dt);
            
            p.mesh.material.opacity = p.life;
            // scale smaller as life decays
            const s = Math.max(0.01, p.life);
            p.mesh.scale.set(s, s, s);
        }
    }
    
    // --- HUD MINIMAP OVERLAYS ---
    updateRadar();
    
    // --- RENDER 3D FRAME ---
    renderer.render(scene, camera);
}

// ==========================================
// STARTING PROCEDURES
// ==========================================
window.onload = () => {
    initEngine();
    
    // UI Event listeners
    document.getElementById('start-btn').addEventListener('click', () => {
        startGame();
    });
    
    document.getElementById('restart-btn').addEventListener('click', () => {
        startGame();
    });
    
    // Initial static renderer frame render
    renderer.render(scene, camera);
    
    // Start animation game cycle tick
    requestAnimationFrame((time) => {
        lastTime = time;
        update(time);
    });
};
