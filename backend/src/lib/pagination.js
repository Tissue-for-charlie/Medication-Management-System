function parsePaging(query = {}) {
    const page = Math.max(1, Math.floor(Number(query.page)) || 1);
    const pageSize = Math.max(1, Math.min(1000, Math.floor(Number(query.pageSize)) || 10));
    const offset = (page - 1) * pageSize;
    return { page, pageSize, limit: pageSize, offset };
}

function toPaging({ page, pageSize } = {}, total) {
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    return { page, pageSize, total, totalPages };
}

module.exports = { parsePaging, toPaging };
