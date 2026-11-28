// === НАСТРОЙКИ БАЗЫ FIREBASE И МАГАЗИНА МЕЧЕЙ ===
const DB_URL = 'https://game-a0545-default-rtdb.firebaseio.com/';

const KNIFE_SKINS = new Array(
    { name: 'Нож Новичка', price: 0, level: 1, blade: 0x00d2d3, handle: 0x5f27cd, len: 1.35, width: 0.32 },
    { name: 'Золотой Кинжал', price: 150, level: 2, blade: 0xffd32a, handle: 0x2f3542, len: 1.55, width: 0.36 },
    { name: 'Огненный Меч', price: 400, level: 3, blade: 0xff4757, handle: 0xffa502, len: 1.85, width: 0.40 },
    { name: 'Изумрудная Катана', price: 800, level: 4, blade: 0x2ed573, handle: 0x1e272e, len: 2.10, width: 0.30 },
    { name: 'Неоновый Клинок', price: 1500, level: 5, blade: 0x00f2fe, handle: 0x9b59b6, len: 2.30, width: 0.42 }
);

let currentSkinIdx = parseInt(localStorage.getItem('kz_skin')) || 0;
let unlockedSkins = JSON.parse(localStorage.getItem('kz_unlocked')) || new Array(0);
let score = parseInt(localStorage.getItem('kz_stars')) || 0;
let currentLevel = KNIFE_SKINS.at(currentSkinIdx).level;

// === THREE.JS СЦЕНА ===
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x74b9ff);
scene.fog = new THREE.Fog(0x74b9ff, 35, 110);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 150);

scene.add(new THREE.AmbientLight(0xffffff, 0.78));
const dirLight = new THREE.DirectionalLight(0xffffff, 0.85);
dirLight.position.set(12, 30, 20);
dirLight.castShadow = true;
scene.add(dirLight);

function createEnvironment() {
    const grass = new THREE.Mesh(
        new THREE.PlaneGeometry(500, 200),
        new THREE.MeshStandardMaterial({ color: 0x2ed573, roughness: 0.9 })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(100, -7.5, -10);
    scene.add(grass);

    const hillMat = new THREE.MeshStandardMaterial({ color: 0x26de81, roughness: 0.85 });
    for (let i = 0; i < 18; i++) {
        const radius = 6 + Math.random() * 6;
        const height = 6 + Math.random() * 9;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 6), hillMat);
        cone.position.set(-15 + i * 14, -7.5 + height / 2, -20 - Math.random() * 12);
        scene.add(cone);
    }
}
createEnvironment();

// === СОСТОЯНИЕ ИГРЫ И МУЛЬТИПЛЕЕРА ===
let levelGroup = new THREE.Group();
scene.add(levelGroup);

let platforms = new Array();
let props = new Array();
let knifeMesh = null;
let rivalMesh = null;

let knife = { x: 0, y: 2.3, vx: 0, vy: 0, rotZ: -0.35, vrotZ: 0, grounded: true };
let rival = { active: false, x: 0, y: 2.3, rotZ: -0.35, skinIdx: 0, finished: false };

let finishX = 30;
let isLevelComplete = false;

// Переменные комнаты Firebase
let pvpRoomCode = null;
let pvpRole = null; // 'host' или 'guest'
let pvpSyncTimer = null;

function saveStars(newVal) {
    score = Math.max(0, newVal);
    localStorage.setItem('kz_stars', score);
    document.getElementById('score-val').textContent = score;
}

// === СОЗДАНИЕ 3D-МЕЧА (УНИВЕРСАЛЬНЫЙ ДЛЯ ИГРОКА И СОПЕРНИКА) ===
function createSwordModel(skinIdx) {
    const skin = KNIFE_SKINS.at(skinIdx % KNIFE_SKINS.length);
    const group = new THREE.Group();

    const blade = new THREE.Mesh(
        new THREE.BoxGeometry(skin.width, skin.len, 0.08),
        new THREE.MeshStandardMaterial({ color: skin.blade, metalness: 0.45, roughness: 0.25 })
    );
    blade.position.y = -skin.len * 0.25;
    blade.castShadow = true;

    const guard = new THREE.Mesh(
        new THREE.BoxGeometry(skin.width * 1.9, 0.16, 0.2),
        new THREE.MeshStandardMaterial({ color: 0x2f3542 })
    );
    guard.position.y = skin.len * 0.28;

    const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.85, 0.14),
        new THREE.MeshStandardMaterial({ color: skin.handle, roughness: 0.6 })
    );
    handle.position.y = skin.len * 0.28 + 0.45;
    handle.castShadow = true;

    group.add(blade, guard, handle);
    return group;
}

