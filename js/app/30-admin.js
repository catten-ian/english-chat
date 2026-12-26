/* ============================================================
   Account limits and feedback administration
   Extracted from js/app/ administration features
   ============================================================ */
/* ============================================================
   Account quotas and feedback administration.
   ============================================================ */
'use strict';

function initAdminAccountSettings(modal) {
  apiMe().then(me => { if (modal.isConnected) { const entry = modal.querySelector('#adminEntry'); entry.hidden = me?.role !== 'admin'; entry.style.display = entry.hidden ? 'none' : ''; } }).catch(() => {});
  fetch(BACKEND_URL + '/api/usage?days=1', { headers: authHeaders() }).then(r => {
    if (!r.ok) throw new Error('额度获取失败');
    return r.json();
  }).then(data => {
    if (!modal.isConnected) return;
    const quota = data.quota;
    const model = data.platformModel || '平台模型';
    modal.querySelector('#giftQuotaStatus').textContent = quota?.unlimited ? model + ' 站内调用不限次数' : model + ' 今日赠送：' + Number(quota?.used || 0) + ' / ' + Number(quota?.daily ?? 100) + ' 次，每分钟最多 ' + Number(quota?.rpm ?? 10) + ' 次';
  }).catch(() => { if (modal.isConnected) modal.querySelector('#giftQuotaStatus').textContent = '赠送额度暂时无法读取'; });
}

async function adminRequest(path, body) {
  const response = await fetch((BACKEND_URL || '') + path, {
    method: body ? 'POST' : 'GET', headers: { ...authHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '后台请求失败');
  return result;
}

async function openAdminPanel() {
  removeAllModals();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = '<div class="modal-card" style="width:min(1100px,calc(100vw - 24px));max-width:1100px;max-height:90dvh"><div class="modal-header"><h3>管理后台</h3><button class="modal-close" data-action="close-overlay" aria-label="关闭">&times;</button></div><div class="modal-body" style="overflow:auto"><div class="admin-tabs" role="tablist"><button class="a-btn primary" data-admin-tab="dashboard" role="tab" aria-selected="true">运行总览</button><button class="a-btn" data-admin-tab="users" role="tab" aria-selected="false">账户与额度</button><button class="a-btn" data-admin-tab="feedback" role="tab" aria-selected="false">用户反馈</button><button class="a-btn" data-admin-refresh>刷新</button></div><div data-admin-error role="alert" style="color:var(--red)"></div><div data-admin-content aria-live="polite">加载中...</div></div></div>';
  document.body.appendChild(overlay);
  let tab = 'dashboard';
  const showError = e => { overlay.querySelector('[data-admin-error]').textContent = e.message; };
  async function load() {
    overlay.querySelector('[data-admin-error]').textContent = '';
    const content = overlay.querySelector('[data-admin-content]');
    content.textContent = '加载中...';
    const selectedTab = tab;
    try {
      const endpoint = tab === 'dashboard' ? '/api/admin/dashboard' : tab === 'users' ? '/api/admin/users' : '/api/admin/feedback';
      const data = await adminRequest(endpoint);
      if (selectedTab !== tab || !overlay.isConnected) return;
      content.innerHTML = tab === 'dashboard' ? adminDashboardMarkup(data) : tab === 'users' ? adminUsersMarkup(data.users || []) : adminFeedbackMarkup(data.feedback || []);
    } catch (e) { content.textContent = ''; showError(e); }
  }
  overlay.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button || !overlay.contains(button)) return;
    if (button.hasAttribute('data-admin-tab')) {
      tab = button.dataset.adminTab;
      overlay.querySelectorAll('[data-admin-tab]').forEach(b => { b.classList.toggle('primary', b === button); b.setAttribute('aria-selected', String(b === button)); });
      await load();
    } else if (button.hasAttribute('data-admin-refresh')) await load();
    else if (button.hasAttribute('data-admin-save-user') || button.hasAttribute('data-admin-save-feedback')) {
      const row = button.closest('[data-admin-row]');
      const field = name => row.querySelector('[name="' + name + '"]').value;
      button.disabled = true;
      try {
        if (button.hasAttribute('data-admin-save-user')) {
          const daily = Number(field('daily_call_limit')); const rpm = Number(field('rpm_limit'));
          if (!Number.isInteger(daily) || daily < 0 || daily > 100000 || !Number.isInteger(rpm) || rpm < 1 || rpm > 1000) throw new Error('每日次数须为 0-100000 的整数，RPM 须为 1-1000 的整数');
          await adminRequest('/api/admin/users/update', { user_id: Number(row.dataset.adminRow), daily_call_limit: daily, rpm_limit: rpm, provider_mode: field('provider_mode'), role: field('role') });
        } else await adminRequest('/api/admin/feedback/update', { id: Number(row.dataset.adminRow), status: field('status'), admin_note: field('admin_note') });
        toastMsg('已保存'); await load();
      } catch (e) { showError(e); } finally { button.disabled = false; }
    }
  });
  await load();
}

