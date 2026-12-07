'use strict';

const mongoose = require('mongoose');
const db = require('./db');
const User = require('../models/User');
const Post = require('../models/Post');
const Message = require('../models/Message');
const { httpError } = require('./util');
const cloud = require('./cloudinary').cloudinary;

// In-memory cache. When MongoDB is not configured, the whole store is mirrored
// to Cloudinary as a JSON file so every device/instance sees the same data.
const mem = { users: [], posts: [], messages: [] };
const DATA_ID = 'ccscr/data/store';
let loadPromise = null;

async function ensureLoaded() {
  if (db.isConnected()) return;
  // Always reload the shared store so cross-instance writes are never missed
  // and we never overwrite Cloudinary with a stale in-memory copy.
  try {
    const c = cloud.config();
    if (c.cloud_name) {
      const info = await cloud.api.resource(DATA_ID, { resource_type: 'raw' });
      const raw = await new Promise((resolve, reject) => {
        require('https').get(info.secure_url, (r) => {
          let buf = '';
          r.on('data', (chunk) => { buf += chunk; });
          r.on('end', () => resolve(r.statusCode === 200 ? buf : ''));
        }).on('error', reject);
      });
      if (raw) {
        const data = JSON.parse(raw);
        mem.users = Array.isArray(data.users) ? data.users : [];
        mem.posts = Array.isArray(data.posts) ? data.posts : [];
        mem.messages = Array.isArray(data.messages) ? data.messages : [];
      }
    }
  } catch (err) {
    console.error('[store] load from Cloudinary failed:', err && err.message);
  }
  await seedIfEmpty();
}

const SYSTEM_AUTHOR_ID = 'system';
async function seedIfEmpty() {
  if (db.isConnected()) return;
  // Only seed a brand-new, completely empty store.
  if (mem.users.length || mem.posts.length || mem.messages.length) return;
  const now = new Date().toISOString();
  mem.users.push({
    id: SYSTEM_AUTHOR_ID,
    createdAt: now,
    name: 'Carmichael Collegiate',
    email: '',
    passwordHash: '',
    avatar: '',
    role: 'admin',
    googleId: '',
  });
  const base = { author: SYSTEM_AUTHOR_ID, title: '', notice: false, attachments: [], likes: [], replies: [], forwards: 0, createdAt: now };
  mem.posts.push(Object.assign({ id: 'seed-welcome-post', kind: 'post', text: 'Welcome to Carmichael Collegiate (CCSCR). Share notices, notes, photos and messages with the community.' }, base));
  mem.posts.push(Object.assign({ id: 'seed-welcome-note', kind: 'note', title: 'Welcome', text: 'This is a note. Upload a note, photo or file to share study materials with everyone.' }, base));
  mem.posts.push(Object.assign({ id: 'seed-default-notice', kind: 'post', notice: true, text: 'Official notice: Classes run Saturday to Thursday, 7:30 AM. Weekly test every Thursday. Check Notices for updates.' }, base));
  await persistMem();
}

async function persistMem() {
  if (db.isConnected()) return;
  try {
    const body = JSON.stringify({ users: mem.users, posts: mem.posts, messages: mem.messages });
    await new Promise((resolve, reject) => {
      const stream = cloud.uploader.upload_stream(
        { resource_type: 'raw', public_id: DATA_ID, overwrite: true, invalidate: true },
        (err) => (err ? reject(err) : resolve())
      );
      stream.on('error', reject);
      stream.end(Buffer.from(body));
    });
  } catch (err) {
    console.error('[store] persist to Cloudinary failed:', err && err.message);
  }
}
const newId = () => new mongoose.Types.ObjectId().toString();
const toStr = (v) => (v == null ? v : String(v));

function toPlain(source) {
  return source && typeof source.toObject === 'function' ? source.toObject() : source;
}

function userFromSource(source) {
  if (!source) return null;
  const o = toPlain(source);
  return {
    id: toStr(o.id || o._id),
    name: o.name || '',
    email: o.email || '',
    passwordHash: o.passwordHash || '',
    avatar: o.avatar || '',
    role: o.role || 'member',
    bio: o.bio || '',
    googleId: o.googleId || '',
    createdAt: o.createdAt,
  };
}

function authorIdOf(value) {
  if (!value) return null;
  if (typeof value === 'object' && (value._id || value.id)) return toStr(value._id || value.id);
  return toStr(value);
}

