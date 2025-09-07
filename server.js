require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Low, JSONFile } = require('lowdb');
const { nanoid } = require('nanoid');
const http = require('http');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = require('socket.io')(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 4000;

const file = path.join(__dirname, 'db.json');
const adapter = new JSONFile(file);
const db = new Low(adapter);

async function initDB() {
  await db.read();
  db.data ||= { matches: [], teams: [] };
  await db.write();
}
initDB();

app.get('/api/matches', async (req, res) => {
  await db.read();
  res.json(db.data.matches);
});

app.get('/api/standings', async (req, res) => {
  await db.read();
  const teams = {};
  db.data.matches.forEach(m => {
    if (!m.played) return;
    const { homeTeam, awayTeam, homeScore, awayScore } = m;
    teams[homeTeam] ||= { name: homeTeam, played: 0, won:0, draw:0, lost:0, gf:0, ga:0, points:0 };
    teams[awayTeam] ||= { name: awayTeam, played: 0, won:0, draw:0, lost:0, gf:0, ga:0, points:0 };
    teams[homeTeam].played++;
    teams[awayTeam].played++;
    teams[homeTeam].gf += homeScore; teams[homeTeam].ga += awayScore;
    teams[awayTeam].gf += awayScore; teams[awayTeam].ga += homeScore;
    if (homeScore > awayScore) { teams[homeTeam].won++; teams[homeTeam].points += 3; teams[awayTeam].lost++; }
    else if (homeScore < awayScore) { teams[awayTeam].won++; teams[awayTeam].points += 3; teams[homeTeam].lost++; }
    else { teams[homeTeam].draw++; teams[awayTeam].draw++; teams[homeTeam].points +=1; teams[awayTeam].points +=1; }
  });
  const table = Object.values(teams).map(t => ({ ...t, gd: t.gf - t.ga }));
  table.sort((a,b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf || a.name.localeCompare(b.name));
  res.json(table);
});

function checkAdmin(req, res, next) {
  const pwd = req.headers['x-admin-password'];
  if (pwd && process.env.ADMIN_PASSWORD && pwd === process.env.ADMIN_PASSWORD) return next();
  return res.status(401).json({ error: 'Unauthorized' });
}

app.post('/api/matches', checkAdmin, async (req, res) => {
  await db.read();
  const { date, homeTeam, awayTeam } = req.body;
  const newMatch = { id: nanoid(), date, homeTeam, awayTeam, homeScore: 0, awayScore: 0, played: false };
  db.data.matches.push(newMatch);
  await db.write();
  io.emit('matches:update', db.data.matches);
  res.json(newMatch);
});

app.put('/api/matches/:id', checkAdmin, async (req, res) => {
  await db.read();
  const m = db.data.matches.find(x => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: 'Match not found' });
  const { homeScore, awayScore, played } = req.body;
  if (typeof homeScore === 'number') m.homeScore = homeScore;
  if (typeof awayScore === 'number') m.awayScore = awayScore;
  if (typeof played === 'boolean') m.played = played;
  await db.write();
  io.emit('matches:update', db.data.matches);
  res.json(m);
});

app.get('/api/ping', (req,res) => res.json({ ok: true }));

io.on('connection', (socket) => {
  console.log('socket connected', socket.id);
  socket.on('request:init', async ()=>{ await db.read(); socket.emit('matches:update', db.data.matches); });
});

server.listen(PORT, ()=> console.log('Server running on', PORT));