function adminDashboardMarkup(data) {
  const trend = Array.isArray(data.trend) ? data.trend : [];
  const max = Math.max(1, ...trend.map(row => Number(row.requests) || 0));
  const trendBars = trend.length ? trend.map(row => '<div class="admin-trend-bar" title="' + esc(row.day) + '"><i style="height:' + Math.max(4, Math.round(Number(row.requests || 0) / max * 70)) + 'px"></i><span>' + Number(row.requests || 0) + '</span><small>' + esc(String(row.day || '').slice(5)) + '</small></div>').join('') : '<span class="admin-muted">暂无调用数据</span>';
  const status = value => value === 'ok' ? '正常' : value === 'warning' ? '需检查' : value === 'error' ? '异常' : '暂无';
  const providers = (data.providers || []).map(row => '<tr><td>' + esc(row.label || row.id) + '</td><td>' + (row.configured ? '<b class="admin-ok">已配置</b>' : '<span class="admin-muted">未配置</span>') + '</td><td>' + esc(row.model || '-') + '</td></tr>').join('');
  const failures = (data.failures || []).slice(0, 8).map(row => '<tr><td>' + Number(row.status) + '</td><td>' + esc(row.provider + ' / ' + row.kind) + '</td><td>' + Number(row.requests || 0) + '</td><td>' + esc(row.last_day || '') + '</td></tr>').join('') || '<tr><td colspan="4" class="admin-muted">暂无失败请求</td></tr>';
  const timeouts = (data.timeouts || []).map(row => '<li>' + esc(row.provider + ' / ' + row.kind) + ' · ' + Number(row.requests || 0) + ' 次</li>').join('') || '<li class="admin-muted">暂无超时请求</li>';
  const backups = (data.backups || []).map(row => '<li><span>' + esc(row.file) + '</span><b class="' + (row.ok ? 'admin-ok' : 'admin-bad') + '">' + (row.ok ? '校验通过' : '校验失败') + '</b></li>').join('') || '<li class="admin-muted">暂无备份记录</li>';
  const media = Object.values(data.media || {}).map(row => {
    const hasConfiguration = Object.prototype.hasOwnProperty.call(row, 'configured');
    const health = row.availability === 'available' ? { label: '可用', className: 'admin-ok' }
      : row.availability === 'unavailable' ? { label: '不可用', className: 'admin-bad' }
        : hasConfiguration && row.configured ? { label: '已配置 · 未探测', className: 'admin-muted' }
          : hasConfiguration ? { label: '未配置', className: 'admin-bad' }
            : row.status === 'ok' ? { label: '完整', className: 'admin-ok' }
              : row.status === 'error' ? { label: '异常', className: 'admin-bad' }
                : row.status === 'warning' ? { label: '需检查', className: 'admin-muted' }
                  : { label: '未知', className: 'admin-muted' };
    const detail = row.model ? ' · ' + esc(row.model) : '';
    const inventory = Number.isFinite(Number(row.files)) ? ' · 文件 ' + Number(row.files) : '';
    const empty = Number.isFinite(Number(row.zeroByte)) ? ' · 零字节 ' + Number(row.zeroByte) : '';
    const missing = Number.isFinite(Number(row.missingMedia)) ? ' · 缺失 ' + Number(row.missingMedia) : '';
    return '<li><span>' + esc(row.label || '') + detail + inventory + empty + missing + '</span><b class="' + health.className + '" title="' + esc(row.probeNote || '') + '">' + health.label + '</b></li>';
  }).join('');
  const releases = (data.release?.history || []).map(row => '<li><span>' + esc(row.action === 'rollback' ? '回滚 · ' : '发布 · ') + esc(row.version) + '</span><small>' + esc(row.releasedAt || '') + '</small><b class="' + (row.status === 'active' ? 'admin-ok' : 'admin-muted') + '">' + esc(row.status) + '</b>' + (row.note ? '<p class="admin-muted">' + esc(row.note) + '</p>' : '') + (row.commit ? '<small>Git ' + esc(row.commit.slice(0, 12)) + '</small>' : '') + '</li>').join('') || '<li class="admin-muted">暂无记录</li>';
  const speaking = data.importReport?.speaking;
  const speakingStatus = status(speaking?.status);
  const speakingSections = Object.entries(speaking?.bySection || {}).sort(([a], [b]) => a.localeCompare(b)).map(([section, count]) => section + ' ' + Number(count)).join(' · ') || '暂无分节数据';
  const speakingReport = '<section class="admin-panel"><h5>口语题库与媒体校验</h5><div class="admin-kpi"><b>' + Number(speaking?.total || 0) + '</b><span>题目</span></div><p class="admin-status-' + esc(speaking?.status || 'unavailable') + '">' + speakingStatus + ' · 缺题面 ' + Number(speaking?.missingPrompt || 0) + ' · 媒体引用 ' + Number(speaking?.mediaReferences || 0) + '</p><p class="admin-muted">缺失资源 ' + Number(speaking?.missingMedia || 0) + ' · 零字节资源 ' + Number(speaking?.zeroByteMedia || 0) + '</p><p class="admin-muted">' + esc(speakingSections) + '</p></section>';
  return '<section class="admin-dashboard"><div class="admin-dashboard-head"><div><h4>运行总览</h4><p>过去 14 天的调用、失败、配置与数据完整性。</p></div><span class="admin-muted">' + esc(data.generatedAt || '') + '</span></div>' +
    '<div class="admin-dashboard-grid"><section class="admin-panel admin-panel-wide"><h5>API 调用趋势</h5><div class="admin-trend">' + trendBars + '</div></section>' +
    '<section class="admin-panel"><h5>题库导入校验</h5><div class="admin-kpi"><b>' + Number(data.importReport?.total || 0) + '</b><span>题目</span></div><p class="admin-status-' + esc(data.importReport?.status || '') + '">' + status(data.importReport?.status) + ' · 缺题干 ' + Number(data.importReport?.missingPrompt || 0) + ' · 缺答案 ' + Number(data.importReport?.missingAnswer || 0) + '</p></section>' +
    speakingReport +
    '<section class="admin-panel"><h5>音频、图片、模型</h5><ul class="admin-list">' + media + '</ul></section>' +
    '<section class="admin-panel admin-panel-wide"><h5>失败请求</h5><table class="admin-table"><thead><tr><th>状态</th><th>来源</th><th>次数</th><th>最近</th></tr></thead><tbody>' + failures + '</tbody></table></section>' +
    '<section class="admin-panel"><h5>超时请求</h5><ul class="admin-list">' + timeouts + '</ul></section>' +
    '<section class="admin-panel"><h5>提供商配置</h5><table class="admin-table"><thead><tr><th>服务</th><th>状态</th><th>模型</th></tr></thead><tbody>' + providers + '</tbody></table></section>' +
    '<section class="admin-panel"><h5>备份完整性</h5><ul class="admin-list">' + backups + '</ul></section>' +
    '<section class="admin-panel"><h5>版本发布与回滚</h5><p>当前版本 <b>' + esc(data.release?.current || '-') + '</b></p><ul class="admin-list admin-release-list">' + releases + '</ul><p class="admin-muted">' + esc(data.release?.note || '暂无记录') + '</p></section></div></section>';
}