function postFromSource(source) {
  if (!source) return null;
  const o = toPlain(source);
  return {
    id: toStr(o.id || o._id),
    authorId: authorIdOf(o.author || o.authorId),
    text: o.text || '',
    attachments: Array.isArray(o.attachments)
      ? o.attachments.map((a) => ({
          url: a.url || '',
          publicId: a.publicId || '',
          resourceType: a.resourceType || '',
          format: a.format || '',
          name: a.name || '',
          bytes: a.bytes || 0,
        }))
      : [],
    likes: Array.isArray(o.likes) ? o.likes.map(toStr) : [],
    replies: Array.isArray(o.replies)
      ? o.replies.map((r) => ({
          id: toStr(r.id || r._id),
          author: r.author || null,
          text: r.text || '',
          createdAt: r.createdAt,
        }))
      : [],
    forwards: o.forwards || 0,
    kind: o.kind || 'post',
    title: o.title || '',
    notice: !!o.notice,
    createdAt: o.createdAt,
  };
}

function messageFromSource(source) {
  if (!source) return null;
  const o = toPlain(source);
  return {
    id: toStr(o.id || o._id),
    from: authorIdOf(o.from),
    to: authorIdOf(o.to),
    text: o.text || '',
    attachments: Array.isArray(o.attachments)
      ? o.attachments.map((a) => ({
          url: a.url || '',
          publicId: a.publicId || '',
          resourceType: a.resourceType || '',
          format: a.format || '',
          name: a.name || '',
          bytes: a.bytes || 0,
        }))
      : [],
    likes: Array.isArray(o.likes) ? o.likes.map(toStr) : [],
    replies: Array.isArray(o.replies)
      ? o.replies.map((r) => ({
          id: toStr(r.id || r._id),
          author: r.author || null,
          text: r.text || '',
          createdAt: r.createdAt,
        }))
      : [],
    forwards: o.forwards || 0,
    readAt: o.readAt || null,
    createdAt: o.createdAt,
  };
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name || '',
    email: user.email || '',
    avatar: user.avatar || '',
  };
}

function userOutput(user) {
  return {
    id: user.id,
    name: user.name || '',
    email: user.email || '',
    avatar: user.avatar || '',
    role: user.role || 'member',
    bio: user.bio || '',
  };
}

/* ------------------------------- Users ---------------------------------- */

async function getUserByEmail(email) {
  await ensureLoaded();
  const normalized = String(email || '').trim().toLowerCase();
  if (db.isConnected()) {
    return userFromSource(await User.findOne({ email: normalized }).lean());
  }
  return userFromSource(mem.users.find((u) => u.email === normalized));
}

async function getUserById(id) {
  await ensureLoaded();
  if (!id) return null;
  if (db.isConnected() && mongoose.Types.ObjectId.isValid(String(id))) {
    return userFromSource(await User.findById(String(id)).lean());
  }
  return userFromSource(mem.users.find((u) => u.id === String(id)));
}

async function getUserByGoogleId(googleId) {
  await ensureLoaded();
  if (!googleId) return null;
  if (db.isConnected()) {
    return userFromSource(await User.findOne({ googleId: String(googleId) }).lean());
  }
  return userFromSource(mem.users.find((u) => u.googleId === String(googleId)));
}

async function createUser(data) {
  const doc = {
    name: data.name,
    email: String(data.email || '').trim().toLowerCase(),
    passwordHash: data.passwordHash || '',
    avatar: data.avatar || '',
    role: data.role || 'member',
    googleId: data.googleId || '',
  };

  if (db.isConnected()) {
    try {
      const created = await User.create(Object.assign({ createdAt: new Date() }, doc));
      await persistMem();
      return userFromSource(created);
    } catch (err) {
      if (err && err.code === 11000) throw httpError(409, 'Email already in use');
      throw err;
    }
  }

  if (mem.users.some((u) => u.email === doc.email)) {
    throw httpError(409, 'Email already in use');
  }
  const record = Object.assign({ id: newId(), createdAt: new Date() }, doc);
  mem.users.push(record);
  await persistMem();
  return userFromSource(record);
}

async function updateUser(id, patch) {
  if (db.isConnected() && mongoose.Types.ObjectId.isValid(String(id))) {
    await User.findByIdAndUpdate(String(id), { $set: patch });
    await persistMem();
    return userFromSource(await User.findById(String(id)).lean());
  }
  const record = mem.users.find((u) => u.id === String(id));
  if (!record) return null;
  Object.assign(record, patch);
  await persistMem();
  return userFromSource(record);
}

async function listUsers() {
  await ensureLoaded();
  let users;
  if (db.isConnected()) {
    users = (await User.find().sort({ createdAt: 1 }).lean()).map(userFromSource);
  } else {
    users = mem.users
      .slice()
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
      .map(userFromSource);
  }
  return users.map((u) => Object.assign(userOutput(u), { online: false }));
}

/* ------------------------------- Posts ---------------------------------- */

async function getPostById(id) {
  await ensureLoaded();
  if (!id) return null;
  if (db.isConnected() && mongoose.Types.ObjectId.isValid(String(id))) {
    return postFromSource(await Post.findById(String(id)).lean());
  }
  return postFromSource(mem.posts.find((p) => p.id === String(id)));
}

