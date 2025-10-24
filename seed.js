/*
Seed script: creates 100 students with studentNo '001'..'100' and password same as studentNo.
Also created admin 'admin' with password 'admin'.
Run: node seed.js (after npm install)
*/
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const dotenv = require('dotenv');
dotenv.config();
const MONGO = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/student_portal';
mongoose.connect(MONGO).then(()=>seed());

const { Schema } = require('mongoose');
const userSchema = new Schema({
  studentNo: String, role: String, passwordHash: String, name: String
});
const User = mongoose.model('User', userSchema);

async function seed(){
  console.log('seeding...');
  await User.deleteMany({});
  const createUser = async (studentNo, role='student')=>{
    const hash = await bcrypt.hash(studentNo, 10);
    await User.create({ studentNo, role, passwordHash: hash, name: role==='admin'?'Administrator':('Student '+studentNo) });
  };
  // admin
  const adminHash = await bcrypt.hash('admin', 10);
  await User.create({ studentNo: 'admin', role: 'admin', passwordHash: adminHash, name: 'Administrator' });
  
  // students 001..100
  for(let i=1;i<=100;i++){
    const s = String(i).padStart(3,'0');
    await createUser(s, 'student');
  }
  console.log('done');
  process.exit(0);
}