function adminUsersMarkup(users) {
  if (!users.length) return '<p>暂无账户</p>';
  return users.map(u => '<section data-admin-row="' + Number(u.id) + '" style="padding:12px 0;border-bottom:1px solid var(--border)"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px"><strong>' + esc(u.username) + '</strong><span>' + (u.soft_deleted_at ? '已停用' : '正常') + '</span><span>今日赠送：' + (u.quota?.unlimited ? '不限' : Number(u.quota?.used || 0) + ' / ' + Number(u.daily_call_limit)) + '</span><span>总调用：' + Number(u.today_requests) + '</span></div><div style="display:flex;gap:12px;flex-wrap:wrap;align-items:end"><label>每日赠送次数<br><input name="daily_call_limit" aria-label="' + esc(u.username) + ' 每日赠送次数" type="number" min="0" max="100000" step="1" value="' + Number(u.daily_call_limit) + '" style="width:120px"></label><label>每分钟次数<br><input name="rpm_limit" type="number" min="1" max="1000" step="1" value="' + Number(u.rpm_limit) + '" style="width:100px"></label><label>提供商模式<br><select name="provider_mode"><option value="gift"' + (u.provider_mode === 'gift' ? ' selected' : '') + '>站内赠送</option><option value="custom"' + (u.provider_mode === 'custom' ? ' selected' : '') + '>个人配置</option></select></label><label>权限<br><select name="role"><option value="user"' + (u.role !== 'admin' ? ' selected' : '') + '>用户</option><option value="admin"' + (u.role === 'admin' ? ' selected' : '') + '>管理员</option></select></label><button class="a-btn primary" data-admin-save-user>保存</button></div></section>').join('');
}

function adminFeedbackMarkup(rows) {
  if (!rows.length) return '<p>暂无反馈</p>';
  const statuses = { open: '待处理', in_progress: '处理中', resolved: '已解决', closed: '已关闭' };
  return rows.map(f => '<section data-admin-row="' + Number(f.id) + '" style="padding:12px 0;border-bottom:1px solid var(--border)"><strong>' + esc(f.title || f.type) + '</strong><div style="font-size:12px;color:var(--text2)">' + esc(f.username) + ' &middot; ' + esc(f.created_at) + '</div><p style="white-space:pre-wrap;overflow-wrap:anywhere">' + esc(f.body) + '</p><label>状态 <select name="status">' + Object.entries(statuses).map(([value, label]) => '<option value="' + value + '"' + (f.status === value ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></label><label style="display:block;margin-top:8px">回复<textarea name="admin_note" rows="3" maxlength="5000" style="display:block;width:100%;box-sizing:border-box">' + esc(f.admin_note || '') + '</textarea></label><button class="a-btn primary" data-admin-save-feedback style="margin-top:8px">保存回复</button></section>').join('');
}

registerAction('open-admin', function () { openAdminPanel(); });
