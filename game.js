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

// === ИНИЦИАЛИЗАЦИЯ THREE.JS (3D-ГРАФИКА) ===
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xff9a9e); // Розово-персиковый фон как на скриншоте
scene.fog = new THREE.Fog(0xff9a9e, 35, 110);

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 150);

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
dirLight.position.set(15, 35, 25);
dirLight.castShadow = true;
scene.add(dirLight);

// === ИНИЦИАЛИЗАЦИЯ CANNON.JS (ФИЗИКА) ===
const world = new CANNON.World();
world.gravity.set(0, -28, 0);
world.broadphase = new CANNON.NaiveBroadphase();

const defaultMat = new CANNON.Material('default');
const contactMat = new CANNON.ContactMaterial(defaultMat, defaultMat, {
    friction: 0.65,
    restitution: 0.25 // Легкий отскок при падении плашмя или рукояткой
});
world.addContactMaterial(contactMat);

// === ПЕРЕМЕННЫЕ УРОВНЯ И НОЖА ===
let levelGroup = new THREE.Group();
scene.add(levelGroup);

let dynamicObjects = new Array(); // Пары { mesh, body }
let knifeMesh = null;
let knifeBody = null;
let finishX = 30;
let isLevelComplete = false;
let canThrow = true;

// Декоративные горы на горизонте
function createMountains() {
    const mountMat = new THREE.MeshStandardMaterial({ color: 0xe57373, roughness: 0.9 });
    for (let i = 0; i < 14; i++) {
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
    if (knifeBody) world.removeBody(knifeBody);

    const skin = KNIFE_SKINS.at(skinIdx % KNIFE_SKINS.length);
    knifeMesh = new THREE.Group();

    // Лезвие
    const bladeGeo = new THREE.BoxGeometry(0.32, 1.35, 0.08);
    const bladeMat = new THREE.MeshStandardMaterial({ color: skin.blade, metalness: 0.4, roughness: 0.25 });
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.position.y = -0.35;
    blade.castShadow = true;

    // Гарда (перекладина)
    const guardGeo = new THREE.BoxGeometry(0.55, 0.14, 0.18);
    const guardMat = new THREE.MeshStandardMaterial({ color: 0x2f3542 });
    const guard = new THREE.Mesh(guardGeo, guardMat);
    guard.position.y = 0.35;

    // Рукоятка
    const handleGeo = new THREE.BoxGeometry(0.28, 0.85, 0.14);
    const handleMat = new THREE.MeshStandardMaterial({ color: skin.handle, roughness: 0.6 });
    const handle = new THREE.Mesh(handleGeo, handleMat);
    handle.position.y = 0.8;
    handle.castShadow = true;

    knifeMesh.add(blade, guard, handle);
    scene.add(knifeMesh);

    // Физическое тело ножа
    knifeBody = new CANNON.Body({
        mass: 2.2,
        material: defaultMat,
        linearDamping: 0.15,
        angularDamping: 0.25
    });
    knifeBody.addShape(new CANNON.Box(new CANNON.Vec3(0.2, 1.1, 0.15)));
    // Фиксируем ось Z, чтобы нож летал строго в плоскости уровня (не вылетал вбок)
    knifeBody.linearFactor.set(1, 1, 0);
    knifeBody.angularFactor.set(0, 0, 1);

    resetKnifePosition();
    world.addBody(knifeBody);
}

function resetKnifePosition() {
    knifeBody.position.set(0, 3.2, 0);
    knifeBody.velocity.set(0, 0, 0);
    knifeBody.angularVelocity.set(0, 0, 0);
    knifeBody.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), -0.35);
    canThrow = true;
}
// === ГЕНЕРАТОР УРОВНЕЙ (ТУМБЫ, СТОЛЫ, ДОМИНО И ШАРЫ) ===
function clearLevel() {
    levelGroup.clear();
    dynamicObjects.forEach(obj => world.removeBody(obj.body));
    dynamicObjects = new Array();

    // Удаляем все статические тела кроме ножа
    const bodiesToRemove = new Array();
    for (let i = 0; i < world.bodies.length; i++) {
        if (world.bodies.at(i) !== knifeBody) {
            bodiesToRemove.push(world.bodies.at(i));
        }
    }
    bodiesToRemove.forEach(b => world.removeBody(b));
}

function addPlatform(x, y, w, h, d, colorHex) {
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.5 })
    );
    mesh.position.set(x, y, 0);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    levelGroup.add(mesh);

    const body = new CANNON.Body({ mass: 0, material: defaultMat });
    body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)));
    body.position.set(x, y, 0);
    world.addBody(body);
}

function addDomino(x, y, colorHex) {
    const radius = 0.25;
    const height = 1.6;
    const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, height, 12),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.4 })
    );
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    levelGroup.add(mesh);

    const body = new CANNON.Body({ mass: 0.4, material: defaultMat });
    body.addShape(new CANNON.Box(new CANNON.Vec3(radius, height / 2, radius)));
    body.position.set(x, y, 0);
    world.addBody(body);

    dynamicObjects.push({ mesh, body, scored: false });
}

function addSphereProp(x, y, colorHex) {
    const radius = 0.55;
    const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 16, 16),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.3 })
    );
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    levelGroup.add(mesh);

    const body = new CANNON.Body({ mass: 0.5, material: defaultMat });
    body.addShape(new CANNON.Sphere(radius));
    body.position.set(x, y, 0);
    world.addBody(body);

    dynamicObjects.push({ mesh, body, scored: false });
}

