// === МАГАЗИН МЕЧЕЙ И КЛИНКОВ (ЦЕНА В ЗВЁЗДАХ И УРОВЕНЬ) ===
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

// === ИНИЦИАЛИЗАЦИЯ THREE.JS ===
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
    const grassGeo = new THREE.PlaneGeometry(500, 200);
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x2ed573, roughness: 0.9 });
    const grass = new THREE.Mesh(grassGeo, grassMat);
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(100, -7.5, -10);
    scene.add(grass);

    const hillMat = new THREE.MeshStandardMaterial({ color: 0x26de81, roughness: 0.85 });
    for (let i = 0; i < 18; i++) {
        const radius = 6 + Math.random() * 6;
        const height = 6 + Math.random() * 9;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 6), hillMat);
        cone.position.set(-15 + i * 14, -7.5 + height / 2, -16 - Math.random() * 12);
        scene.add(cone);
    }
}
createEnvironment();

// === ДАННЫЕ УРОВНЯ И ФИЗИКИ ===
let levelGroup = new THREE.Group();
scene.add(levelGroup);

let platforms = new Array();
let props = new Array();
let knifeMesh = null;

let knife = {
    x: 0,
    y: 2.3,
    vx: 0,
    vy: 0,
    rotZ: -0.35,
    vrotZ: 0,
    grounded: true
};

let finishX = 30;
let isLevelComplete = false;

function saveStars(newVal) {
    score = Math.max(0, newVal);
    localStorage.setItem('kz_stars', score);
    document.getElementById('score-val').textContent = score;
}

// === СОЗДАНИЕ 3D-МЕЧА / НОЖА ===
function buildKnife(skinIdx) {
    if (knifeMesh) scene.remove(knifeMesh);
    const skin = KNIFE_SKINS.at(skinIdx % KNIFE_SKINS.length);
    knifeMesh = new THREE.Group();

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

    knifeMesh.add(blade, guard, handle);
    scene.add(knifeMesh);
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

    let cursorX = 6.8;
    const segments = 3 + Math.min(lvl, 5);
    const dominoColors = new Array(0xffa502, 0xff6b81, 0x1e90ff, 0xff4757, 0x9b59b6);

    for (let s = 0; s < segments; s++) {
        const tableWidth = 7.0 + Math.random() * 3.0;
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

        cursorX += tableWidth + 3.6 + Math.min(lvl * 0.25, 1.5);
    }

    // Финишная платформа с лестницей
    finishX = cursorX + 2;
    addPlatform(finishX, -0.5, 4.5, 5, 4, 0xff6b81);
    for (let step = 0; step < 5; step++) {
        addPlatform(finishX + 2.5 + step * 0.6, 1.5 + step * 0.9, 0.8, 0.3, 3.2, 0xd6a2e8);
    }

    resetKnife();
}

// === ПРЫЖОК ПО НАЖАТИЮ (ТАПУ) ===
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

canvas.addEventListener('mousedown', e => {
    jumpKnife();
});

// === ФИЗИКА И ИГРОВОЙ ЦИКЛ ===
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

        // Падение в яму
        if (knife.y < -6.8) {
            saveStars(score - 30);
            resetKnife();
        }
    }

    // Проверка победы на уровне
    if (!isLevelComplete && knife.grounded && Math.abs(knife.x - finishX) < 2.3) {
        isLevelComplete = true;
        saveStars(score + 150);
        document.getElementById('win-score').textContent = score;
        document.getElementById('win-modal').classList.remove('hidden');
    }

    // Опущенная камера (более горизонтальный ракурс прямо на нож)
    if (knifeMesh) {
        knifeMesh.position.set(knife.x, knife.y, 0);
        knifeMesh.rotation.z = knife.rotZ;

        const targetCamX = knife.x + 2.5;
        const targetCamY = Math.max(knife.y + 0.65, 1.1); // Камера опущена ниже!
        camera.position.x += (targetCamX - camera.position.x) * 0.12;
        camera.position.y += (targetCamY - camera.position.y) * 0.12;
        camera.position.z = 9.5;
        camera.lookAt(knife.x + 2.8, knife.y + 0.15, 0);
    }

    // Сбивание доминошек и шаров за звёзды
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

// === МАГАЗИН МЕЧЕЙ ЗА ЗВЁЗДЫ И ИНТЕРФЕЙС ===
function renderShop() {
    const skinsList = document.getElementById('skins-list');
    skinsList.innerHTML = '';

    KNIFE_SKINS.forEach((skin, idx) => {
        const isUnlocked = unlockedSkins.includes(idx);
        const isSelected = (idx === currentSkinIdx);

        const item = document.createElement('div');
        item.className = 'skin-item' + (isSelected ? ' active' : '');

        let statusText = '';
        if (isSelected) {
            statusText = '✅ Выбрано';
        } else if (isUnlocked) {
            statusText = 'Выбрать (Ур. ' + skin.level + ')';
        } else {
            statusText = '⭐ ' + skin.price + ' (Ур. ' + skin.level + ')';
        }

        item.innerHTML = '<div>' + skin.name + '</div><small style="color:#57606f;">' + statusText + '</small>';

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

    // Покупка/выбор более крутого меча повышает уровень!
    const swordLevel = KNIFE_SKINS.at(idx).level;
    if (swordLevel > currentLevel) {
        currentLevel = swordLevel;
        localStorage.setItem('kz_level', currentLevel);
        generateLevel(currentLevel);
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
    document.getElementById('next-level-btn').onclick = () => {
        document.getElementById('win-modal').classList.add('hidden');
        // Перезапускаем трассу текущего уровня (или поднимаем на +1)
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