function buildKnife(skinIdx) {
    if (knifeMesh) scene.remove(knifeMesh);
    knifeMesh = createSwordModel(skinIdx);
    scene.add(knifeMesh);
}

function buildRivalKnife(skinIdx) {
    if (rivalMesh) scene.remove(rivalMesh);
    rivalMesh = createSwordModel(skinIdx);
    scene.add(rivalMesh);
}

function resetKnife() {
    knife.x = 0;
    knife.y = 2.4;
    knife.vx = 0;
    knife.vy = 0;
    knife.rotZ = -0.35;
    knife.vrotZ = 0;
    knife.grounded = true;
}
// === ГЕНЕРАТОР УРОВНЕЙ (ОДИНОЧНЫЙ И ПАРАЛЛЕЛЬНЫЙ ДЛЯ PVP) ===
let levelSeed = 1;
function seededRandom() {
    levelSeed = (levelSeed * 9301 + 49297) % 233280;
    return levelSeed / 233280;
}

function addPlatformVisual(x, y, z, w, h, d, colorHex) {
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.5 })
    );
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    levelGroup.add(mesh);
}

function addPlatform(x, y, w, h, d, colorHex, isPvp) {
    // 1. Ваша платформа (на переднем плане Z = 0)
    addPlatformVisual(x, y, 0, w, h, d, colorHex);
    platforms.push({
        x, y, w, h,
        topY: y + h / 2,
        leftX: x - w / 2,
        rightX: x + w / 2
    });

    // 2. Полоса соперника (слева и вглубь: X - 1.5, Z = -4.2)
    if (isPvp) {
        addPlatformVisual(x - 1.5, y, -4.2, w, h, d, colorHex);
    }
}

function addDomino(x, y, colorHex, isPvp) {
    const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.25, 0.25, 1.6, 12),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.4 })
    );
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    levelGroup.add(mesh);
    props.push({ mesh, vx: 0, vy: 0, vrot: 0, hit: false, radius: 0.8 });

    if (isPvp) {
        const rMesh = mesh.clone();
        rMesh.position.set(x - 1.5, y, -4.2);
        levelGroup.add(rMesh);
    }
}

function addSphereProp(x, y, colorHex, isPvp) {
    const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 16, 16),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.3 })
    );
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    levelGroup.add(mesh);
    props.push({ mesh, vx: 0, vy: 0, vrot: 0, hit: false, radius: 0.75 });

    if (isPvp) {
        const rMesh = mesh.clone();
        rMesh.position.set(x - 1.5, y, -4.2);
        levelGroup.add(rMesh);
    }
}

