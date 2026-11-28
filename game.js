// === НАСТРОЙКИ И СКИНЫ НОЖЕЙ ===
const KNIFE_SKINS = new Array(
    { name: 'Классик', blade: 0x00d2d3, handle: 0x5f27cd },
    { name: 'Золотой', blade: 0xffd32a, handle: 0x2f3542 },
    { name: 'Огненный', blade: 0xff4757, handle: 0xffa502 },
    { name: 'Изумруд', blade: 0x2ed573, handle: 0x1e272e }
);

let currentSkinIdx = parseInt(localStorage.getItem('kz_skin')) || 0;
let currentLevel = parseInt(localStorage.getItem('kz_level')) || 1;
let score = 0;

// === ИНИЦИАЛИЗАЦИЯ THREE.JS ===
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xff9a9e);
scene.fog = new THREE.Fog(0xff9a9e, 35, 110);

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 150);

scene.add(new THREE.AmbientLight(0xffffff, 0.72));
const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
dirLight.position.set(15, 35, 25);
dirLight.castShadow = true;
scene.add(dirLight);

// === ДАННЫЕ УРОВНЯ И ФИЗИКИ ===
let levelGroup = new THREE.Group();
scene.add(levelGroup);

let platforms = new Array(); // { x, y, w, h, topY, leftX, rightX }
let props = new Array();     // { mesh, vx, vy, vrot, hit, type }
let knifeMesh = null;

let knife = {
    x: 0,
    y: 2.2,
    vx: 0,
    vy: 0,
    rotZ: -0.35,
    vrotZ: 0,
    grounded: true
};

let finishX = 30;
let isLevelComplete = false;

// Горы на горизонте
function createMountains() {
    const mountMat = new THREE.MeshStandardMaterial({ color: 0xe57373, roughness: 0.9 });
    for (let i = 0; i < 16; i++) {
        const radius = 5 + Math.random() * 6;
        const height = 8 + Math.random() * 12;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 5), mountMat);
        cone.position.set(-20 + i * 14, height / 2 - 4, -22 - Math.random() * 15);
        scene.add(cone);
    }
}
createMountains();

// === СОЗДАНИЕ 3D-НОЖА ===
function buildKnife(skinIdx) {
    if (knifeMesh) scene.remove(knifeMesh);
    const skin = KNIFE_SKINS.at(skinIdx % KNIFE_SKINS.length);
    knifeMesh = new THREE.Group();

    const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 1.35, 0.08),
        new THREE.MeshStandardMaterial({ color: skin.blade, metalness: 0.4, roughness: 0.25 })
    );
    blade.position.y = -0.35;
    blade.castShadow = true;

    const guard = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.14, 0.18),
        new THREE.MeshStandardMaterial({ color: 0x2f3542 })
    );
    guard.position.y = 0.35;

    const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.85, 0.14),
        new THREE.MeshStandardMaterial({ color: skin.handle, roughness: 0.6 })
    );
    handle.position.y = 0.8;
    handle.castShadow = true;

    knifeMesh.add(blade, guard, handle);
    scene.add(knifeMesh);
}

function resetKnife() {
    knife.x = 0;
    knife.y = 2.3;
    knife.vx = 0;
    knife.vy = 0;
    knife.rotZ = -0.35;
    knife.vrotZ = 0;
    knife.grounded = true;
}
// === ГЕНЕРАТОР УРОВНЕЙ ===
function addPlatform(x, y, w, h, d, colorHex) {
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.5 })
    );
    mesh.position.set(x, y, 0);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    levelGroup.add(mesh);

    platforms.push({
        x, y, w, h,
        topY: y + h / 2,
        leftX: x - w / 2,
        rightX: x + w / 2
    });
}

function addDomino(x, y, colorHex) {
    const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.25, 0.25, 1.6, 12),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.4 })
    );
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    levelGroup.add(mesh);

    props.push({ mesh, vx: 0, vy: 0, vrot: 0, hit: false, radius: 0.8 });
}

function addSphereProp(x, y, colorHex) {
    const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 16, 16),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.3 })
    );
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    levelGroup.add(mesh);

    props.push({ mesh, vx: 0, vy: 0, vrot: 0, hit: false, radius: 0.75 });
}

function generateLevel(lvl) {
    isLevelComplete = false;
    document.getElementById('level-val').textContent = lvl;
    levelGroup.clear();
    platforms = new Array();
    props = new Array();

    // Стартовая белая тумба
    addPlatform(0, -1, 3.8, 5, 3.8, 0xffffff);

    let cursorX = 7.5;
    const segments = 3 + Math.min(lvl, 4);
    const dominoColors = new Array(0xffa502, 0x2ed573, 0x1e90ff, 0xff4757, 0x00d2d3);

    for (let s = 0; s < segments; s++) {
        const tableWidth = 7.5 + Math.random() * 3.5;
        const tableY = -1.5 + (Math.random() - 0.5) * 1.4;

        addPlatform(cursorX + tableWidth / 2, tableY, tableWidth, 3.5, 3.6, 0xffffff);

        if (s % 2 === 0) {
            const sx = cursorX + 1.8;
            const baseTopY = tableY + 1.75;
            addSphereProp(sx, baseTopY + 0.55, 0xff9f1a);
            addSphereProp(sx, baseTopY + 1.65, 0xff9f1a);
            addSphereProp(sx, baseTopY + 2.75, 0xff9f1a);
        }

        const domCount = 4 + (lvl % 3);
        const startDomX = cursorX + tableWidth - domCount * 0.95 - 0.5;
        for (let d = 0; d < domCount; d++) {
            const cHex = dominoColors.at(d % dominoColors.length);
            addDomino(startDomX + d * 0.9, tableY + 1.75 + 0.8, cHex);
        }

        cursorX += tableWidth + 3.4 + Math.min(lvl * 0.2, 1.4);
    }

    // Финишная платформа с лестницей
    finishX = cursorX + 2;
    addPlatform(finishX, -0.5, 4.5, 5, 4, 0xff6b81);
    for (let step = 0; step < 5; step++) {
        addPlatform(finishX + 2.5 + step * 0.6, 1.5 + step * 0.9, 0.8, 0.3, 3.2, 0xd6a2e8);
    }

    resetKnife();
}