function generateLevel(lvl) {
    isLevelComplete = false;
    document.getElementById('level-val').textContent = lvl;
    clearLevel();

    // Стартовая белая тумба
    addPlatform(0, -1, 3.8, 5, 3.8, 0xffffff);

    let cursorX = 7.5;
    const segments = 3 + Math.min(lvl, 4);
    const dominoColors = new Array(0xffa502, 0x2ed573, 0x1e90ff, 0xff4757, 0x00d2d3);

    for (let s = 0; s < segments; s++) {
        const tableWidth = 7 + Math.random() * 4;
        const tableY = -1.5 + (Math.random() - 0.5) * 1.5;

        // Длинный белый стол
        addPlatform(cursorX + tableWidth / 2, tableY, tableWidth, 3.5, 3.6, 0xffffff);

        // Ставим на стол либо пирамидку из 3 шаров, либо ряд домино
        if (s % 2 === 0) {
            const sx = cursorX + 1.8;
            const baseTopY = tableY + 1.75;
            addSphereProp(sx, baseTopY + 0.55, 0xff9f1a);
            addSphereProp(sx, baseTopY + 1.65, 0xff9f1a);
            addSphereProp(sx, baseTopY + 2.75, 0xff9f1a);
        }

        // Ряд цветных домино
        const domCount = 4 + (lvl % 3);
        const startDomX = cursorX + tableWidth - domCount * 0.95 - 0.5;
        for (let d = 0; d < domCount; d++) {
            const cHex = dominoColors.at(d % dominoColors.length);
            addDomino(startDomX + d * 0.9, tableY + 1.75 + 0.8, cHex);
        }

        cursorX += tableWidth + 3.6 + Math.min(lvl * 0.25, 1.5); // Яма между столами
    }

    // Финишная розовая платформа с лесенкой
    finishX = cursorX + 2;
    addPlatform(finishX, -0.5, 4.5, 5, 4, 0xff6b81);
    for (let step = 0; step < 5; step++) {
        addPlatform(finishX + 2.5 + step * 0.6, 1.5 + step * 0.9, 0.8, 0.3, 3.2, 0xd6a2e8);
    }

    resetKnifePosition();
}

// === УПРАВЛЕНИЕ СВАЙПОМ (БРОСОК НОЖА) ===
let touchStart = null;

function onPointerDown(x, y) {
    if (isLevelComplete) return;
    // Можно кидать, если нож почти остановился на столе/тумбе
    const speed = knifeBody.velocity.length();
    if (speed < 1.2 || canThrow) {
        touchStart = { x, y };
    }
}

function onPointerUp(x, y) {
    if (!touchStart || isLevelComplete) return;
    const dx = x - touchStart.x;
    const dy = touchStart.y - y; // Свайп вверх дает положительный dy
    touchStart = null;

    if (dy < 25) return; // Слишком слабый свайп игнорируем

    document.getElementById('swipe-hint').classList.add('hidden');
    canThrow = false;

    // Рассчитываем силу прыжка вверх и вперед
    const powerY = Math.min(Math.max(dy * 0.055, 11), 21);
    const powerX = Math.min(Math.max(dx * 0.035 + 6.5, 4), 14);

    knifeBody.wakeUp();
    knifeBody.velocity.set(powerX, powerY, 0);
    // Закручиваем нож для сальто в воздухе
    knifeBody.angularVelocity.set(0, 0, -9.5);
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

// === ГЛАВНЫЙ ЦИКЛ ФИЗИКИ И ОТРИСОВКИ ===
const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);

    world.step(1 / 60, dt, 3);

    // Синхронизируем 3D-модель ножа с физическим телом
    if (knifeMesh && knifeBody) {
        knifeMesh.position.copy(knifeBody.position);
        knifeMesh.quaternion.copy(knifeBody.quaternion);

        // Проверка падения в яму (ниже Y = -6)
        if (knifeBody.position.y < -6) {
            score = Math.max(0, score - 50);
            document.getElementById('score-val').textContent = score;
            resetKnifePosition();
        }

        // Проверка достижения финишной платформы
        if (!isLevelComplete && Math.abs(knifeBody.position.x - finishX) < 2.2 && knifeBody.velocity.length() < 0.8) {
            isLevelComplete = true;
            score += 250;
            document.getElementById('score-val').textContent = score;
            document.getElementById('win-score').textContent = score;
            document.getElementById('win-modal').classList.remove('hidden');
        }

        // Камера плавно следит за ножом сбоку-сзади (ракурс как на скриншоте)
        const targetCamX = knifeBody.position.x + 4.5;
        const targetCamY = Math.max(knifeBody.position.y + 4.2, 4.5);
        camera.position.x += (targetCamX - camera.position.x) * 0.08;
        camera.position.y += (targetCamY - camera.position.y) * 0.08;
        camera.position.z = 16.5;
        camera.lookAt(knifeBody.position.x + 5.5, knifeBody.position.y + 0.5, 0);
    }

    // Синхронизируем сбиваемые доминошки и шары + начисляем очки
    for (let i = 0; i < dynamicObjects.length; i++) {
        const obj = dynamicObjects.at(i);
        obj.mesh.position.copy(obj.body.position);
        obj.mesh.quaternion.copy(obj.body.quaternion);

        if (!obj.scored && (obj.body.velocity.length() > 1.8 || obj.body.position.y < -3)) {
            obj.scored = true;
            score += 25;
            document.getElementById('score-val').textContent = score;
        }
    }

    renderer.render(scene, camera);
}

// === ИНТЕРФЕЙС И СКИНЫ НОЖЕЙ ===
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

// Запуск игры
buildKnife(currentSkinIdx);
generateLevel(currentLevel);
initUI();
animate();
