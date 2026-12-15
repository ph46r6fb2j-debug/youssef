const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const axios = require('axios');

const app = express();
const PORT = 5000;
const JWT_SECRET = 'fintrack_super_secret_key_2026';
const DB_FILE = path.join(__dirname, 'fintrack_db.json');

// Middleware
app.use(cors());
app.use(express.json());

// Initialize JSON Database File (Creates fintrack_db.json automatically)
function readDB() {
  if (!fs.existsSync(DB_FILE)) {
    const initialData = {
      users: [],
      categories: [],
      transactions: [],
      budgets: [],
      savings_goals: []
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(initialData, null, 2));
    return initialData;
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
}

function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

// Initialize DB on startup
readDB();
console.log('Connected to FinTrack JSON Database.');

// Authentication Middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Access denied. Token missing.' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token.' });
    req.user = user;
    next();
  });
}

// Helper: Fetch Live Exchange Rate (Bonus: External API Integration)
async function convertCurrency(amount, fromCurrency, toCurrency) {
  if (fromCurrency === toCurrency) return amount;
  try {
    const response = await axios.get(`https://open.er-api.com/v6/latest/${fromCurrency}`, { timeout: 4000 });
    const rate = response.data?.rates?.[toCurrency];
    if (rate) {
      return Number((amount * rate).toFixed(2));
    }
  } catch (error) {
    console.warn('External Currency API fallback used:', error.message);
  }
  // Fallback approximate rates if offline
  const fallbackRates = { USD: 50.0, EUR: 54.0, SAR: 13.3, EGP: 1 };
  const inEGP = amount * (fallbackRates[fromCurrency] || 1);
  return Number((inEGP / (fallbackRates[toCurrency] || 1)).toFixed(2));
}

// ==================== AUTH ROUTES ====================