function generateLevel(lvl, customSeed) {
    isLevelComplete = false;
    rival.finished = false;
    levelSeed = customSeed || (lvl * 137 + Math.floor(Math.random() * 1000));
    const isPvp = Boolean(pvpRoomCode);

    document.getElementById('mode-pill').innerHTML = isPvp
        ? '⚔️ КОМНАТА: ' + pvpRoomCode
        : 'УРОВЕНЬ <span id="level-val">' + lvl + '</span>';

    levelGroup.clear();
    platforms = new Array();
    props = new Array();

    addPlatform(0, -1, 3.8, 5, 3.4, 0xffffff, isPvp);

    let cursorX = 6.8;
    const segments = 3 + Math.min(lvl, 5);
    const dominoColors = new Array(0xffa502, 0xff6b81, 0x1e90ff, 0xff4757, 0x9b59b6);

    for (let s = 0; s < segments; s++) {
        const tableWidth = 7.0 + seededRandom() * 3.0;
        const tableY = -1.5 + (seededRandom() - 0.5) * 1.4;

        addPlatform(cursorX + tableWidth / 2, tableY, tableWidth, 3.5, 3.2, 0xffffff, isPvp);

        if (s % 2 === 0) {
            const sx = cursorX + 1.8;
            const baseTopY = tableY + 1.75;
            addSphereProp(sx, baseTopY + 0.55, 0xff9f1a, isPvp);
            addSphereProp(sx, baseTopY + 1.65, 0xff9f1a, isPvp);
            addSphereProp(sx, baseTopY + 2.75, 0xff9f1a, isPvp);
        }

        const domCount = 4 + (lvl % 3);
        const startDomX = cursorX + tableWidth - domCount * 0.95 - 0.5;
        for (let d = 0; d < domCount; d++) {
            const cHex = dominoColors.at(d % dominoColors.length);
            addDomino(startDomX + d * 0.9, tableY + 1.75 + 0.8, cHex, isPvp);
        }

        cursorX += tableWidth + 3.6 + Math.min(lvl * 0.25, 1.5);
    }

    finishX = cursorX + 2;
    addPlatform(finishX, -0.5, 4.5, 5, 3.6, 0xff6b81, isPvp);
    for (let step = 0; step < 5; step++) {
        addPlatform(finishX + 2.5 + step * 0.6, 1.5 + step * 0.9, 0.8, 0.3, 3.0, 0xd6a2e8, isPvp);
    }

    resetKnife();
}

function jumpKnife() {
    if (isLevelComplete) return;
    document.getElementById('swipe-hint').classList.add('hidden');

    knife.grounded = false;
    knife.vy = 13.5;
    knife.vx = 5.4;
    knife.vrotZ = -10.5;
}

canvas.addEventListener('touchstart', e => {
    e.preventDefault();
    jumpKnife();
});
canvas.addEventListener('mousedown', () => jumpKnife());
// === СИНХРОНИЗАЦИЯ FIREBASE (1 НА 1 ПО КОДУ) ===
async function startPvpRoom(code, role, seed) {
    pvpRoomCode = code;
    pvpRole = role;
    rival.active = true;
    rival.x = 0;
    rival.y = 2.4;
    rival.rotZ = -0.35;
    buildRivalKnife(0);

    document.getElementById('pvp-modal').classList.add('hidden');
    generateLevel(2, seed);

    if (pvpSyncTimer) clearInterval(pvpSyncTimer);
    pvpSyncTimer = setInterval(syncWithFirebase, 120);
}

async function syncWithFirebase() {
    if (!pvpRoomCode) return;
    const myKey = (pvpRole === 'host') ? 'host' : 'guest';
    const rivalKey = (pvpRole === 'host') ? 'guest' : 'host';

    try {
        await fetch(DB_URL + '/rooms/' + pvpRoomCode + '/' + myKey + '.json', {
            method: 'PUT',
            body: JSON.stringify({
                x: Number(knife.x.toFixed(2)),
                y: Number(knife.y.toFixed(2)),
                rotZ: Number(knife.rotZ.toFixed(2)),
                skin: currentSkinIdx,
                finished: isLevelComplete
            })
        });

        const res = await fetch(DB_URL + '/rooms/' + pvpRoomCode + '/' + rivalKey + '.json');
        const data = await res.json();
        if (data) {
            rival.x = data.x || 0;
            rival.y = data.y || 2.4;
            rival.rotZ = data.rotZ || -0.35;
            if (data.skin !== undefined && data.skin !== rival.skinIdx) {
                rival.skinIdx = data.skin;
                buildRivalKnife(rival.skinIdx);
            }
            if (data.finished && !isLevelComplete) {
                isLevelComplete = true;
                document.getElementById('win-title').textContent = 'СОПЕРНИК ОПЕРЕДИЛ!';
                document.getElementById('win-score').textContent = score;
                document.getElementById('win-modal').classList.remove('hidden');
            }
        }
    } catch (err) {
    }
}

function stopPvp() {
    pvpRoomCode = null;
    pvpRole = null;
    rival.active = false;
    if (pvpSyncTimer) clearInterval(pvpSyncTimer);
    if (rivalMesh) {
        scene.remove(rivalMesh);
        rivalMesh = null;
    }
    document.getElementById('pvp-setup').classList.remove('hidden');
    document.getElementById('pvp-waiting').classList.add('hidden');
    generateLevel(currentLevel);
}

