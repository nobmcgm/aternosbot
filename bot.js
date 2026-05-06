const fs = require('fs');
const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const GoalBlock = goals.GoalBlock;
const GoalNear = goals.GoalNear;

// --- MEMBACA CONFIG.JSON ---
let config;
try {
    const rawConfig = fs.readFileSync('config.json', 'utf8');
    config = JSON.parse(rawConfig);
} catch (err) {
    console.error('\x1b[31m[ERROR FATAL]\x1b[0m Gagal baca config.json! Cek ulang file nya.');
    process.exit(1);
}

const HOST = config.serverHost;
const PORT = config.serverPort;
const VERSION = config.version || '1.21.1';
const AUTH = config.auth || 'offline';
const PREFIX_NAME = config.botUsername || 'Bot';
const BOT_COUNT = config.botCount || 5;
const RECONNECT_DELAY = 5000;

console.log(`\x1b[36m[STARTING]...\x1b[0m Mengaktifkan ${BOT_COUNT} Bot Pekerja di ${HOST}:${PORT}`);

function createBot(index) {
    const username = `${PREFIX_NAME}${index + 1}`;
    
    const bot = mineflayer.createBot({
        host: HOST,
        port: PORT,
        username: username,
        version: VERSION,
        auth: AUTH,
        hideErrors: false
    });

    bot.loadPlugin(pathfinder);
    
    let mcData;
    let defaultMove;
    let isBusy = false;

    bot.on('spawn', () => {
        console.log(`\x1b[32m[ONLINE]\x1b[0m ${username} masuk dunia! Mulai bekerja...`);
        mcData = require('minecraft-data')(bot.version);
        defaultMove = new Movements(bot, mcData);
        bot.pathfinder.setMovements(defaultMove);
        
        // Mulai siklus kerja setelah 2 detik
        setTimeout(() => doRandomTask(bot), 2000);
    });

    bot.on('error', (err) => {
        if (!err.message.includes('ECONNRESET') && !err.message.includes('ETIMEDOUT')) {
            console.log(`\x1b[31m[ERROR]\x1b[0m ${username}: ${err.message}`);
        }
    });

    bot.on('end', () => {
        console.log(`\x1b[33m[RECONNECT]\x1b[0m ${username} putus koneksi. Masuk lagi dalam 5 detik...`);
        setTimeout(() => createBot(index), RECONNECT_DELAY);
    });

    bot.on('kicked', (reason) => {
        console.log(`\x1b[31m[KICKED]\x1b[0m ${username}: ${reason}`);
        setTimeout(() => createBot(index), RECONNECT_DELAY);
    });

    // --- LOGIKA KERJA BOT ---
    
    async function doRandomTask(bot) {
        if (isBusy) return;
        isBusy = true;

        const tasks = ['chopWood', 'farmWheat', 'digHole', 'wander'];
        // Pilih tugas acak dengan bobot (lebih sering nebang kayu & jalan)
        const rand = Math.random();
        let task;
        if (rand < 0.4) task = 'chopWood';       // 40% Ne bang Pohon
        else if (rand < 0.7) task = 'wander';    // 30% Jalan-jalan
        else if (rand < 0.9) task = 'farmWheat'; // 20% Bertani
        else task = 'digHole';                   // 10% Nambang

        try {
            if (task === 'chopWood') await chopWood(bot);
            else if (task === 'farmWheat') await farmWheat(bot);
            else if (task === 'digHole') await digHole(bot);
            else if (task === 'wander') await wander(bot);
        } catch (err) {
            // Jika gagal melakukan tugas (misal blok hilang), abaikan dan lanjut
        }

        isBusy = false;
        // Jeda sebentar sebelum tugas berikutnya (3-8 detik)
        const nextTaskTime = Math.floor(Math.random() * 5000) + 3000;
        setTimeout(() => doRandomTask(bot), nextTaskTime);
    }

    async function chopWood(bot) {
        // Cari blok kayu terdekat (Oak, Birch, Spruce, dll)
        const woodTypes = ['oak_log', 'birch_log', 'spruce_log', 'jungle_log', 'acacia_log', 'dark_oak_log', 'mangrove_log', 'cherry_log'];
        const ids = woodTypes.map(name => mcData.blocksByName[name]?.id).filter(id => id !== undefined);
        
        const logBlock = bot.findBlock({
            matching: ids,
            maxDistance: 20
        });

        if (logBlock) {
            console.log(`\x1b[34m[${bot.username}]\x1b[0m Menemukan kayu! Menebang...`);
            await goToAndMine(bot, logBlock.position);
        } else {
            // Kalau gak ada kayu, jalan aja
            await wander(bot);
        }
    }

    async function farmWheat(bot) {
        // Cari gandum matang (wheat age 7) atau wortel/kentang
        const crops = ['wheat', 'carrots', 'potatoes', 'beetroots'];
        const ids = crops.map(name => mcData.blocksByName[name]?.id).filter(id => id !== undefined);
        
        // Catatan: findBlock tidak bisa cek "age" secara langsung di versi dasar tanpa plugin extra, 
        // jadi kita asumsikan bot akan mencoba memanen blok tanaman apa saja yang dekat.
        // Untuk simplifikasi di script ringan ini, kita coba cari blok tanaman.
        
        const cropBlock = bot.findBlock({
            matching: ids,
            maxDistance: 15
        });

        if (cropBlock) {
            console.log(`\x1b[34m[${bot.username}]\x1b[0m Memanen tanaman...`);
            // Pergi ke dekat tanaman
            await bot.pathfinder.goto(new GoalNear(cropBlock.position.x, cropBlock.position.y, cropBlock.position.z, 1));
            // Klik kanan/tengah untuk panen (di MC Java, panen biasanya klik kiri/block break jika sudah matang, tapi butuh logic age)
            // Simplifikasi: Kita coba gali/tanam ulang di sebelah nya sebagai simulasi aktivitas pertanian
            await bot.dig(cropBlock); 
            // Tanam biji lagi (butuh item di inventory, jika kosong cuma gerak aja)
            const seedItem = bot.inventory.items().find(i => i.name === 'wheat_seeds');
            if (seedItem) {
                 await bot.placeBlock(cropBlock, new Vec3(0, 1, 0)); // Coba tanam di atasnya (logic sederhana)
            }
        } else {
            await wander(bot);
        }
    }

    async function digHole(bot) {
        console.log(`\x1b[34m[${bot.username}]\x1b[0m Sedang menggali lubang...`);
        const pos = bot.entity.position;
        const targetX = Math.floor(pos.x) + Math.floor(Math.random() * 3) - 1;
        const targetZ = Math.floor(pos.z) + Math.floor(Math.random() * 3) - 1;
        const targetY = Math.floor(pos.y) - 1; // Gali tanah di bawah kaki

        const targetBlock = bot.blockAt(new Vec3(targetX, targetY, targetZ));
        
        if (targetBlock && targetBlock.type !== 0) { // 0 = air/void
            await bot.pathfinder.goto(new GoalNear(targetX, pos.y, targetZ, 1));
            await bot.dig(targetBlock);
        }
    }

    async function wander(bot) {
        const x = Math.floor(bot.entity.position.x) + Math.floor(Math.random() * 10) - 5;
        const z = Math.floor(bot.entity.position.z) + Math.floor(Math.random() * 10) - 5;
        const y = Math.floor(bot.entity.position.y);
        
        console.log(`\x1b[34m[${bot.username}]\x1b[0m Jalan-jalan ke ${x}, ${z}`);
        await bot.pathfinder.goto(new GoalBlock(x, y, z));
    }

    async function goToAndMine(bot, position) {
        await bot.pathfinder.goto(new GoalNear(position.x, position.y, position.z, 3));
        const block = bot.blockAt(position);
        if (block) {
            await bot.dig(block);
            // Setelah ditebang, kadang ambil item (opsional, mineflayer auto pick up jika close)
        }
    }
}

// Helper Vec3 (sering lupa di-require di scope global kalau pisah file)
const { Vec3 } = require('vec3');

// Start All Bots
for (let i = 0; i < BOT_COUNT; i++) {
    setTimeout(() => createBot(i), i * 500);
}