// Register
app.post('/api/auth/register', async (req, res) => {
  try {
    const { fullName, email, password, baseCurrency = 'EGP' } = req.body;
    if (!fullName || !email || !password) {
      return res.status(400).json({ error: 'All fields are required.' });
    }

    const db = readDB();
    if (db.users.find((u) => u.email === email)) {
      return res.status(400).json({ error: 'Email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const userId = Date.now();
    const newUser = { id: userId, fullName, email, passwordHash, baseCurrency };
    db.users.push(newUser);

    // Seed default categories for new user
    const defaultCats = [
      { id: userId + 1, userId, name: 'Salary', type: 'Income' },
      { id: userId + 2, userId, name: 'Freelance', type: 'Income' },
      { id: userId + 3, userId, name: 'Food & Dining', type: 'Expense' },
      { id: userId + 4, userId, name: 'Transportation', type: 'Expense' },
      { id: userId + 5, userId, name: 'Bills & Utilities', type: 'Expense' },
      { id: userId + 6, userId, name: 'Entertainment', type: 'Expense' },
      { id: userId + 7, userId, name: 'Shopping', type: 'Expense' }
    ];
    db.categories.push(...defaultCats);
    writeDB(db);

    const token = jwt.sign({ id: userId, email, baseCurrency }, JWT_SECRET, { expiresIn: '7d' });
    res.status(201).json({ token, user: { id: userId, fullName, email, baseCurrency } });
  } catch (err) {
    res.status(500).json({ error: 'Server error during registration.' });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const db = readDB();
    const user = db.users.find((u) => u.email === email);
    if (!user) return res.status(400).json({ error: 'Invalid email or password.' });

    const validPass = await bcrypt.compare(password, user.passwordHash);
    if (!validPass) return res.status(400).json({ error: 'Invalid email or password.' });

    const token = jwt.sign({ id: user.id, email: user.email, baseCurrency: user.baseCurrency }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: { id: user.id, fullName: user.fullName, email: user.email, baseCurrency: user.baseCurrency }
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error during login.' });
  }
});

// ==================== CATEGORIES ROUTES ====================

app.get('/api/categories', authenticateToken, (req, res) => {
  const db = readDB();
  res.json(db.categories.filter((c) => c.userId === req.user.id));
});

app.post('/api/categories', authenticateToken, (req, res) => {
  const { name, type } = req.body;
  const db = readDB();
  const newCat = { id: Date.now(), userId: req.user.id, name, type };
  db.categories.push(newCat);
  writeDB(db);
  res.status(201).json(newCat);
});

// ==================== TRANSACTIONS ROUTES ====================

app.get('/api/transactions', authenticateToken, (req, res) => {
  const db = readDB();
  const userTx = db.transactions
    .filter((t) => t.userId === req.user.id)
    .sort((a, b) => new Date(b.transactionDate) - new Date(a.transactionDate) || b.id - a.id);
  res.json(userTx);
});

app.post('/api/transactions', authenticateToken, async (req, res) => {
  try {
    const { categoryName, type, amount, currency = 'EGP', transactionDate, notes = '' } = req.body;
    const baseCurrency = req.user.baseCurrency || 'EGP';
    const convertedAmount = await convertCurrency(Number(amount), currency, baseCurrency);

    const db = readDB();
    const txId = Date.now();
    const newTx = {
      id: txId,
      userId: req.user.id,
      categoryName,
      type,
      amount: Number(amount),
      currency,
      convertedAmount,
      transactionDate,
      notes
    };
    db.transactions.push(newTx);
    writeDB(db);

    // Check Budget Threshold (80% & 100% Alert logic from Sequence Diagram)
    let alert = null;
    if (type === 'Expense') {
      const dateObj = new Date(transactionDate);
      const month = dateObj.getMonth() + 1;
      const year = dateObj.getFullYear();

      const budget = db.budgets.find(
        (b) => b.userId === req.user.id && b.categoryName === categoryName && b.month === month && b.year === year
      );

      if (budget) {
        const spent = db.transactions
          .filter((t) => {
            const tDate = new Date(t.transactionDate);
            return (
              t.userId === req.user.id &&
              t.categoryName === categoryName &&
              t.type === 'Expense' &&
              tDate.getMonth() + 1 === month &&
              tDate.getFullYear() === year
            );
          })
          .reduce((sum, t) => sum + t.convertedAmount, 0);

        const pct = (spent / budget.limitAmount) * 100;
        if (pct >= 100) {
          alert = `🚨 Budget Exceeded! You spent ${pct.toFixed(0)}% of your ${categoryName} budget.`;
        } else if (pct >= 80) {
          alert = `⚠️ Budget Warning: You reached ${pct.toFixed(0)}% of your ${categoryName} budget.`;
        }
      }
    }

    res.status(201).json({ id: txId, convertedAmount, alert });
  } catch (err) {
    res.status(500).json({ error: 'Failed to add transaction.' });
  }
});

app.delete('/api/transactions/:id', authenticateToken, (req, res) => {
  const db = readDB();
  const initialLen = db.transactions.length;
  db.transactions = db.transactions.filter((t) => !(t.id === Number(req.params.id) && t.userId === req.user.id));
  writeDB(db);
  res.json({ deleted: db.transactions.length < initialLen });
});

// ==================== BUDGETS ROUTES ====================

app.get('/api/budgets', authenticateToken, (req, res) => {
  const now = new Date();
  const month = Number(req.query.month) || now.getMonth() + 1;
  const year = Number(req.query.year) || now.getFullYear();
  const db = readDB();
  res.json(db.budgets.filter((b) => b.userId === req.user.id && b.month === month && b.year === year));
});

app.post('/api/budgets', authenticateToken, (req, res) => {
  const { categoryName, limitAmount, month, year } = req.body;
  const db = readDB();
  const existing = db.budgets.find(
    (b) => b.userId === req.user.id && b.categoryName === categoryName && b.month === month && b.year === year
  );

  if (existing) {
    existing.limitAmount = Number(limitAmount);
    writeDB(db);
    return res.json(existing);
  }

  const newBudget = { id: Date.now(), userId: req.user.id, categoryName, limitAmount: Number(limitAmount), month, year };
  db.budgets.push(newBudget);
  writeDB(db);
  res.status(201).json(newBudget);
});

// ==================== SAVINGS GOALS ROUTES (BONUS) ====================

app.get('/api/goals', authenticateToken, (req, res) => {
  const db = readDB();
  res.json(db.savings_goals.filter((g) => g.userId === req.user.id));
});

app.post('/api/goals', authenticateToken, (req, res) => {
  const { title, targetAmount, currentAmount = 0, deadline = '' } = req.body;
  const db = readDB();
  const newGoal = {
    id: Date.now(),
    userId: req.user.id,
    title,
    targetAmount: Number(targetAmount),
    currentAmount: Number(currentAmount),
    deadline
  };
  db.savings_goals.push(newGoal);
  writeDB(db);
  res.status(201).json(newGoal);
});

app.patch('/api/goals/:id/contribute', authenticateToken, (req, res) => {
  const { amount } = req.body;
  const db = readDB();
  const goal = db.savings_goals.find((g) => g.id === Number(req.params.id) && g.userId === req.user.id);
  if (goal) {
    goal.currentAmount += Number(amount);
    writeDB(db);
    return res.json({ updated: true });
  }
  res.status(404).json({ updated: false });
});

// Start Server
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`FinTrack Backend running on http://localhost:${PORT}`);
  });
}

module.exports = app; // Exported for Automated Testing Suite (Bonus)