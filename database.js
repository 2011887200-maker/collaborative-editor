const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'proposals.json');
const TRANS_FILE = path.join(DATA_DIR, 'transactions.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readAll() {
  ensureDataDir();
  if (!fs.existsSync(DATA_FILE)) return [];
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
}

function writeAll(proposals) {
  ensureDataDir();
  fs.writeFileSync(DATA_FILE, JSON.stringify(proposals, null, 2), 'utf-8');
}

function readTransactions() {
  ensureDataDir();
  if (!fs.existsSync(TRANS_FILE)) return [];
  return JSON.parse(fs.readFileSync(TRANS_FILE, 'utf-8'));
}

function writeTransactions(txs) {
  ensureDataDir();
  fs.writeFileSync(TRANS_FILE, JSON.stringify(txs, null, 2), 'utf-8');
}

function getProposalContributors(id) {
  const txs = readTransactions();
  const filtered = txs.filter(t => t.proposal_id === id);
  const people = {};
  filtered.forEach(t => {
    if (!people[t.name]) {
      people[t.name] = { amount: 0, count: 0 };
    }
    people[t.name].amount += t.amount;
    people[t.name].count += 1;
  });
  return Object.entries(people)
    .map(([name, data]) => ({ name, amount: data.amount, count: data.count }))
    .sort((a, b) => b.amount - a.amount);
}

function getAllProposals() {
  const proposals = readAll();
  return proposals
    .map(p => ({
      id: p.id,
      title: p.title,
      investment_amount: p.investment_amount,
      created_at: p.created_at,
      updated_at: p.updated_at,
      contributors: getProposalContributors(p.id)
    }))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

function getProposal(id) {
  const proposals = readAll();
  return proposals.find(p => p.id === id) || null;
}

function createProposal(title) {
  const proposals = readAll();
  const now = new Date().toISOString();
  const proposal = {
    id: uuidv4(),
    title: title || 'Untitled',
    content: '',
    investment_amount: 0,
    created_at: now,
    updated_at: now
  };
  proposals.push(proposal);
  writeAll(proposals);
  return proposal;
}

function updateProposalContent(id, content) {
  const proposals = readAll();
  const idx = proposals.findIndex(p => p.id === id);
  if (idx === -1) return false;
  proposals[idx].content = content;
  proposals[idx].updated_at = new Date().toISOString();
  writeAll(proposals);
  return true;
}

function updateProposalInvestment(id, amount) {
  const proposals = readAll();
  const idx = proposals.findIndex(p => p.id === id);
  if (idx === -1) return false;
  proposals[idx].investment_amount = amount;
  proposals[idx].updated_at = new Date().toISOString();
  writeAll(proposals);
  return true;
}

function updateProposalTitle(id, title) {
  const proposals = readAll();
  const idx = proposals.findIndex(p => p.id === id);
  if (idx === -1) return false;
  proposals[idx].title = title;
  proposals[idx].updated_at = new Date().toISOString();
  writeAll(proposals);
  return true;
}

function addInvestment(id, amount, name) {
  const proposals = readAll();
  const idx = proposals.findIndex(p => p.id === id);
  if (idx === -1) return null;
  proposals[idx].investment_amount += amount;
  proposals[idx].updated_at = new Date().toISOString();
  writeAll(proposals);

  // Record transaction
  const txs = readTransactions();
  const txId = uuidv4();
  txs.push({
    id: txId,
    proposal_id: id,
    proposal_title: proposals[idx].title,
    name: name || 'Anonymous',
    amount: amount,
    created_at: new Date().toISOString()
  });
  writeTransactions(txs);

  return { proposal: proposals[idx], txId };
}

function undoLastTransaction(proposalId, txId) {
  const txs = readTransactions();
  const txIdx = txs.findIndex(t => t.id === txId && t.proposal_id === proposalId);
  if (txIdx === -1) return null;

  const tx = txs[txIdx];
  txs.splice(txIdx, 1);
  writeTransactions(txs);

  // Revert investment amount
  const proposals = readAll();
  const pIdx = proposals.findIndex(p => p.id === proposalId);
  if (pIdx !== -1) {
    proposals[pIdx].investment_amount -= tx.amount;
    proposals[pIdx].updated_at = new Date().toISOString();
    writeAll(proposals);
  }

  return tx;
}

function getTodayStats() {
  const txs = readTransactions();
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const todayTxs = txs.filter(t => t.created_at.slice(0, 10) === today);

  const people = {};
  todayTxs.forEach(t => {
    if (!people[t.name]) {
      people[t.name] = { amount: 0, count: 0 };
    }
    people[t.name].amount += t.amount;
    people[t.name].count += 1;
  });

  const totalAmount = todayTxs.reduce((sum, t) => sum + t.amount, 0);

  return {
    date: today,
    totalAmount,
    people,
    list: todayTxs.sort((a, b) => b.created_at.localeCompare(a.created_at))
  };
}

function deleteProposal(id) {
  const proposals = readAll();
  const idx = proposals.findIndex(p => p.id === id);
  if (idx === -1) return false;
  proposals.splice(idx, 1);
  writeAll(proposals);

  // Also remove related transactions
  const txs = readTransactions();
  const filtered = txs.filter(t => t.proposal_id !== id);
  writeTransactions(filtered);

  return true;
}

module.exports = {
  getAllProposals,
  getProposal,
  createProposal,
  updateProposalContent,
  updateProposalInvestment,
  updateProposalTitle,
  addInvestment,
  undoLastTransaction,
  getTodayStats,
  deleteProposal
};