async function hydratePost(rec) {
  if (!rec) return null;
  const author = await getUserById(rec.authorId);
  return Object.assign({}, rec, { author: author ? publicUser(author) : null });
}

async function outputPost(rec) {
  const hydrated = await hydratePost(rec);
  if (!hydrated) return null;
  return {
    id: hydrated.id,
    author: hydrated.author,
    text: hydrated.text,
    title: hydrated.title || '',
    kind: hydrated.kind || 'post',
    notice: !!hydrated.notice,
    attachments: hydrated.attachments,
    likes: hydrated.likes,
    likeCount: hydrated.likes.length,
    replies: hydrated.replies,
    forwards: hydrated.forwards,
    createdAt: hydrated.createdAt,
  };
}

async function listPosts() {
  await ensureLoaded();
  let records;
  if (db.isConnected()) {
    records = (await Post.find().sort({ createdAt: -1 }).limit(100).lean()).map(postFromSource);
  } else {
    records = mem.posts
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 100)
      .map(postFromSource);
  }
  return Promise.all(records.map(outputPost));
}

async function createPost(data) {
  const doc = {
    author: data.authorId,
    text: data.text || '',
    title: data.title || '',
    kind: data.kind === 'note' ? 'note' : 'post',
    notice: !!data.notice,
    attachments: data.attachments || [],
    likes: [],
    replies: [],
    forwards: 0,
    createdAt: new Date(),
  };

  if (db.isConnected()) {
    const created = await Post.create(doc);
    await persistMem();
    return postFromSource(created);
  }

  const record = Object.assign({ id: newId() }, doc);
  mem.posts.push(record);
  await persistMem();
  return postFromSource(record);
}

async function toggleLike(postId, userId) {
  const uid = toStr(userId);
  if (db.isConnected() && mongoose.Types.ObjectId.isValid(String(postId))) {
    const doc = await Post.findById(String(postId)).lean();
    if (!doc) return null;
    const likes = Array.isArray(doc.likes) ? doc.likes.map(toStr) : [];
    const index = likes.indexOf(uid);
    const next = index >= 0 ? likes.filter((x) => x !== uid) : likes.concat(uid);
    await Post.findByIdAndUpdate(String(postId), { $set: { likes: next } });
    await persistMem();
    return postFromSource(await Post.findById(String(postId)).lean());
  }

  const record = mem.posts.find((p) => p.id === String(postId));
  if (!record) return null;
  const index = record.likes.indexOf(uid);
  if (index >= 0) record.likes.splice(index, 1);
  else record.likes.push(uid);
  await persistMem();
  return postFromSource(record);
}

async function addReply(postId, authorUser, text) {
  const reply = {
    id: newId(),
    author: publicUser(authorUser),
    text: String(text || ''),
    createdAt: new Date(),
  };

  if (db.isConnected() && mongoose.Types.ObjectId.isValid(String(postId))) {
    const exists = await Post.exists({ _id: String(postId) });
    if (!exists) return null;
    await Post.findByIdAndUpdate(String(postId), { $push: { replies: reply } });
    await persistMem();
    return postFromSource(await Post.findById(String(postId)).lean());
  }

  const record = mem.posts.find((p) => p.id === String(postId));
  if (!record) return null;
  record.replies.push(reply);
  await persistMem();
  return postFromSource(record);
}

async function forwardPost(postId) {
  if (db.isConnected() && mongoose.Types.ObjectId.isValid(String(postId))) {
    const updated = await Post.findByIdAndUpdate(
      String(postId),
      { $inc: { forwards: 1 } },
      { new: true }
    ).lean();
    await persistMem();
    return postFromSource(updated);
  }

  const record = mem.posts.find((p) => p.id === String(postId));
  if (!record) return null;
  record.forwards = (record.forwards || 0) + 1;
  await persistMem();
  return postFromSource(record);
}

async function deletePost(postId) {
  if (db.isConnected() && mongoose.Types.ObjectId.isValid(String(postId))) {
    const result = await Post.findByIdAndDelete(String(postId));
    await persistMem();
    return Boolean(result);
  }
  const index = mem.posts.findIndex((p) => p.id === String(postId));
  if (index === -1) return false;
  mem.posts.splice(index, 1);
  await persistMem();
  return true;
}

/* ------------------------------ Messages -------------------------------- */

async function hydrateMessage(rec) {
  await ensureLoaded();
  if (!rec) return null;
  const author = await getUserById(rec.from);
  return Object.assign({}, rec, { author: author ? publicUser(author) : null });
}