// === ИГРОВОЙ ЦИКЛ ===
const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);

    if (!knife.grounded) {
        const prevY = knife.y;
        knife.vy -= 30 * dt;
        knife.x += knife.vx * dt;
        knife.y += knife.vy * dt;
        knife.rotZ += knife.vrotZ * dt;

        if (knife.vy < 0) {
            for (let i = 0; i < platforms.length; i++) {
                const p = platforms.at(i);
                if (knife.x >= p.leftX - 0.3 && knife.x <= p.rightX + 0.3) {
                    const landHeight = p.topY + 0.65;
                    if (prevY >= landHeight - 0.45 && knife.y <= landHeight) {
                        knife.y = landHeight;
                        knife.vx = 0;
                        knife.vy = 0;
                        knife.vrotZ = 0;
                        knife.grounded = true;

                        const normAngle = Math.abs(knife.rotZ % (Math.PI * 2));
                        if (normAngle > 0.6 && normAngle < 5.6) {
                            knife.rotZ = Math.PI / 2;
                            knife.y = p.topY + 0.25;
                        }
                        break;
                    }
                }
            }
        }

        if (knife.y < -6.8) {
            if (!pvpRoomCode) saveStars(score - 30);
            resetKnife();
        }
    }

    if (!isLevelComplete && knife.grounded && Math.abs(knife.x - finishX) < 2.3) {
        isLevelComplete = true;
        const reward = pvpRoomCode ? 300 : 150;
        saveStars(score + reward);
        document.getElementById('win-title').textContent = pvpRoomCode ? 'ТЫ ПОБЕДИЛ В ДУЭЛИ! (+300⭐)' : 'УРОВЕНЬ ПРОЙДЕН!';
        document.getElementById('win-score').textContent = score;
        document.getElementById('win-modal').classList.remove('hidden');
    }

    if (knifeMesh) {
        knifeMesh.position.set(knife.x, knife.y, 0);
        knifeMesh.rotation.z = knife.rotZ;

        const targetCamX = knife.x + 2.2;
        const targetCamY = Math.max(knife.y + 0.8, 1.3);
        camera.position.x += (targetCamX - camera.position.x) * 0.12;
        camera.position.y += (targetCamY - camera.position.y) * 0.12;
        camera.position.z = pvpRoomCode ? 11.2 : 9.5;
        camera.lookAt(knife.x + 2.4, knife.y + 0.1, pvpRoomCode ? -1.8 : 0);
    }

    if (rival.active && rivalMesh) {
        const targetRX = rival.x - 1.5;
        rivalMesh.position.x += (targetRX - rivalMesh.position.x) * 0.25;
        rivalMesh.position.y += (rival.y - rivalMesh.position.y) * 0.25;
        rivalMesh.position.z = -4.2;
        rivalMesh.rotation.z = rival.rotZ;
    }

    for (let i = 0; i < props.length; i++) {
        const pr = props.at(i);
        if (!pr.hit) {
            const dist = Math.hypot(knife.x - pr.mesh.position.x, knife.y - pr.mesh.position.y);
            if (dist < pr.radius + 0.65) {
                pr.hit = true;
                pr.vx = 5 + Math.random() * 5;
                pr.vy = 6 + Math.random() * 5;
                pr.vrot = (Math.random() - 0.5) * 14;
                saveStars(score + 20);
            }
        } else {
            pr.vy -= 28 * dt;
            pr.mesh.position.x += pr.vx * dt;
            pr.mesh.position.y += pr.vy * dt;
            pr.mesh.rotation.z += pr.vrot * dt;
        }
    }

    renderer.render(scene, camera);
}
// === ИНТЕРФЕЙС: МАГАЗИН МЕЧЕЙ И КОМНАТЫ PVP ===
function renderShop() {
    const skinsList = document.getElementById('skins-list');
    skinsList.innerHTML = '';

    KNIFE_SKINS.forEach((skin, idx) => {
        const isUnlocked = unlockedSkins.includes(idx);
        const isSelected = (idx === currentSkinIdx);

        const item = document.createElement('div');
        item.className = 'skin-item' + (isSelected ? ' active' : '');

        let statusText = isSelected ? '✅ Выбрано' : (isUnlocked ? 'Выбрать' : '⭐ ' + skin.price);
        item.innerHTML = '<div>' + skin.name + '</div><small style="color:#57606f;">' + statusText + ' (Ур.' + skin.level + ')</small>';

        item.onclick = () => {
            if (isUnlocked) {
                selectSword(idx);
            } else if (score >= skin.price) {
                saveStars(score - skin.price);
                unlockedSkins.push(idx);
                localStorage.setItem('kz_unlocked', JSON.stringify(unlockedSkins));
                selectSword(idx);
            } else {
                item.style.borderColor = '#ff4757';
                setTimeout(() => { item.style.borderColor = '#dfe4ea'; }, 400);
            }
        };
        skinsList.appendChild(item);
    });
}

