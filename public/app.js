// ── Utilities ────────────────────────────────────

function formatMoney(amount) {
  const num = parseFloat(amount) || 0;
  if (num === Math.floor(num)) {
    return num.toLocaleString('zh-CN');
  }
  return num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function timeAgo(isoString) {
  const then = new Date(isoString);
  const now = new Date();
  const seconds = Math.floor((now - then) / 1000);
  if (seconds < 60) return '刚刚';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + ' 分钟前';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + ' 小时前';
  const days = Math.floor(hours / 24);
  if (days < 30) return days + ' 天前';
  return then.toLocaleDateString('zh-CN');
}

function getParam(name) {
  const params = new URLSearchParams(window.location.search);
  return params.get(name);
}

// User identity
function getUserId() {
  let id = sessionStorage.getItem('userId');
  if (!id) {
    id = 'user-' + Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem('userId', id);
  }
  return id;
}

// ── Page Detection ──────────────────────────────

const isEditorPage = document.getElementById('quill-editor') !== null;

// ── List Page Logic ─────────────────────────────

if (!isEditorPage) {
  const socket = io();
  socket.emit('join-list');

  let proposalsCache = [];
  let myName = localStorage.getItem('myName') || '';

  // Stats sidebar toggle for mobile
  const statsToggle = document.getElementById('stats-toggle-btn');
  const statsSidebar = document.getElementById('stats-sidebar');
  if (statsToggle && statsSidebar) {
    statsToggle.addEventListener('click', () => {
      const open = statsSidebar.style.display === 'block';
      statsSidebar.style.display = open ? '' : 'block';
      statsToggle.textContent = open ? '📊' : '✕';
      if (!open) {
        statsSidebar.scrollIntoView({ behavior: 'smooth' });
      }
    });
    // On desktop (min-width 640px), always show sidebar
    const mq = window.matchMedia('(min-width: 640px)');
    function handleMq(e) {
      if (e.matches) {
        statsSidebar.style.display = '';
        statsToggle.style.display = 'none';
      } else {
        statsSidebar.style.display = '';
        statsToggle.style.display = 'flex';
      }
    }
    handleMq(mq);
    mq.addEventListener('change', handleMq);
  }

  function getName() {
    if (myName) return myName;
    myName = prompt('请输入你的名字（用于贡献统计）：');
    if (myName && myName.trim()) {
      myName = myName.trim();
      localStorage.setItem('myName', myName);
      return myName;
    }
    myName = '匿名';
    return myName;
  }

  async function loadProposals() {
    try {
      const res = await fetch('/api/proposals');
      proposalsCache = await res.json();
      renderList(proposalsCache);
    } catch (err) {
      console.error('Failed to load proposals:', err);
    }
  }

  async function loadStats() {
    try {
      const res = await fetch('/api/stats/today');
      const stats = await res.json();
      renderStats(stats);
    } catch (err) {
      console.error('Failed to load stats:', err);
    }
  }

  function renderStats(stats) {
    document.getElementById('stats-date').textContent =
      '日期：' + new Date(stats.date + 'T00:00:00').toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });

    document.getElementById('stats-total').textContent =
      '今日总加码：¥ ' + formatMoney(stats.totalAmount);

    const peopleEl = document.getElementById('stats-people');
    const sorted = Object.entries(stats.people).sort((a, b) => b[1].amount - a[1].amount);

    if (sorted.length === 0) {
      peopleEl.innerHTML = '<li class="stats-empty">今日暂无贡献</li>';
    } else {
      peopleEl.innerHTML = sorted.map(([name, data], i) => {
        const medal = i === 0 ? '🥇 ' : i === 1 ? '🥈 ' : i === 2 ? '🥉 ' : '';
        return '<li>' +
          '<span class="stats-rank">' + medal + '</span>' +
          '<span class="stats-name">' + escapeHtml(name) + '</span>' +
          '<span class="stats-amount">¥ ' + formatMoney(data.amount) + '</span>' +
          '<span class="stats-count">(' + data.count + '次)</span>' +
          '</li>';
      }).join('');
    }

    const recentEl = document.getElementById('stats-recent-list');
    const recent = stats.list.slice(0, 10);
    if (recent.length === 0) {
      recentEl.innerHTML = '<li class="stats-empty">暂无记录</li>';
    } else {
      recentEl.innerHTML = recent.map(t => {
        const tDate = new Date(t.created_at);
        const time = tDate.getHours().toString().padStart(2, '0') + ':' +
                     tDate.getMinutes().toString().padStart(2, '0') + ':' +
                     tDate.getSeconds().toString().padStart(2, '0');
        return '<li>' +
          '<span class="recent-name">' + escapeHtml(t.name) + '</span>' +
          '<span class="recent-desc">向「' + escapeHtml(t.proposal_title) + '」</span>' +
          '<span class="recent-amount">+¥ ' + formatMoney(t.amount) + '</span>' +
          '<span class="recent-time">' + time + '</span>' +
          '</li>';
      }).join('');
    }
  }

  function groupByDate(proposals) {
    const groups = new Map();
    proposals.forEach(p => {
      const date = new Date(p.created_at).toLocaleDateString('zh-CN');
      if (!groups.has(date)) groups.set(date, []);
      groups.get(date).push(p);
    });
    return groups;
  }

  function renderList(proposals) {
    const tbody = document.getElementById('proposal-tbody');
    const empty = document.getElementById('empty-state');

    if (proposals.length === 0) {
      tbody.innerHTML = '';
      empty.style.display = 'block';
      return;
    }

    empty.style.display = 'none';
    const groups = groupByDate(proposals);

    let html = '';
    groups.forEach((items, date) => {
      const today = new Date().toLocaleDateString('zh-CN');
      const yesterday = new Date(Date.now() - 86400000).toLocaleDateString('zh-CN');
      let label = date;
      if (date === today) label = '今天 ' + date;
      else if (date === yesterday) label = '昨天 ' + date;

      html += '<tr class="date-group-row"><td colspan="5"><div class="date-group-header">' +
        '<span class="date-dot">⚽</span> ' + label +
        '<span class="date-count">' + items.length + ' 个方案</span>' +
        '</div></td></tr>';

      items.forEach(p => {
        const hasContributors = p.contributors && p.contributors.length > 0;
        const contribSummary = hasContributors
          ? p.contributors.slice(0, 3).map(c => escapeHtml(c.name) + ' ¥' + formatMoney(c.amount)).join('  ')
          : '暂无投入';

        html += '<tr class="proposal-row" data-id="' + p.id + '">' +
          '<td>' +
            '<span class="expand-toggle" data-id="' + p.id + '">▶</span> ' +
            escapeHtml(p.title) +
          '</td>' +
          '<td class="investment-cell">¥ <span class="inv-amount">' + formatMoney(p.investment_amount) + '</span></td>' +
          '<td class="bump-cell">' +
            '<button class="bump-btn bump-5" data-id="' + p.id + '" data-amount="5">+5</button>' +
            '<button class="bump-btn bump-10" data-id="' + p.id + '" data-amount="10">+10</button>' +
            '<button class="bump-btn bump-20" data-id="' + p.id + '" data-amount="20">+20</button>' +
            '<button class="bump-btn bump-50" data-id="' + p.id + '" data-amount="50">+50</button>' +
          '</td>' +
          '<td class="time-cell">' + timeAgo(p.updated_at) + '</td>' +
          '<td class="del-cell"><button class="del-btn" data-id="' + p.id + '" title="删除方案">✕</button></td>' +
          '</tr>' +
          '<tr class="contrib-row" id="contrib-' + p.id + '" style="display:none">' +
            '<td colspan="5"><div class="contrib-panel">' +
              '<div class="contrib-title">投入明细</div>' +
              (hasContributors
                ? '<ul class="contrib-list">' + p.contributors.map(c =>
                    '<li>' +
                      '<span class="contrib-name">' + escapeHtml(c.name) + '</span>' +
                      '<span class="contrib-bar-wrap"><span class="contrib-bar" style="width:' +
                        Math.max(5, Math.round(c.amount / p.contributors[0].amount * 100)) + '%"></span></span>' +
                      '<span class="contrib-amount">¥ ' + formatMoney(c.amount) + '</span>' +
                      '<span class="contrib-count">' + c.count + '次</span>' +
                    '</li>'
                  ).join('') + '</ul>'
                : '<p class="contrib-empty">暂无投入记录</p>') +
              '<div class="contrib-summary">' + contribSummary + '</div>' +
            '</div></td>' +
          '</tr>';
      });
    });

    tbody.innerHTML = html;

    // Click row to enter editor (exclude buttons and expand toggle)
    tbody.querySelectorAll('.proposal-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('button') || e.target.classList.contains('expand-toggle')) return;
        window.location.href = '/editor.html?id=' + row.dataset.id;
      });
    });

    // Expand/collapse contributors
    tbody.querySelectorAll('.expand-toggle').forEach(toggle => {
      toggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = toggle.dataset.id;
        const contribRow = document.getElementById('contrib-' + id);
        if (contribRow.style.display === 'none') {
          contribRow.style.display = '';
          toggle.textContent = '▼';
        } else {
          contribRow.style.display = 'none';
          toggle.textContent = '▶';
        }
      });
    });

    // Quick-add buttons
    tbody.querySelectorAll('.bump-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const name = getName();
        if (!name) return;
        const id = btn.dataset.id;
        const amount = parseFloat(btn.dataset.amount);
        btn.classList.add('bumping');
        try {
          const res = await fetch('/api/proposals/' + id + '/add-investment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount, name })
          });
          const data = await res.json();
          showUndoToast(id, data.txId, amount);
        } catch (err) {
          console.error('Failed to add investment:', err);
        }
        setTimeout(() => btn.classList.remove('bumping'), 300);
      });
    });

    // Delete buttons
    tbody.querySelectorAll('.del-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm('确定删除该方案？所有投入记录也将清除。')) return;
        try {
          await fetch('/api/proposals/' + btn.dataset.id, { method: 'DELETE' });
        } catch (err) {
          console.error('Failed to delete:', err);
        }
      });
    });
  }

  socket.on('investment-bumped', (data) => {
    const found = proposalsCache.find(p => p.id === data.id);
    if (found) {
      found.investment_amount = data.investment_amount;
      found.updated_at = data.updated_at;
      renderList(proposalsCache);
    }
  });

  socket.on('stats-updated', (stats) => {
    renderStats(stats);
  });

  socket.on('proposal-deleted', (data) => {
    proposalsCache = proposalsCache.filter(p => p.id !== data.id);
    renderList(proposalsCache);
  });

  let undoTimer = null;
  let undoToastEl = null;

  function showUndoToast(proposalId, txId, amount) {
    if (undoTimer) clearTimeout(undoTimer);
    if (undoToastEl) undoToastEl.remove();

    undoToastEl = document.createElement('div');
    undoToastEl.className = 'undo-toast';
    undoToastEl.innerHTML = '<span>已加码 +¥' + formatMoney(amount) + '</span>' +
      '<button class="undo-btn" data-proposal="' + proposalId + '" data-txid="' + txId + '">撤销</button>';
    document.body.appendChild(undoToastEl);

    requestAnimationFrame(() => undoToastEl.classList.add('show'));

    undoTimer = setTimeout(() => {
      if (undoToastEl) {
        undoToastEl.classList.remove('show');
        setTimeout(() => { if (undoToastEl) { undoToastEl.remove(); undoTimer = null; undoToastEl = null; } }, 300);
      }
    }, 8000);

    undoToastEl.querySelector('.undo-btn').addEventListener('click', async (e) => {
      const pid = e.target.dataset.proposal;
      const tid = e.target.dataset.txid;
      try {
        const res = await fetch('/api/proposals/' + pid + '/undo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ txId: tid })
        });
        if (res.ok) {
          undoToastEl.classList.remove('show');
          setTimeout(() => { if (undoToastEl) { undoToastEl.remove(); undoTimer = null; undoToastEl = null; } }, 300);
        }
      } catch (err) {
        console.error('Undo failed:', err);
      }
    });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  document.getElementById('new-proposal-btn').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/proposals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Untitled' })
      });
      const data = await res.json();
      window.location.href = '/editor.html?id=' + data.id;
    } catch (err) {
      console.error('Failed to create proposal:', err);
    }
  });

  loadProposals();
  loadStats();
  setInterval(loadProposals, 10000);
}