// === УПРАВЛЕНИЕ СВАЙПОМ ===
let touchStart = null;

function onPointerDown(x, y) {
    if (isLevelComplete || !knife.grounded) return;
    touchStart = { x, y };
}

function onPointerUp(x, y) {
    if (!touchStart || isLevelComplete || !knife.grounded) return;
    const dx = x - touchStart.x;
    const dy = touchStart.y - y;
    touchStart = null;

    if (dy < 25) return;

    document.getElementById('swipe-hint').classList.add('hidden');
    knife.grounded = false;
    knife.vy = Math.min(Math.max(dy * 0.06, 12), 21);
    knife.vx = Math.min(Math.max(dx * 0.04 + 6.5, 4.5), 14.5);
    knife.vrotZ = -9.5;
}

canvas.addEventListener('touchstart', e => {
    const t = e.touches.item(0);
    onPointerDown(t.clientX, t.clientY);
});
canvas.addEventListener('touchend', e => {
    const t = e.changedTouches.item(0);
    onPointerUp(t.clientX, t.clientY);
});
canvas.addEventListener('mousedown', e => onPointerDown(e.clientX, e.clientY));
canvas.addEventListener('mouseup', e => onPointerUp(e.clientX, e.clientY));

// === ФИЗИКА И ИГРОВОЙ ЦИКЛ ===
const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);

    if (!knife.grounded) {
        const prevY = knife.y;
        knife.vy -= 32 * dt; // Гравитация
        knife.x += knife.vx * dt;
        knife.y += knife.vy * dt;
        knife.rotZ += knife.vrotZ * dt;

        // Проверка приземления на любую платформу (лезвием, плашмя или рукояткой)
        if (knife.vy < 0) {
            for (let i = 0; i < platforms.length; i++) {
                const p = platforms.at(i);
                if (knife.x >= p.leftX - 0.3 && knife.x <= p.rightX + 0.3) {
                    const landHeight = p.topY + 0.65;
                    if (prevY >= landHeight - 0.4 && knife.y <= landHeight) {
                        knife.y = landHeight;
                        knife.vx = 0;
                        knife.vy = 0;
                        knife.vrotZ = 0;
                        knife.grounded = true;

                        // Если приземлился плашмя — аккуратно выравниваем угол, если острием — оставляем воткнутым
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

        // Падение в яму
        if (knife.y < -7) {
            score = Math.max(0, score - 50);
            document.getElementById('score-val').textContent = score;
            resetKnife();
        }
    }

    // Проверка победы
    if (!isLevelComplete && knife.grounded && Math.abs(knife.x - finishX) < 2.3) {
        isLevelComplete = true;
        score += 250;
        document.getElementById('score-val').textContent = score;
        document.getElementById('win-score').textContent = score;
        document.getElementById('win-modal').classList.remove('hidden');
    }

    // Обновляем позицию 3D-ножа и камеры
    if (knifeMesh) {
        knifeMesh.position.set(knife.x, knife.y, 0);
        knifeMesh.rotation.z = knife.rotZ;

        const targetCamX = knife.x + 4.5;
        const targetCamY = Math.max(knife.y + 4.2, 4.5);
        camera.position.x += (targetCamX - camera.position.x) * 0.08;
        camera.position.y += (targetCamY - camera.position.y) * 0.08;
        camera.position.z = 16.5;
        camera.lookAt(knife.x + 5.5, knife.y + 0.5, 0);
    }

    // Сбивание доминошек и шаров
    for (let i = 0; i < props.length; i++) {
        const pr = props.at(i);
        if (!pr.hit) {
            const dist = Math.hypot(knife.x - pr.mesh.position.x, knife.y - pr.mesh.position.y);
            if (dist < pr.radius + 0.65) {
                pr.hit = true;
                pr.vx = 5 + Math.random() * 5;
                pr.vy = 6 + Math.random() * 5;
                pr.vrot = (Math.random() - 0.5) * 14;
                score += 25;
                document.getElementById('score-val').textContent = score;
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

// === ИНТЕРФЕЙС ===
function initUI() {
    const skinsList = document.getElementById('skins-list');
    KNIFE_SKINS.forEach((skin, idx) => {
        const item = document.createElement('div');
        item.className = 'skin-item' + (idx === currentSkinIdx ? ' active' : '');
        item.textContent = skin.name;
        item.onclick = () => {
            currentSkinIdx = idx;
            localStorage.setItem('kz_skin', idx);
            Array.from(skinsList.children).forEach((el, i) => el.classList.toggle('active', i === idx));
            buildKnife(idx);
        };
        skinsList.appendChild(item);
    });

    document.getElementById('open-skins-btn').onclick = () => {
        document.getElementById('skins-modal').classList.remove('hidden');
    };
    document.getElementById('close-skins-btn').onclick = () => {
        document.getElementById('skins-modal').classList.add('hidden');
    };
    document.getElementById('next-level-btn').onclick = () => {
        document.getElementById('win-modal').classList.add('hidden');
        currentLevel += 1;
        localStorage.setItem('kz_level', currentLevel);
        generateLevel(currentLevel);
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
