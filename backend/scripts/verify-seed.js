const mysql = require('mysql2/promise');
const { config } = require('../src/config');

const tables = [
    'users',
    'categories',
    'medicines',
    'suppliers',
    'procurement_orders',
    'sales_orders',
    'audit_log'
];

async function run() {
    const conn = await mysql.createConnection({
        host: config.db.host,
        port: config.db.port,
        user: config.db.user,
        password: config.db.password,
        database: config.db.database,
        charset: 'utf8mb4'
    });

    try {
        process.stdout.write(`连接到: ${config.db.host}:${config.db.port} / 数据库: ${config.db.database}\n\n`);
        for (const t of tables) {
            const [rows] = await conn.query(`SELECT COUNT(*) AS n FROM ${t}`);
            const [sample] = await conn.query(`SELECT * FROM ${t} LIMIT 1`);
            process.stdout.write(`${t.padEnd(20)} ${rows[0].n} 行   样本: ${sample[0] ? JSON.stringify(sample[0]).slice(0, 120) : '(空)'}\n`);
        }
    } finally {
        await conn.end();
    }
}

run().catch(e => {
    process.stderr.write(String(e && e.stack ? e.stack : e) + '\n');
    process.exit(1);
});