async function outputMessage(rec) {
  await ensureLoaded();
  const hydrated = await hydrateMessage(rec);
  if (!hydrated) return null;
  return {
    id: hydrated.id,
    author: hydrated.author,
    from: hydrated.from,
    to: hydrated.to,
    text: hydrated.text,
    attachments: hydrated.attachments,
    likes: hydrated.likes,
    likeCount: hydrated.likes.length,
    replies: hydrated.replies,
    forwards: hydrated.forwards || 0,
    createdAt: hydrated.createdAt,
  };
}

async function listMessages(meId, withId) {
  await ensureLoaded();
  let records;
  if (db.isConnected()) {
    const me = String(meId);
    const other = String(withId);
    const docs = await Message.find({
      $or: [
        { from: me, to: other },
        { from: other, to: me },
      ],
    })
      .sort({ createdAt: 1 })
      .lean();
    records = docs.map(messageFromSource);
  } else {
    records = mem.messages
      .filter((m) => {
        const a = String(m.from);
        const b = String(m.to);
        return (
          (a === String(meId) && b === String(withId)) ||
          (a === String(withId) && b === String(meId))
        );
      })
      .sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt))
      .map(messageFromSource);
  }
  return Promise.all(records.map(outputMessage));
}

async function createMessage(data) {
  const doc = {
    from: data.from,
    to: data.to,
    text: data.text || '',
    attachments: data.attachments || [],
    likes: [],
    replies: [],
    readAt: null,
    createdAt: new Date(),
  };

  if (db.isConnected()) {
    const created = await Message.create(doc);
    await persistMem();
    return messageFromSource(created);
  }

  const record = Object.assign({ id: newId() }, doc);
  mem.messages.push(record);
  await persistMem();
  return messageFromSource(record);
}

async function getMessageById(id) {
  await ensureLoaded();
  if (!id) return null;
  if (db.isConnected() && mongoose.Types.ObjectId.isValid(String(id))) {
    return messageFromSource(await Message.findById(String(id)).lean());
  }
  return messageFromSource(mem.messages.find((m) => m.id === String(id)));
}

async function toggleMessageLike(messageId, userId) {
  await ensureLoaded();
  if (db.isConnected() && mongoose.Types.ObjectId.isValid(String(messageId))) {
    const doc = await Message.findById(String(messageId)).lean();
    if (!doc) return null;
    const uid = String(userId);
    const likes = (doc.likes || []).map(toStr);
    const index = likes.indexOf(uid);
    if (index >= 0) likes.splice(index, 1);
    else likes.push(uid);
    await Message.findByIdAndUpdate(String(messageId), { $set: { likes } });
    await persistMem();
    return messageFromSource(await Message.findById(String(messageId)).lean());
  }

  const record = mem.messages.find((m) => m.id === String(messageId));
  if (!record) return null;
  record.likes = record.likes || [];
  const uid = String(userId);
  const index = record.likes.map(toStr).indexOf(uid);
  if (index >= 0) record.likes.splice(index, 1);
  else record.likes.push(uid);
  await persistMem();
  return messageFromSource(record);
}

async function addMessageReply(messageId, authorUser, text) {
  await ensureLoaded();
  const reply = {
    id: newId(),
    author: publicUser(authorUser),
    text: String(text || ''),
    createdAt: new Date(),
  };

  if (db.isConnected() && mongoose.Types.ObjectId.isValid(String(messageId))) {
    const exists = await Message.exists({ _id: String(messageId) });
    if (!exists) return null;
    await Message.findByIdAndUpdate(String(messageId), { $push: { replies: reply } });
    await persistMem();
    return messageFromSource(await Message.findById(String(messageId)).lean());
  }

  const record = mem.messages.find((m) => m.id === String(messageId));
  if (!record) return null;
  record.replies = record.replies || [];
  record.replies.push(reply);
  await persistMem();
  return messageFromSource(record);
}

async function incrementMessageForward(messageId) {
  await ensureLoaded();
  if (db.isConnected() && mongoose.Types.ObjectId.isValid(String(messageId))) {
    const updated = await Message.findByIdAndUpdate(
      String(messageId),
      { $inc: { forwards: 1 } },
      { new: true }
    ).lean();
    if (!updated) return null;
    await persistMem();
    return messageFromSource(updated);
  }

  const record = mem.messages.find((m) => m.id === String(messageId));
  if (!record) return null;
  record.forwards = (record.forwards || 0) + 1;
  await persistMem();
  return messageFromSource(record);
}

module.exports = {
  // users
  getUserByEmail,
  getUserById,
  getUserByGoogleId,
  createUser,
  updateUser,
  listUsers,
  // posts
  getPostById,
  outputPost,
  listPosts,
  createPost,
  toggleLike,
  addReply,
  forwardPost,
  deletePost,
  // messages
  outputMessage,
  listMessages,
  createMessage,
  getMessageById,
  toggleMessageLike,
  addMessageReply,
  incrementMessageForward,
  // helpers
  userOutput,
  publicUser,
};