// ── Editor Page Logic ───────────────────────────

if (isEditorPage) {
  const proposalId = getParam('id');
  const myUserId = getUserId();

  if (!proposalId) {
    window.location.href = '/';
  }

  // Quill init
  const quill = new Quill('#quill-editor', {
    theme: 'snow',
    placeholder: '开始制定战术方案...',
    modules: {
      toolbar: [
        [{ 'header': [1, 2, 3, false] }],
        ['bold', 'italic', 'underline', 'strike'],
        [{ 'list': 'ordered' }, { 'list': 'bullet' }],
        ['blockquote', 'code-block'],
        ['link'],
        ['clean']
      ]
    }
  });

  // Socket
  const socket = io();
  let lastSequenceNumber = -1;
  let isUpdatingFromRemote = false;

  // UI elements
  const titleInput = document.getElementById('proposal-title');
  const investmentInput = document.getElementById('investment-input');
  const investmentFormatted = document.getElementById('investment-formatted');
  const usersList = document.getElementById('users-list');
  const saveIndicator = document.getElementById('save-indicator');

  // Remote cursors
  const remoteCursors = new Map(); // userId -> { element, caret, label }
  const cursorColors = {};

  function createRemoteCursor(userId, userName, color) {
    const container = document.createElement('div');
    container.className = 'remote-cursor';
    container.id = 'cursor-' + userId;

    const caret = document.createElement('div');
    caret.className = 'remote-cursor-caret';
    caret.style.backgroundColor = color;
    container.appendChild(caret);

    const label = document.createElement('div');
    label.className = 'remote-cursor-label';
    label.style.backgroundColor = color;
    label.textContent = userName;
    container.appendChild(label);

    const editorEl = quill.container.parentElement;
    editorEl.appendChild(container);

    return { container, caret, label };
  }

  function updateRemoteCursor(userId, range) {
    let cursor = remoteCursors.get(userId);
    if (!cursor) {
      const color = cursorColors[userId] || '#999';
      const name = 'User-' + userId.slice(0, 4);
      cursor = createRemoteCursor(userId, name, color);
      remoteCursors.set(userId, cursor);
    }

    if (!range || range.length > 0) {
      cursor.caret.style.display = 'none';
      cursor.label.style.display = 'none';
      return;
    }

    const bounds = quill.getBounds(range.index);
    if (!bounds) {
      cursor.caret.style.display = 'none';
      cursor.label.style.display = 'none';
      return;
    }

    const editorRect = quill.container.getBoundingClientRect();
    cursor.caret.style.display = 'block';
    cursor.caret.style.left = bounds.left + 'px';
    cursor.caret.style.top = bounds.top + 'px';
    cursor.caret.style.height = bounds.height + 'px';

    cursor.label.style.display = 'block';
    cursor.label.style.left = bounds.left + 'px';
    cursor.label.style.top = (bounds.top - 18) + 'px';
  }

  function removeRemoteCursor(userId) {
    const cursor = remoteCursors.get(userId);
    if (cursor) {
      cursor.container.remove();
      remoteCursors.delete(userId);
    }
  }

  // Load proposal data
  async function initEditor() {
    try {
      const res = await fetch('/api/proposals/' + proposalId);
      if (!res.ok) {
        alert('方案不存在');
        window.location.href = '/';
        return;
      }
      const data = await res.json();
      titleInput.value = data.title;

      // Set Quill content
      if (data.content) {
        try {
          const ops = JSON.parse(data.content);
          quill.setContents(ops, 'api');
        } catch (e) {
          quill.root.innerHTML = data.content;
        }
      }

      investmentInput.value = data.investment_amount;
      investmentFormatted.textContent = '¥ ' + formatMoney(data.investment_amount || 0);
    } catch (err) {
      console.error('Failed to load proposal:', err);
    }
  }

  // Join room
  socket.emit('join-room', { roomId: proposalId });

  socket.on('room-state', (state) => {
    lastSequenceNumber = state.sequenceNumber;
    titleInput.value = state.title;
    investmentInput.value = state.investmentAmount;
    investmentFormatted.textContent = '¥ ' + formatMoney(state.investmentAmount || 0);

    // Set content from Delta ops
    if (state.content && state.content.length > 0) {
      isUpdatingFromRemote = true;
      quill.setContents(state.content, 'api');
      isUpdatingFromRemote = false;
    }

    // Render users
    renderUsers(state.users);

    // Store cursor colors
    state.users.forEach(u => {
      cursorColors[u.id] = u.color;
    });
  });

  function renderUsers(users) {
    usersList.innerHTML = users.map(u => {
      const isMe = u.id === myUserId;
      return '<li>' +
        '<span class="user-dot" style="background:' + u.color + '"></span>' +
        escapeHtml(u.name) +
        (isMe ? '<span class="user-you">(你)</span>' : '') +
        '</li>';
    }).join('');
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ── Text sync ──────────────────────────────────

  quill.on('text-change', (delta, _oldDelta, source) => {
    if (source !== 'user') return;

    socket.emit('text-delta', {
      roomId: proposalId,
      delta,
      sequenceNumber: lastSequenceNumber
    });
  });

  socket.on('text-delta', (data) => {
    isUpdatingFromRemote = true;
    quill.updateContents(data.delta, 'api');
    lastSequenceNumber = data.sequenceNumber;
    isUpdatingFromRemote = false;

    // Update remote cursor after content change
    setTimeout(() => {
      updateRemoteCursor(data.userId, null);
    }, 50);
  });

  // ── Investment sync ────────────────────────────

  let investmentTimer = null;
  investmentInput.addEventListener('input', () => {
    const val = parseFloat(investmentInput.value) || 0;
    investmentFormatted.textContent = '¥ ' + formatMoney(val);

    if (investmentTimer) clearTimeout(investmentTimer);
    investmentTimer = setTimeout(() => {
      socket.emit('update-investment', {
        roomId: proposalId,
        amount: val
      });
    }, 500);
  });

  investmentInput.addEventListener('blur', () => {
    if (investmentTimer) clearTimeout(investmentTimer);
    const val = parseFloat(investmentInput.value) || 0;
    socket.emit('update-investment', {
      roomId: proposalId,
      amount: val
    });
  });

  socket.on('investment-updated', (data) => {
    if (document.activeElement !== investmentInput) {
      investmentInput.value = data.amount;
      investmentFormatted.textContent = '¥ ' + formatMoney(data.amount || 0);
    }
  });

  // ── Title sync ──────────────────────────────────

  let titleTimer = null;
  titleInput.addEventListener('input', () => {
    if (titleTimer) clearTimeout(titleTimer);
    titleTimer = setTimeout(() => {
      socket.emit('update-title', {
        roomId: proposalId,
        title: titleInput.value
      });
    }, 500);
  });

  titleInput.addEventListener('blur', () => {
    if (titleTimer) clearTimeout(titleTimer);
    socket.emit('update-title', {
      roomId: proposalId,
      title: titleInput.value
    });
  });

  socket.on('title-updated', (data) => {
    if (document.activeElement !== titleInput) {
      titleInput.value = data.title;
    }
  });

  // ── Cursor / Presence ──────────────────────────

  let cursorThrottle = null;
  quill.on('selection-change', (range, _oldRange, source) => {
    if (source !== 'user') return;

    if (cursorThrottle) return;
    cursorThrottle = setTimeout(() => {
      cursorThrottle = null;
      socket.emit('cursor-move', {
        roomId: proposalId,
        range: range || { index: -1, length: 0 }
      });
    }, 100);
  });

  socket.on('cursor-move', (data) => {
    if (data.range.index === -1) {
      removeRemoteCursor(data.userId);
    } else {
      updateRemoteCursor(data.userId, data.range);
    }
  });

  // ── User join/leave ────────────────────────────

  socket.on('user-joined', (user) => {
    cursorColors[user.id] = user.color;
    // Re-render will happen on next room-state or we can just add to list
  });

  socket.on('user-left', (data) => {
    removeRemoteCursor(data.userId);
  });

  // ── Save status ────────────────────────────────

  socket.on('save-status', () => {
    saveIndicator.textContent = '已保存';
    saveIndicator.className = 'save-indicator saved';
    setTimeout(() => {
      saveIndicator.textContent = '已保存';
      saveIndicator.className = 'save-indicator saved';
    }, 2000);
  });

  // Track save state locally
  quill.on('text-change', (delta, _oldDelta, source) => {
    if (source === 'user') {
      saveIndicator.textContent = '未保存...';
      saveIndicator.className = 'save-indicator saving';
    }
  });

  // ── Before unload ──────────────────────────────

  window.addEventListener('beforeunload', () => {
    socket.emit('leave-room', { roomId: proposalId });
    socket.disconnect();
  });

  // ── Start ──────────────────────────────────────

  initEditor();
}