function selectSword(idx) {
    currentSkinIdx = idx;
    localStorage.setItem('kz_skin', idx);
    buildKnife(idx);

    const swordLevel = KNIFE_SKINS.at(idx).level;
    if (swordLevel > currentLevel) {
        currentLevel = swordLevel;
        localStorage.setItem('kz_level', currentLevel);
        if (!pvpRoomCode) generateLevel(currentLevel);
    }
    renderShop();
}

function initUI() {
    document.getElementById('score-val').textContent = score;
    renderShop();

    document.getElementById('open-skins-btn').onclick = () => {
        renderShop();
        document.getElementById('skins-modal').classList.remove('hidden');
    };
    document.getElementById('close-skins-btn').onclick = () => {
        document.getElementById('skins-modal').classList.add('hidden');
    };

    document.getElementById('open-pvp-btn').onclick = () => {
        document.getElementById('pvp-modal').classList.remove('hidden');
    };
    document.getElementById('close-pvp-btn').onclick = () => {
        document.getElementById('pvp-modal').classList.add('hidden');
    };
    document.getElementById('leave-pvp-btn').onclick = () => {
        stopPvp();
        document.getElementById('pvp-modal').classList.add('hidden');
    };

    document.getElementById('create-room-btn').onclick = async () => {
        const code = String(Math.floor(1000 + Math.random() * 9000));
        const seed = Math.floor(Math.random() * 99999);

        document.getElementById('pvp-setup').classList.add('hidden');
        document.getElementById('pvp-waiting').classList.remove('hidden');
        document.getElementById('created-code-val').textContent = code;
        document.getElementById('pvp-status-text').textContent = 'Ждём подключения друга...';

        await fetch(DB_URL + '/rooms/' + code + '.json', {
            method: 'PUT',
            body: JSON.stringify({ seed: seed, host: { x: 0, y: 2.4, rotZ: -0.35, skin: currentSkinIdx } })
        });

        const waitInterval = setInterval(async () => {
            const res = await fetch(DB_URL + '/rooms/' + code + '/guest.json');
            const guestData = await res.json();
            if (guestData) {
                clearInterval(waitInterval);
                startPvpRoom(code, 'host', seed);
            }
        }, 1500);
    };

    document.getElementById('join-room-btn').onclick = async () => {
        const code = document.getElementById('join-code-input').value.trim();
        if (code.length !== 4) return;

        const res = await fetch(DB_URL + '/rooms/' + code + '.json');
        const roomData = await res.json();
        if (!roomData || !roomData.seed) {
            alert('Комната с таким кодом не найдена!');
            return;
        }

        await fetch(DB_URL + '/rooms/' + code + '/guest.json', {
            method: 'PUT',
            body: JSON.stringify({ x: 0, y: 2.4, rotZ: -0.35, skin: currentSkinIdx })
        });

        startPvpRoom(code, 'guest', roomData.seed);
    };

    document.getElementById('next-level-btn').onclick = () => {
        document.getElementById('win-modal').classList.add('hidden');
        if (pvpRoomCode) {
            const newSeed = Math.floor(Math.random() * 99999);
            generateLevel(2, newSeed);
        } else {
            currentLevel += 1;
            localStorage.setItem('kz_level', currentLevel);
            generateLevel(currentLevel);
        }
    };
}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

buildKnife(currentSkinIdx);
generateLevel(currentLevel);
initUI();
animate();
