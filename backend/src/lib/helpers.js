function statusFromStock(stock) {
    if (stock < 20) return '预警';
    if (stock < 50) return '不足';
    return '充足';
}

function makeCode(prefix) {
    return `${prefix}${Date.now()}`;
}

/** 从请求中提取客户端 IP（兼容反向代理） */
function getClientIp(req) {
    if (!req) return '';
    if (req.ip) return req.ip;
    const xff = req.headers && req.headers['x-forwarded-for'];
    if (xff) return String(xff).split(',')[0].trim();
    return '';
}

module.exports = { statusFromStock, makeCode, getClientIp };
