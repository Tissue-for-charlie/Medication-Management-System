// 端到端冒烟测试：忘记密码三步流程
const BASE = 'http://127.0.0.1:3001/api/v1';

async function call(path, body) {
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  return { status: r.status, json };
}

(async () => {
  console.log('=== 1. 发起忘记密码（admin 账号）===');
  let res = await call('/auth/forgot-password', { account: 'admin' });
  console.log('HTTP', res.status, JSON.stringify(res.json));
  if (res.status !== 200 || !res.json.data) {
    console.error('✗ 第一步失败'); process.exit(1);
  }
  const devCode = res.json.data.devCode;
  if (!devCode) {
    console.error('✗ 开发模式未返回 devCode，无法继续自动化测试'); process.exit(1);
  }
  console.log('  ✓ 验证码（dev）:', devCode);

  console.log('\n=== 2. 校验验证码 ===');
  res = await call('/auth/verify-code', { account: 'admin', code: devCode });
  console.log('HTTP', res.status, JSON.stringify(res.json));
  if (res.status !== 200 || !res.json.data.resetToken) {
    console.error('✗ 第二步失败'); process.exit(1);
  }
  const resetToken = res.json.data.resetToken;
  console.log('  ✓ 重置令牌:', resetToken.slice(0, 12) + '...');

  console.log('\n=== 3a. 用错误令牌重置（应失败）===');
  res = await call('/auth/reset-password', {
    account: 'admin', resetToken: 'wrong-token-' + '0'.repeat(50), newPassword: 'NewPass123'
  });
  console.log('HTTP', res.status, JSON.stringify(res.json));
  if (res.status === 200) { console.error('✗ 错误令牌不应重置成功'); process.exit(1); }
  console.log('  ✓ 错误令牌被拒绝');

  console.log('\n=== 3b. 用弱密码重置（应失败）===');
  res = await call('/auth/reset-password', {
    account: 'admin', resetToken, newPassword: '123'
  });
  console.log('HTTP', res.status, JSON.stringify(res.json));
  if (res.status === 200) { console.error('✗ 弱密码不应重置成功'); process.exit(1); }
  console.log('  ✓ 弱密码被拒绝');

  console.log('\n=== 3c. 用正确令牌 + 强密码重置（应成功）===');
  res = await call('/auth/reset-password', {
    account: 'admin', resetToken, newPassword: 'NewPass123!'
  });
  console.log('HTTP', res.status, JSON.stringify(res.json));
  if (res.status !== 200) { console.error('✗ 第三步失败'); process.exit(1); }
  console.log('  ✓ 密码重置成功');

  console.log('\n=== 4. 用新密码登录（应成功）===');
  res = await call('/auth/login', { username: 'admin', password: 'NewPass123!' });
  console.log('HTTP', res.status, JSON.stringify(res.json).slice(0, 80) + '...');
  if (res.status !== 200) { console.error('✗ 新密码登录失败'); process.exit(1); }
  console.log('  ✓ 新密码登录成功，用户:', res.json.data.user.username);

  console.log('\n=== 5. 旧令牌不可重用（应失败）===');
  res = await call('/auth/reset-password', {
    account: 'admin', resetToken, newPassword: 'AnotherPass1!'
  });
  console.log('HTTP', res.status, JSON.stringify(res.json));
  if (res.status === 200) { console.error('✗ 旧令牌不应可重用'); process.exit(1); }
  console.log('  ✓ 旧令牌被正确废弃');

  console.log('\n=== 6. 账号不存在（应返回成功但无 devCode，防枚举）===');
  res = await call('/auth/forgot-password', { account: 'nonexistent-xyz' });
  console.log('HTTP', res.status, JSON.stringify(res.json));
  if (res.status !== 200) { console.error('✗ 不存在账号应返回 200 防枚举'); process.exit(1); }
  if (res.json.data.devCode) { console.error('✗ 不存在账号不应返回 devCode'); process.exit(1); }
  console.log('  ✓ 防枚举：账号不存在时返回一致的成功响应');

  console.log('\n=== 7. 频率限制验证（同账号 60s 内再发应被拒）===');
  res = await call('/auth/forgot-password', { account: 'admin' });
  console.log('HTTP', res.status, JSON.stringify(res.json));
  if (res.status !== 429) {
    console.error('✗ 冷却期内应返回 429'); process.exit(1);
  }
  console.log('  ✓ 冷却期内请求被正确拦截（429）');

  console.log('\n=== 8. 恢复 admin 密码（直接 DB 恢复，绕过冷却）===');
  // 注意：集成测试中为避免等待 60s 冷却，此处直接通过 DB 恢复
  // 生产环境请通过 API 流程重置
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({
    host: '127.0.0.1', port: 3306, user: 'root', password: '123456', database: 'pharma_sys'
  });
  await conn.query(
    "UPDATE users SET password='$2b$10$ToHIM103xJi4JLcgB1h8zOaAm4vANHKrnYmjGtIgTTTe7rFUV2Lmy' WHERE username='admin'"
  );
  await conn.query('DELETE FROM password_resets');
  await conn.end();
  console.log('  ✓ admin 密码已恢复为 123456，测试数据已清理');

  console.log('\n🎉 全部端到端测试通过！');
  process.exit(0);
})().catch(e => { console.error('异常:', e); process.exit(1); });
