const state = {
  mode: 'login',
  token: localStorage.getItem('token') || '',
  user: null,
  accountQuery: {
    page: 1,
    pageSize: 10,
    search: '',
    enabled: 'all',
    todayStatus: 'all',
    sort: 'memberDays',
    order: 'asc',
  },
  accountPagination: null,
  resultQuery: {
    page: 1,
    pageSize: 20,
    name: '',
  },
  resultPagination: null,
};

const $ = (selector) => document.querySelector(selector);
let midnightTimer = null;

function showMessage(message) {
  const node = $('#message');
  node.textContent = message;
  node.classList.add('show');
  window.setTimeout(() => node.classList.remove('show'), 3200);
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined) {
    headers['content-type'] = headers['content-type'] || 'application/json';
  }
  if (state.token) headers.authorization = `Bearer ${state.token}`;

  const response = await fetch(path, {
    ...options,
    headers,
  });
  if (response.status === 204) return null;
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.error || '请求失败');
  }
  return body;
}

function accountsPath() {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(state.accountQuery)) {
    if (value === '' || value === null || value === undefined) continue;
    params.set(key, String(value));
  }
  return `/glados-accounts?${params.toString()}`;
}

function resultsPath() {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(state.resultQuery)) {
    if (value === '' || value === null || value === undefined) continue;
    params.set(key, String(value));
  }
  return `/checkin-results?${params.toString()}`;
}

function setMode(mode) {
  state.mode = mode;
  $('#loginTab').classList.toggle('active', mode === 'login');
  $('#registerTab').classList.toggle('active', mode === 'register');
  $('#authSubmit').textContent = mode === 'login' ? '登录' : '注册';
}

function renderSession() {
  const signedIn = Boolean(state.token && state.user);
  $('#authView').classList.toggle('hidden', signedIn);
  $('#appView').classList.toggle('hidden', !signedIn);
  $('#logoutBtn').classList.toggle('hidden', !signedIn);
  if (signedIn) {
    $('#userEmail').textContent = state.user.email;
    $('#userRole').textContent = state.user.role === 'admin' ? '管理员' : '普通用户';
  }
}

function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '-';
  return Number(value).toFixed(digits).replace(/\.?0+$/, '');
}

function formatDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  }).formatToParts(date).reduce((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function todayStatusText(status) {
  if (status === 'checked') return '已签到';
  if (status === 'failed') return '签到失败';
  return '未签到';
}

function todayStatusClass(status) {
  if (status === 'checked') return 'status-checked';
  if (status === 'failed') return 'status-failed-pill';
  return 'status-pending';
}

function triggerText(value) {
  if (value === 'manual') return '手动';
  if (value === 'scheduled') return '自动';
  return value || '-';
}

function syncAccountFilterForm() {
  const form = $('#accountFilterForm');
  if (!form) return;
  form.search.value = state.accountQuery.search;
  form.enabled.value = state.accountQuery.enabled;
  form.todayStatus.value = state.accountQuery.todayStatus;
  form.sort.value = state.accountQuery.sort;
  form.order.value = state.accountQuery.order;
}

function readAccountFilterForm() {
  const form = $('#accountFilterForm');
  state.accountQuery = {
    ...state.accountQuery,
    page: 1,
    search: form.search.value.trim(),
    enabled: form.enabled.value,
    todayStatus: form.todayStatus.value,
    sort: form.sort.value,
    order: form.order.value,
  };
}

function pageSizeSelect(current, options) {
  return `
    <label class="page-size">
      每页
      <select data-page-size>
        ${options.map((value) => `<option value="${value}" ${value === current ? 'selected' : ''}>${value} 条</option>`).join('')}
      </select>
    </label>
  `;
}

function serialNumber(pagination, index) {
  return ((pagination?.page ?? 1) - 1) * (pagination?.pageSize ?? 0) + index + 1;
}

function renderAccountPagination(pagination) {
  const root = $('#accountPagination');
  root.innerHTML = '';
  state.accountPagination = pagination;
  if (!pagination) return;

  const start = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const end = Math.min(pagination.total, pagination.page * pagination.pageSize);
  root.innerHTML = `
    <span class="pagination-summary">${start}-${end} / ${pagination.total} 条 · 第 ${pagination.page} / ${pagination.totalPages} 页</span>
    <div class="pagination-actions">
      ${pageSizeSelect(pagination.pageSize, [10, 20, 50, 100])}
      <button class="ghost" data-page="prev" ${pagination.hasPrev ? '' : 'disabled'}>上一页</button>
      <button class="ghost" data-page="next" ${pagination.hasNext ? '' : 'disabled'}>下一页</button>
    </div>
  `;
}

function syncResultFilterForm() {
  const form = $('#resultFilterForm');
  if (!form) return;
  form.name.value = state.resultQuery.name;
}

function readResultFilterForm() {
  const form = $('#resultFilterForm');
  state.resultQuery = {
    ...state.resultQuery,
    page: 1,
    name: form.name.value.trim(),
  };
}

function renderResultPagination(pagination) {
  const root = $('#resultPagination');
  root.innerHTML = '';
  state.resultPagination = pagination;
  if (!pagination) return;

  const start = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const end = Math.min(pagination.total, pagination.page * pagination.pageSize);
  root.innerHTML = `
    <span class="pagination-summary">${start}-${end} / ${pagination.total} 条 · 第 ${pagination.page} / ${pagination.totalPages} 页</span>
    <div class="pagination-actions">
      ${pageSizeSelect(pagination.pageSize, [20, 50, 100])}
      <button class="ghost" data-page="prev" ${pagination.hasPrev ? '' : 'disabled'}>上一页</button>
      <button class="ghost" data-page="next" ${pagination.hasNext ? '' : 'disabled'}>下一页</button>
    </div>
  `;
}

function renderAccounts(accounts, pagination) {
  const root = $('#accountList');
  root.innerHTML = '';
  if (!accounts.length) {
    const hasFilters = state.accountQuery.search
      || state.accountQuery.enabled !== 'all'
      || state.accountQuery.todayStatus !== 'all';
    root.innerHTML = `<p class="muted">${hasFilters ? '没有匹配的 GLaDOS 账号。' : '还没有 GLaDOS 账号。'}</p>`;
    return;
  }
  for (const [index, account] of accounts.entries()) {
    const row = document.createElement('div');
    row.className = 'row account-row';
    const canCheckin = account.canCheckin && account.todayCheckinStatus !== 'checked';
    const checkinButton = canCheckin
      ? `<button data-action="checkin" data-id="${account.id}">立即签到</button>`
      : '';
    const statusPill = `<span class="status-pill ${todayStatusClass(account.todayCheckinStatus)}">${todayStatusText(account.todayCheckinStatus)}</span>`;
    const enabledClass = account.enabled ? 'on' : 'off';
    const enabledText = account.enabled ? '启用' : '停用';
    row.innerHTML = `
      <div class="row-index">${serialNumber(pagination, index)}</div>
      <div class="account-main">
        <div class="account-title">
          <strong>${escapeHtml(account.displayName)}</strong>
          <span class="account-plan">${escapeHtml(account.plan ?? '-')}</span>
        </div>
        <div class="metric-grid">
          <span><b>会员天数</b>${formatNumber(account.memberDays)} 天</span>
          <span><b>积分</b>${formatNumber(account.points, 0)}</span>
          <span><b>今日签到时间</b>${formatDateTime(account.todayCheckinAt)}</span>
          <span><b>最近签到时间</b>${formatDateTime(account.lastCheckinAt)}</span>
          <span><b>最近奖励</b>${formatNumber(account.lastCheckinReward, 0)} Points</span>
          <span><b>最近结果</b>${escapeHtml(account.lastMessage || '-')}</span>
        </div>
      </div>
      <div class="row-actions">
        ${statusPill}
        ${checkinButton}
        <button class="ghost" data-action="status" data-id="${account.id}">刷新状态</button>
        <button class="ghost" data-action="cookie" data-id="${account.id}">更新 Cookie</button>
        <button class="switch ${enabledClass}" data-action="toggle" data-id="${account.id}" data-enabled="${account.enabled}" role="switch" aria-checked="${account.enabled}">
          <span></span>${enabledText}
        </button>
        <button class="danger" data-action="delete" data-id="${account.id}" data-name="${escapeHtml(account.displayName)}">删除</button>
      </div>
    `;
    root.append(row);
  }
}

function renderResults(results, pagination) {
  const root = $('#resultList');
  root.innerHTML = '';
  if (!results.length) {
    root.innerHTML = `<p class="muted">${state.resultQuery.name ? '没有匹配的签到记录。' : '暂无签到记录。'}</p>`;
    return;
  }
  for (const [index, result] of results.entries()) {
    const row = document.createElement('div');
    row.className = 'row result-row';
    row.innerHTML = `
      <div class="row-index">${serialNumber(pagination, index)}</div>
      <div>
        <strong>${escapeHtml(result.accountName)}</strong>
        <span class="status-${result.status}">${result.status}</span>
        <span class="muted line">签到时间：${formatDateTime(result.finishedAt)} · 类型：${triggerText(result.triggerType)} · 剩余：${result.leftDays ?? '-'} 天</span>
        <span class="muted line">${escapeHtml(result.message)}</span>
      </div>
    `;
    root.append(row);
  }
}

async function loadDashboard() {
  const [me, accounts, settings, results] = await Promise.all([
    api('/auth/me'),
    api(accountsPath()),
    api('/notification-settings'),
    api(resultsPath()),
  ]);
  state.user = me.user;
  renderSession();
  if (accounts.pagination && accounts.pagination.total > 0 && accounts.pagination.page > accounts.pagination.totalPages) {
    state.accountQuery.page = accounts.pagination.totalPages;
    await loadDashboard();
    return;
  }
  if (results.pagination && results.pagination.total > 0 && results.pagination.page > results.pagination.totalPages) {
    state.resultQuery.page = results.pagination.totalPages;
    await loadDashboard();
    return;
  }
  syncAccountFilterForm();
  syncResultFilterForm();
  renderAccounts(accounts.accounts, accounts.pagination);
  renderAccountPagination(accounts.pagination);
  renderResults(results.results, results.pagination);
  renderResultPagination(results.pagination);
  if (settings.settings) {
    $('#settingsForm').recipientEmail.value = settings.settings.recipientEmail;
    $('#settingsForm').emailEnabled.checked = settings.settings.emailEnabled;
    $('#settingsForm').failureEmailEnabled.checked = settings.settings.failureEmailEnabled;
    $('#settingsForm').dailySummaryEnabled.checked = settings.settings.dailySummaryEnabled;
  }
  scheduleMidnightRefresh();
}

function scheduleMidnightRefresh() {
  if (midnightTimer) window.clearTimeout(midnightTimer);
  const now = new Date();
  const next = new Date(now);
  next.setHours(24, 0, 2, 0);
  midnightTimer = window.setTimeout(() => {
    loadDashboard().catch((error) => showMessage(error.message));
  }, next.getTime() - now.getTime());
}

$('#loginTab').addEventListener('click', () => setMode('login'));
$('#registerTab').addEventListener('click', () => setMode('register'));

$('#authForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = {
    email: form.email.value,
    password: form.password.value,
  };
  try {
    if (state.mode === 'register') {
      await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showMessage('注册成功，请先验证邮箱。');
      setMode('login');
      return;
    }
    const body = await api('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    state.token = body.token;
    state.user = body.user;
    localStorage.setItem('token', state.token);
    renderSession();
    await loadDashboard();
  } catch (error) {
    showMessage(error.message);
  }
});

$('#accountForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await api('/glados-accounts', {
      method: 'POST',
      body: JSON.stringify({
        cookie: form.cookie.value,
      }),
    });
    form.reset();
    showMessage('账号已添加。');
    await loadDashboard();
  } catch (error) {
    showMessage(error.message);
  }
});

