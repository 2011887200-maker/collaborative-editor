const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const Delta = require('quill-delta');
const path = require('path');
const db = require('./database');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// REST API

app.get('/api/proposals', (_req, res) => {
  res.json(db.getAllProposals());
});

app.post('/api/proposals', (req, res) => {
  const proposal = db.createProposal(req.body.title);
  res.json({ id: proposal.id });
});

app.get('/api/proposals/:id', (req, res) => {
  const proposal = db.getProposal(req.params.id);
  if (!proposal) return res.status(404).json({ error: 'Not found' });
  res.json(proposal);
});

app.post('/api/proposals/:id/add-investment', (req, res) => {
  const { amount, name } = req.body;
  const result = db.addInvestment(req.params.id, amount, name);
  if (!result) return res.status(404).json({ error: 'Not found' });

  const stats = db.getTodayStats();
  io.to('list-room').emit('investment-bumped', {
    id: result.proposal.id,
    investment_amount: result.proposal.investment_amount,
    updated_at: result.proposal.updated_at
  });
  io.to('list-room').emit('stats-updated', stats);
  res.json({ proposal: result.proposal, txId: result.txId });
});

app.post('/api/proposals/:id/undo', (req, res) => {
  const { txId } = req.body;
  const tx = db.undoLastTransaction(req.params.id, txId);
  if (!tx) return res.status(404).json({ error: 'Transaction not found' });

  const proposal = db.getProposal(req.params.id);
  const stats = db.getTodayStats();
  io.to('list-room').emit('investment-bumped', {
    id: req.params.id,
    investment_amount: proposal.investment_amount,
    updated_at: proposal.updated_at
  });
  io.to('list-room').emit('stats-updated', stats);
  res.json({ ok: true });
});

app.get('/api/stats/today', (_req, res) => {
  res.json(db.getTodayStats());
});

