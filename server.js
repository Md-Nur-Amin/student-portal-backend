const express = require('express');
const http = require('http');
const cors = require('cors');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const { Server } = require('socket.io');

dotenv.config();
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 5000;

// --- Mongoose models ---
const { Schema } = mongoose;
const userSchema = new Schema({
  studentNo: String, // for students
  role: { type: String, enum: ['student','admin'], default: 'student' },
  passwordHash: String,
  name: String,
});
const User = mongoose.model('User', userSchema);

const resultSchema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: 'User' },
  term: String,
  subjects: [{ name: String, grade: String }],
  updatedAt: { type: Date, default: Date.now }
});
const Result = mongoose.model('Result', resultSchema);

const billSchema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: 'User' },
  items: [{ desc: String, amount: Number }],
  total: Number,
  updatedAt: { type: Date, default: Date.now }
});
const Bill = mongoose.model('Bill', billSchema);

const routineSchema = new Schema({
  className: String,
  entries: [{ day: String, time: String, subject: String }],
  updatedAt: { type: Date, default: Date.now }
});
const Routine = mongoose.model('Routine', routineSchema);

// --- Auth helpers ---
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET || 'secret';

// middleware
function authMiddleware(req, res, next){
  const auth = req.headers.authorization;
  if(!auth) return res.status(401).json({ error: 'No token' });
  const token = auth.split(' ')[1];
  try {
    const data = jwt.verify(token, JWT_SECRET);
    req.user = data;
    next();
  } catch(e){
    return res.status(401).json({ error: 'Invalid token' });
  }
}

function adminOnly(req,res,next){
  if(!req.user) return res.status(401).send({error:'no user'});
  if(req.user.role !== 'admin') return res.status(403).send({error:'admin only'});
  next();
}

// --- Routes ---
app.post('/api/auth/login', async (req,res)=>{
  const { studentNo, password } = req.body;
  const user = await User.findOne({ studentNo });
  if(!user) return res.status(401).json({ error: 'Invalid' });
  const ok = await bcrypt.compare(password, user.passwordHash);
  if(!ok) return res.status(401).json({ error: 'Invalid' });
  const token = jwt.sign({ id: user._id, role: user.role, studentNo: user.studentNo }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, role: user.role, studentNo: user.studentNo });
});

app.get('/api/student/me', authMiddleware, async (req,res)=>{
  const user = await User.findById(req.user.id).select('-passwordHash');
  res.json(user);
});

// student endpoints to fetch their data
app.get('/api/student/results', authMiddleware, async (req,res)=>{
  const userId = req.user.id;
  const results = await Result.find({ studentId: userId });
  res.json(results);
});
app.get('/api/student/bills', authMiddleware, async (req,res)=>{
  const userId = req.user.id;
  const bills = await Bill.find({ studentId: userId });
  res.json(bills);
});
app.get('/api/student/routine', authMiddleware, async (req,res)=>{
  // single routine for now
  const routines = await Routine.find();
  res.json(routines);
});

// admin endpoints to modify data
app.post('/api/admin/result', authMiddleware, adminOnly, async (req,res)=>{
  const { studentNo, term, subjects } = req.body;
  const student = await User.findOne({ studentNo });
  if(!student) return res.status(404).send({ error: 'student not found' });
  let result = await Result.findOne({ studentId: student._id, term });
  if(!result){
    result = new Result({ studentId: student._id, term, subjects });
  } else {
    result.subjects = subjects;
    result.updatedAt = Date.now();
  }
  await result.save();
  // notify via socket
  io.to(String(student._id)).emit('update', { type: 'result', studentNo, term });
  res.json(result);
});

app.post('/api/admin/bill', authMiddleware, adminOnly, async (req,res)=>{
  const { studentNo, items } = req.body;
  const student = await User.findOne({ studentNo });
  if(!student) return res.status(404).send({ error: 'student not found' });
  const total = items.reduce((s,i)=>s+(i.amount||0),0);
  let bill = new Bill({ studentId: student._id, items, total });
  await bill.save();
  io.to(String(student._id)).emit('update', { type: 'bill', studentNo });
  res.json(bill);
});

app.post('/api/admin/routine', authMiddleware, adminOnly, async (req,res)=>{
  const { className, entries } = req.body;
  let r = await Routine.findOne({ className });
  if(!r) r = new Routine({ className, entries });
  else { r.entries = entries; r.updatedAt = Date.now(); }
  await r.save();
  // broadcast to all students
  io.emit('update', { type: 'routine', className });
  res.json(r);
});

// socket auth handshake: client will send token and join room by userId
io.on('connection', (socket) => {
  // expect token and userId in query
  const token = socket.handshake.auth && socket.handshake.auth.token;
  if(token){
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      const userId = payload.id;
      // join room for user id to receive personal updates
      socket.join(String(userId));
      console.log('socket joined room', userId);
    } catch(e){
      console.log('socket auth failed', e.message);
    }
  }
  socket.on('disconnect', ()=>{});
});

// connect mongoose and start
mongoose.connect(process.env.MONGO_URI, { })
  .then(()=> {
    console.log('mongodb connected');
    server.listen(PORT, ()=> console.log('Server running on', PORT));
  })
  .catch(err=> console.error(err));