$('#settingsForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await api('/notification-settings', {
      method: 'PATCH',
      body: JSON.stringify({
        recipientEmail: form.recipientEmail.value,
        emailEnabled: form.emailEnabled.checked,
        failureEmailEnabled: form.failureEmailEnabled.checked,
        dailySummaryEnabled: form.dailySummaryEnabled.checked,
      }),
    });
    showMessage('设置已保存。');
  } catch (error) {
    showMessage(error.message);
  }
});

$('#accountFilterForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  readAccountFilterForm();
  try {
    await loadDashboard();
  } catch (error) {
    showMessage(error.message);
  }
});

$('#accountFilterReset').addEventListener('click', async () => {
  state.accountQuery = {
    page: 1,
    pageSize: 10,
    search: '',
    enabled: 'all',
    todayStatus: 'all',
    sort: 'memberDays',
    order: 'asc',
  };
  syncAccountFilterForm();
  try {
    await loadDashboard();
  } catch (error) {
    showMessage(error.message);
  }
});

$('#accountPagination').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-page]');
  if (!button || button.disabled || !state.accountPagination) return;
  const nextPage = button.dataset.page === 'prev'
    ? state.accountPagination.page - 1
    : state.accountPagination.page + 1;
  state.accountQuery.page = nextPage;
  try {
    await loadDashboard();
  } catch (error) {
    showMessage(error.message);
  }
});

