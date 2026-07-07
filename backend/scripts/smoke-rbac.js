// 端到端冒烟测试：注册 + 角色权限矩阵
// 前置：后端已启动（npm run dev），数据库已 seed
// 运行：node scripts/smoke-rbac.js
const BASE = 'http://127.0.0.1:3001/api/v1';
const ADMIN_USER = 'admin';
const ADMIN_PASS = '123456';        // seed 密码
const TEST_PASS = 'Test1234';       // 新注册用户密码（通过强度校验）

async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const r = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  return { status: r.status, json };
}

function assert(cond, msg) {
  if (!cond) { console.error('✗ ' + msg); process.exit(1); }
  console.log('  ✓ ' + msg);
}

(async () => {
  const testUser = 'rbac_test_' + Date.now().toString(36);
  let testUserId = null;
  let normalToken = null;
  let adminToken = null;

  console.log('=== 1. 注册新用户（默认普通用户）===');
  let res = await call('/auth/register', {
    method: 'POST',
    body: { username: testUser, password: TEST_PASS, name: 'RBAC测试', email: testUser + '@test.com', phone: '13800000099' }
  });
  console.log('HTTP', res.status, JSON.stringify(res.json));
  assert(res.status === 201, '注册成功返回 201');
  testUserId = res.json.data.id;

  console.log('\n=== 2. 普通用户登录 ===');
  res = await call('/auth/login', { method: 'POST', body: { username: testUser, password: TEST_PASS } });
  console.log('HTTP', res.status, 'role =', res.json.data && res.json.data.user && res.json.data.user.role);
  assert(res.status === 200, '登录成功');
  assert(res.json.data.user.role === '普通用户', '默认角色为普通用户');
  normalToken = res.json.data.token;

  console.log('\n=== 3. 普通用户 GET /medicines（只读，应 200）===');
  res = await call('/medicines?page=1&pageSize=5', { token: normalToken });
  console.log('HTTP', res.status);
  assert(res.status === 200, '普通用户可读药品列表');

  console.log('\n=== 4. 普通用户 POST /medicines（写，应 403）===');
  res = await call('/medicines', { method: 'POST', token: normalToken, body: { code: 'TST001', name: '测试药', category_id: 1, spec: '1g', price: 1, stock: 1, expire_date: '2027-01-01', maker: '测试' } });
  console.log('HTTP', res.status, res.json.error || '');
  assert(res.status === 403, '普通用户写药品被拒 403');

  console.log('\n=== 5. 普通用户 GET /users（需超管，应 403）===');
  res = await call('/users?page=1&pageSize=5', { token: normalToken });
  console.log('HTTP', res.status, res.json.error || '');
  assert(res.status === 403, '普通用户不能访问用户管理');

  console.log('\n=== 6. 超级管理员登录 ===');
  res = await call('/auth/login', { method: 'POST', body: { username: ADMIN_USER, password: ADMIN_PASS } });
  console.log('HTTP', res.status, 'role =', res.json.data && res.json.data.user && res.json.data.user.role);
  if (res.status !== 200) {
    console.error('✗ 超管登录失败，请确认 admin 密码为 seed 默认值（123456）。如曾被修改，请恢复后重试。');
    process.exit(1);
  }
  assert(res.json.data.user.role === '超级管理员', 'admin 角色为超级管理员');
  adminToken = res.json.data.token;

  console.log('\n=== 7. 超管变更测试用户角色 → 管理员 ===');
  res = await call(`/users/${testUserId}/role`, { method: 'PUT', token: adminToken, body: { role: '管理员' } });
  console.log('HTTP', res.status, res.json.message || res.json.error || '');
  assert(res.status === 200, '超管变更角色成功');

  console.log('\n=== 8. 测试用户重新登录（角色应为管理员）===');
  res = await call('/auth/login', { method: 'POST', body: { username: testUser, password: TEST_PASS } });
  console.log('HTTP', res.status, 'role =', res.json.data && res.json.data.user && res.json.data.user.role);
  assert(res.status === 200, '重新登录成功');
  assert(res.json.data.user.role === '管理员', '角色已变更为管理员');
  normalToken = res.json.data.token;

  console.log('\n=== 9. 管理员 POST /medicines（写，应通过权限检查）===');
  res = await call('/medicines', { method: 'POST', token: normalToken, body: { code: 'TST002', name: '测试药2', category_id: 1, spec: '1g', price: 1, stock: 1, expire_date: '2027-01-01', maker: '测试' } });
  console.log('HTTP', res.status, res.json.error || '');
  assert(res.status !== 403, '管理员写药品不被 403 拦截（权限通过）');

  console.log('\n=== 10. 管理员 PUT /users/:id/role（需超管，应 403）===');
  res = await call(`/users/${testUserId}/role`, { method: 'PUT', token: normalToken, body: { role: '普通用户' } });
  console.log('HTTP', res.status, res.json.error || '');
  assert(res.status === 403, '管理员不能变更角色');

  console.log('\n=== 11. 超管变更自己的角色（自我保护，应 403）===');
  // 先拿到 admin 的 user id
  const adminId = jwtPayload(adminToken).id;
  res = await call(`/users/${adminId}/role`, { method: 'PUT', token: adminToken, body: { role: '管理员' } });
  console.log('HTTP', res.status, res.json.error || '');
  assert(res.status === 403, '超管不能变更自己的角色');

  console.log('\n=== 12. 超管降级自己（若为最后超管，应 403）===');
  // admin 是 seed 中唯一的超级管理员，降级应被最后超管保护拦截
  // 注意：此处用 admin 自己的 id，会先被自我保护（步骤11已验证）
  // 改用一个非自己的超管场景不适用（只有 admin 一个超管），所以这条由步骤11间接覆盖
  console.log('  ℹ 最后超管保护已由单元测试 users-role.test.js 覆盖');

  console.log('\n=== 13. 清理：超管删除测试用户 ===');
  res = await call(`/users/${testUserId}`, { method: 'DELETE', token: adminToken });
  console.log('HTTP', res.status, res.json.error || '');
  assert(res.status === 200, '测试用户已清理');

  console.log('\n=== 14. 清理：超管删除测试药品 ===');
  // 尝试删除步骤9可能创建的药品（通过 code 查找）
  try {
    const meds = await call('/medicines?page=1&pageSize=1000', { token: adminToken });
    if (meds.json && Array.isArray(meds.json.data)) {
      for (const m of meds.json.data) {
        if (m.code === 'TST002') {
          await call(`/medicines/${m.id}`, { method: 'DELETE', token: adminToken });
          console.log('  ✓ 测试药品 TST002 已删除');
        }
      }
    }
  } catch (e) {
    console.log('  ℹ 清理药品时异常（可忽略）：', e.message);
  }

  console.log('\n✅ RBAC 端到端冒烟测试全部通过');
})().catch(e => {
  console.error('\n✗ 测试异常中断：', e.message);
  process.exit(1);
});

// 从 JWT 提取 payload（不验签，仅读 id）
function jwtPayload(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString());
  } catch {
    return { id: 0 };
  }
}
