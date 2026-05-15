const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const app = express();
app.use(express.json());

const DB_PATH = path.resolve(__dirname, 'database.db');
const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret';
const PORT = process.env.PORT || 4000;

const dbExists = fs.existsSync(DB_PATH);
const db = new sqlite3.Database(DB_PATH, (err) => {
  if (err) {
    console.error('Failed to open SQLite database:', err.message);
    process.exit(1);
  }
});

if (!dbExists) {
  db.serialize(() => {
    db.run(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    db.run(`
      CREATE TABLE notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        content TEXT DEFAULT '',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(user_id) REFERENCES users(id)
      )
    `);

    console.log('SQLite database initialized.');
  });
}

function generateToken(user) {
  return jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, {
    expiresIn: '12h',
  });
}

function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token missing or invalid' });
  }

  const token = authHeader.split(' ')[1];
  jwt.verify(token, JWT_SECRET, (err, payload) => {
    if (err) {
      return res.status(401).json({ error: 'Invalid token' });
    }
    req.user = payload;
    next();
  });
}

app.get('/health', (req, res) => {
  res.json({ status: 'ok', environment: process.env.NODE_ENV || 'development' });
});

app.post('/auth/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    db.run(
      'INSERT INTO users (username, password) VALUES (?, ?)',
      [username, hashedPassword],
      function (err) {
        if (err) {
          if (err.code === 'SQLITE_CONSTRAINT') {
            return res.status(409).json({ error: 'Username already exists' });
          }
          return res.status(500).json({ error: 'Failed to register user' });
        }
        const user = { id: this.lastID, username };
        const token = generateToken(user);
        res.status(201).json({ token, user });
      }
    );
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/auth/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  db.get('SELECT id, username, password FROM users WHERE username = ?', [username], async (err, user) => {
    if (err) {
      return res.status(500).json({ error: 'Login failed' });
    }
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = generateToken(user);
    res.json({ token, user: { id: user.id, username: user.username } });
  });
});

app.get('/auth/me', authenticateToken, (req, res) => {
  db.get('SELECT id, username, created_at FROM users WHERE id = ?', [req.user.id], (err, user) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to load user profile' });
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json({ user });
  });
});

app.get('/notes', authenticateToken, (req, res) => {
  db.all(
    'SELECT id, user_id, title, content, created_at, updated_at FROM notes WHERE user_id = ? ORDER BY updated_at DESC',
    [req.user.id],
    (err, notes) => {
      if (err) {
        return res.status(500).json({ error: 'Failed to fetch notes' });
      }
      res.json({ notes });
    }
  );
});

app.post('/notes', authenticateToken, (req, res) => {
  const { title, content } = req.body;
  if (!title) {
    return res.status(400).json({ error: 'Note title is required' });
  }

  db.run(
    'INSERT INTO notes (user_id, title, content) VALUES (?, ?, ?)',
    [req.user.id, title, content || ''],
    function (err) {
      if (err) {
        return res.status(500).json({ error: 'Failed to create note' });
      }
      db.get('SELECT id, user_id, title, content, created_at, updated_at FROM notes WHERE id = ?', [this.lastID], (err2, note) => {
        if (err2) {
          return res.status(500).json({ error: 'Failed to fetch created note' });
        }
        res.status(201).json({ note });
      });
    }
  );
});

app.get('/notes/:id', authenticateToken, (req, res) => {
  const noteId = req.params.id;
  db.get('SELECT id, user_id, title, content, created_at, updated_at FROM notes WHERE id = ? AND user_id = ?', [noteId, req.user.id], (err, note) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to fetch note' });
    }
    if (!note) {
      return res.status(404).json({ error: 'Note not found' });
    }
    res.json({ note });
  });
});

app.put('/notes/:id', authenticateToken, (req, res) => {
  const noteId = req.params.id;
  const { title, content } = req.body;
  if (!title) {
    return res.status(400).json({ error: 'Note title is required' });
  }

  db.run(
    'UPDATE notes SET title = ?, content = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?',
    [title, content || '', noteId, req.user.id],
    function (err) {
      if (err) {
        return res.status(500).json({ error: 'Failed to update note' });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: 'Note not found or unauthorized' });
      }
      db.get('SELECT id, user_id, title, content, created_at, updated_at FROM notes WHERE id = ?', [noteId], (err2, note) => {
        if (err2) {
          return res.status(500).json({ error: 'Failed to fetch updated note' });
        }
        res.json({ note });
      });
    }
  );
});

app.delete('/notes/:id', authenticateToken, (req, res) => {
  const noteId = req.params.id;
  db.run('DELETE FROM notes WHERE id = ? AND user_id = ?', [noteId, req.user.id], function (err) {
    if (err) {
      return res.status(500).json({ error: 'Failed to delete note' });
    }
    if (this.changes === 0) {
      return res.status(404).json({ error: 'Note not found or unauthorized' });
    }
    res.status(204).end();
  });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
