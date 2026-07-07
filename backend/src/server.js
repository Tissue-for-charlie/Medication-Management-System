const { createApp } = require('./app');
const { config } = require('./config');

const app = createApp();

const server = app.listen(config.port, () => {
    process.stdout.write(`API listening on http://localhost:${config.port}\n`);
});

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        process.stderr.write(
            `端口 ${config.port} 已被占用，请先释放该端口（netstat -ano | findstr :${config.port} 查 PID，taskkill /PID <pid> /F）或修改 .env 中的 PORT。\n`
        );
    } else {
        process.stderr.write(`服务器启动失败: ${err.message}\n`);
    }
    process.exit(1);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));