$('#accountPagination').addEventListener('change', async (event) => {
  const select = event.target.closest('select[data-page-size]');
  if (!select) return;
  state.accountQuery.page = 1;
  state.accountQuery.pageSize = Number(select.value);
  try {
    await loadDashboard();
  } catch (error) {
    showMessage(error.message);
  }
});

$('#resultFilterForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  readResultFilterForm();
  try {
    await loadDashboard();
  } catch (error) {
    showMessage(error.message);
  }
});

$('#resultFilterReset').addEventListener('click', async () => {
  state.resultQuery = {
    page: 1,
    pageSize: 20,
    name: '',
  };
  syncResultFilterForm();
  try {
    await loadDashboard();
  } catch (error) {
    showMessage(error.message);
  }
});

$('#resultPagination').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-page]');
  if (!button || button.disabled || !state.resultPagination) return;
  const nextPage = button.dataset.page === 'prev'
    ? state.resultPagination.page - 1
    : state.resultPagination.page + 1;
  state.resultQuery.page = nextPage;
  try {
    await loadDashboard();
  } catch (error) {
    showMessage(error.message);
  }
});

$('#resultPagination').addEventListener('change', async (event) => {
  const select = event.target.closest('select[data-page-size]');
  if (!select) return;
  state.resultQuery.page = 1;
  state.resultQuery.pageSize = Number(select.value);
  try {
    await loadDashboard();
  } catch (error) {
    showMessage(error.message);
  }
});

$('#accountList').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = button.dataset.id;
  try {
    if (button.dataset.action === 'checkin') {
      button.disabled = true;
      const body = await api(`/glados-accounts/${id}/checkin`, { method: 'POST', body: '{}' });
      showMessage(body.message || '签到完成。');
      await loadDashboard();
    }
    if (button.dataset.action === 'status') {
      button.disabled = true;
      await api(`/glados-accounts/${id}/status`, { method: 'POST', body: '{}' });
      showMessage('账号状态已刷新。');
      await loadDashboard();
    }
    if (button.dataset.action === 'toggle') {
      await api(`/glados-accounts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: button.dataset.enabled !== 'true' }),
      });
      await loadDashboard();
    }
    if (button.dataset.action === 'cookie') {
      const cookie = window.prompt('粘贴新的 GLaDOS Cookie');
      if (!cookie) return;
      await api(`/glados-accounts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ cookie }),
      });
      showMessage('Cookie 已更新。');
      await loadDashboard();
    }
    if (button.dataset.action === 'delete') {
      const name = button.dataset.name || '该账号';
      if (!window.confirm(`确认删除 ${name}？删除后不会继续自动签到。`)) return;
      await api(`/glados-accounts/${id}`, { method: 'DELETE' });
      showMessage('账号已删除。');
      await loadDashboard();
    }
  } catch (error) {
    showMessage(error.message);
  }
});

$('#refreshBtn').addEventListener('click', () => {
  loadDashboard().catch((error) => showMessage(error.message));
});

$('#logoutBtn').addEventListener('click', () => {
  state.token = '';
  state.user = null;
  localStorage.removeItem('token');
  renderSession();
});

setMode('login');
if (state.token) {
  loadDashboard().catch(() => {
    state.token = '';
    localStorage.removeItem('token');
    renderSession();
  });
} else {
  renderSession();
}