app.delete('/api/proposals/:id', (req, res) => {
  const ok = db.deleteProposal(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Not found' });
  io.to('list-room').emit('proposal-deleted', { id: req.params.id });
  io.to('list-room').emit('stats-updated', db.getTodayStats());
  res.json({ ok: true });
});

// Room state (in-memory)

const COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6', '#1abc9c', '#e67e22', '#34495e'];
const rooms = new Map();

class RoomState {
  constructor(id) {
    const proposal = db.getProposal(id);
    this.id = id;
    this.delta = proposal && proposal.content
      ? new Delta(JSON.parse(proposal.content))
      : new Delta();
    this.investmentAmount = proposal ? proposal.investment_amount : 0;
    this.title = proposal ? proposal.title : 'Untitled';
    this.sequenceNumber = 0;
    this.users = new Map();
    this.saveTimeout = null;
    this.evictTimeout = null;
  }

  scheduleSave() {
    if (this.saveTimeout) clearTimeout(this.saveTimeout);
    this.saveTimeout = setTimeout(() => {
      db.updateProposalContent(this.id, JSON.stringify(this.delta.ops));
      db.updateProposalInvestment(this.id, this.investmentAmount);
      db.updateProposalTitle(this.id, this.title);
      io.to('proposal:' + this.id).emit('save-status', { saved: true, time: new Date().toISOString() });
    }, 2000);
  }

  saveNow() {
    if (this.saveTimeout) clearTimeout(this.saveTimeout);
    db.updateProposalContent(this.id, JSON.stringify(this.delta.ops));
    db.updateProposalInvestment(this.id, this.investmentAmount);
    db.updateProposalTitle(this.id, this.title);
  }

  scheduleEviction() {
    if (this.evictTimeout) clearTimeout(this.evictTimeout);
    this.evictTimeout = setTimeout(() => {
      this.saveNow();
      rooms.delete(this.id);
    }, 5 * 60 * 1000);
  }

  cancelEviction() {
    if (this.evictTimeout) {
      clearTimeout(this.evictTimeout);
      this.evictTimeout = null;
    }
  }
}

function getRoom(id) {
  let room = rooms.get(id);
  if (!room) {
    room = new RoomState(id);
    rooms.set(id, room);
  }
  return room;
}

// Socket.IO

io.on('connection', (socket) => {
  let currentRoomId = null;

  socket.on('join-list', () => {
    socket.join('list-room');
  });

  function leaveCurrentRoom() {
    if (!currentRoomId) return;
    const room = rooms.get(currentRoomId);
    if (!room) return;
    const user = room.users.get(socket.id);
    room.users.delete(socket.id);
    socket.leave('proposal:' + currentRoomId);
    if (user) {
      io.to('proposal:' + currentRoomId).emit('user-left', { userId: user.id });
    }
    if (room.users.size === 0) {
      room.saveNow();
      room.scheduleEviction();
    }
  }

  socket.on('join-room', ({ roomId }) => {
    leaveCurrentRoom();
    currentRoomId = roomId;

    const room = getRoom(roomId);
    room.cancelEviction();

    // 用数据库最新数据覆盖内存，防止列表页加码后编辑器显示旧值
    const fresh = db.getProposal(roomId);
    if (fresh) {
      room.investmentAmount = fresh.investment_amount;
      room.title = fresh.title;
      if (fresh.content) {
        try { room.delta = new Delta(JSON.parse(fresh.content)); } catch (_) {}
      }
    }

    const colorIdx = room.users.size % COLORS.length;
    const userId = 'user-' + socket.id.slice(0, 8);
    const user = {
      id: userId,
      name: 'User-' + socket.id.slice(0, 4),
      color: COLORS[colorIdx]
    };

    room.users.set(socket.id, user);
    socket.join('proposal:' + roomId);

    socket.emit('room-state', {
      content: room.delta.ops,
      investmentAmount: room.investmentAmount,
      title: room.title,
      sequenceNumber: room.sequenceNumber,
      users: Array.from(room.users.values()),
      myUserId: userId
    });

    socket.to('proposal:' + roomId).emit('user-joined', user);
  });

  socket.on('leave-room', () => {
    leaveCurrentRoom();
    currentRoomId = null;
  });

  socket.on('text-delta', ({ roomId, delta, sequenceNumber }) => {
    const room = rooms.get(roomId);
    if (!room) return;

    if (sequenceNumber < room.sequenceNumber) {
      socket.emit('room-state', {
        content: room.delta.ops,
        investmentAmount: room.investmentAmount,
        title: room.title,
        sequenceNumber: room.sequenceNumber,
        users: Array.from(room.users.values())
      });
      return;
    }

    room.delta = room.delta.compose(new Delta(delta));
    room.sequenceNumber++;

    const user = room.users.get(socket.id);
    socket.to('proposal:' + roomId).emit('text-delta', {
      delta,
      userId: user ? user.id : 'unknown',
      userName: user ? user.name : 'unknown',
      sequenceNumber: room.sequenceNumber
    });

    room.scheduleSave();
  });

  socket.on('update-investment', ({ roomId, amount }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    room.investmentAmount = amount;
    const user = room.users.get(socket.id);
    socket.to('proposal:' + roomId).emit('investment-updated', {
      amount,
      userId: user ? user.id : 'unknown'
    });
    db.updateProposalInvestment(roomId, amount);
  });

  socket.on('update-title', ({ roomId, title }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    room.title = title;
    const user = room.users.get(socket.id);
    socket.to('proposal:' + roomId).emit('title-updated', {
      title,
      userId: user ? user.id : 'unknown'
    });
    db.updateProposalTitle(roomId, title);
  });

  socket.on('cursor-move', ({ roomId, range }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    const user = room.users.get(socket.id);
    if (!user) return;
    socket.to('proposal:' + roomId).emit('cursor-move', {
      userId: user.id,
      userName: user.name,
      color: user.color,
      range
    });
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom();
  });
});

const os = require('os');

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('Local:  http://localhost:' + PORT);

  // Find LAN IPv4
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log('LAN:    http://' + net.address + ':' + PORT);
      }
    }
  }

  console.log('');
  console.log('>> 运行 node tunnel.js 获取公网链接（可发微信群）<<');
});
