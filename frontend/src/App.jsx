import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import {
  Wallet, TrendingUp, TrendingDown, PlusCircle, Trash2,
  PieChart as PieIcon, Target, Download, LogOut, AlertTriangle,
  ArrowRightLeft
} from 'lucide-react';
import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend
} from 'recharts';

const API_URL = 'http://localhost:5000/api';
const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4'];

// ==================== SMART OFFLINE / CLOUD FALLBACK ENGINE ====================
const DEFAULT_CATEGORIES = [
  { id: 1, name: 'Salary', type: 'Income' },
  { id: 2, name: 'Freelance', type: 'Income' },
  { id: 3, name: 'Food & Dining', type: 'Expense' },
  { id: 4, name: 'Transportation', type: 'Expense' },
  { id: 5, name: 'Bills & Utilities', type: 'Expense' },
  { id: 6, name: 'Entertainment', type: 'Expense' },
  { id: 7, name: 'Shopping', type: 'Expense' }
];

const getLocalStore = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

const setLocalStore = (key, val) => {
  localStorage.setItem(key, JSON.stringify(val));
};

async function convertCurrencySmart(amount, fromCurrency, toCurrency) {
  if (fromCurrency === toCurrency) return Number(amount);
  try {
    const res = await axios.get(`https://open.er-api.com/v6/latest/${fromCurrency}`, { timeout: 3500 });
    const rate = res.data?.rates?.[toCurrency];
    if (rate) return Number((amount * rate).toFixed(2));
  } catch {
    // Fallback approximate rates if offline
  }
  const fallbackRates = { USD: 50.0, EUR: 54.0, SAR: 13.3, EGP: 1 };
  const inEGP = amount * (fallbackRates[fromCurrency] || 1);
  return Number((inEGP / (fallbackRates[toCurrency] || 1)).toFixed(2));
}

export default function App() {
  // Authentication State
  const [token, setToken] = useState(localStorage.getItem('fintrack_token') || '');
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('fintrack_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [authForm, setAuthForm] = useState({ fullName: '', email: '', password: '', baseCurrency: 'EGP' });
  const [authError, setAuthError] = useState('');

  // App Navigation & Data State
  const [activeTab, setActiveTab] = useState('dashboard');
  const [transactions, setTransactions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [goals, setGoals] = useState([]);
  const [bannerAlert, setBannerAlert] = useState(null);

  // Forms State
  const [txForm, setTxForm] = useState({
    type: 'Expense',
    amount: '',
    currency: 'EGP',
    categoryName: 'Food & Dining',
    transactionDate: new Date().toISOString().split('T')[0],
    notes: ''
  });
  const [budgetForm, setBudgetForm] = useState({ categoryName: 'Food & Dining', limitAmount: '' });
  const [goalForm, setGoalForm] = useState({ title: '', targetAmount: '', deadline: '' });
  const [filterType, setFilterType] = useState('All');

  // Axios Auth Header
  const api = useMemo(() => {
    return axios.create({
      baseURL: API_URL,
      headers: { Authorization: `Bearer ${token}` }
    });
  }, [token]);

  // Load All User Data
  const fetchDashboardData = async () => {
    if (!token) return;
    try {
      const [txRes, catRes, budRes, goalRes] = await Promise.all([
        api.get('/transactions', { timeout: 2500 }),
        api.get('/categories', { timeout: 2500 }),
        api.get('/budgets', { timeout: 2500 }),
        api.get('/goals', { timeout: 2500 })
      ]);
      setTransactions(txRes.data);
      setCategories(catRes.data);
      setBudgets(budRes.data);
      setGoals(goalRes.data);
    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        handleLogout();
      } else {
        // Cloud / Standalone Mode Fallback
        setTransactions(getLocalStore('ft_local_tx', []));
        setCategories(getLocalStore('ft_local_cats', DEFAULT_CATEGORIES));
        setBudgets(getLocalStore('ft_local_budgets', []));
        setGoals(getLocalStore('ft_local_goals', []));
      }
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [token]);

  // Auth Handlers (Backend + Automatic Cloud Fallback)
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const endpoint = isRegisterMode ? '/auth/register' : '/auth/login';
      const res = await axios.post(`${API_URL}${endpoint}`, authForm, { timeout: 2500 });
      setToken(res.data.token);
      setUser(res.data.user);
      localStorage.setItem('fintrack_token', res.data.token);
      localStorage.setItem('fintrack_user', JSON.stringify(res.data.user));
    } catch (err) {
      if (err.response?.data?.error) {
        setAuthError(err.response.data.error);
      } else {
        // Standalone Cloud Auth Fallback (works on Vercel without local backend)
        const users = getLocalStore('ft_local_users', []);
        if (isRegisterMode) {
          if (users.find((u) => u.email === authForm.email)) {
            return setAuthError('Email already exists. Please login.');
          }
          const newUser = {
            id: Date.now(),
            fullName: authForm.fullName || 'Youssef',
            email: authForm.email,
            password: authForm.password,
            baseCurrency: authForm.baseCurrency || 'EGP'
          };
          setLocalStore('ft_local_users', [...users, newUser]);
          const demoToken = 'cloud_token_' + newUser.id;
          setToken(demoToken);
          setUser(newUser);
          localStorage.setItem('fintrack_token', demoToken);
          localStorage.setItem('fintrack_user', JSON.stringify(newUser));
        } else {
          const existing = users.find((u) => u.email === authForm.email && u.password === authForm.password);
          const activeUser = existing || {
            id: 1,
            fullName: authForm.email.split('@')[0] || 'Youssef',
            email: authForm.email,
            baseCurrency: 'EGP'
          };
          const demoToken = 'cloud_token_' + activeUser.id;
          setToken(demoToken);
          setUser(activeUser);
          localStorage.setItem('fintrack_token', demoToken);
          localStorage.setItem('fintrack_user', JSON.stringify(activeUser));
        }
      }
    }
  };

  const handleLogout = () => {
    setToken('');
    setUser(null);
    localStorage.removeItem('fintrack_token');
    localStorage.removeItem('fintrack_user');
  };

  // Transaction Handlers
  const handleAddTransaction = async (e) => {
    e.preventDefault();
    if (!txForm.amount || Number(txForm.amount) <= 0) return;
    try {
      const res = await api.post('/transactions', txForm, { timeout: 2500 });
      if (res.data.alert) {
        setBannerAlert(res.data.alert);
      } else {
        setBannerAlert(`✅ Transaction added (${res.data.convertedAmount} ${user?.baseCurrency || 'EGP'})`);
      }
      setTxForm({ ...txForm, amount: '', notes: '' });
      fetchDashboardData();
      setTimeout(() => setBannerAlert(null), 6000);
    } catch {
      // Cloud Fallback Save
      const baseCurrency = user?.baseCurrency || 'EGP';
      const convertedAmount = await convertCurrencySmart(Number(txForm.amount), txForm.currency, baseCurrency);
      const newTx = {
        id: Date.now(),
        ...txForm,
        amount: Number(txForm.amount),
        convertedAmount
      };
      const updated = [newTx, ...transactions];
      setTransactions(updated);
      setLocalStore('ft_local_tx', updated);

      // Check budget threshold locally
      let alertMsg = `✅ Transaction added (${convertedAmount} ${baseCurrency})`;
      if (txForm.type === 'Expense') {
        const budget = budgets.find((b) => b.categoryName === txForm.categoryName);
        if (budget) {
          const spent = updated
            .filter((t) => t.type === 'Expense' && t.categoryName === txForm.categoryName)
            .reduce((sum, t) => sum + Number(t.convertedAmount), 0);
          const pct = (spent / budget.limitAmount) * 100;
          if (pct >= 100) alertMsg = `🚨 Budget Exceeded! You spent ${pct.toFixed(0)}% of your ${txForm.categoryName} budget.`;
          else if (pct >= 80) alertMsg = `⚠️ Budget Warning: You reached ${pct.toFixed(0)}% of your ${txForm.categoryName} budget.`;
        }
      }
      setBannerAlert(alertMsg);
      setTxForm({ ...txForm, amount: '', notes: '' });
      setTimeout(() => setBannerAlert(null), 6000);
    }
  };

  const handleDeleteTransaction = async (id) => {
    try {
      await api.delete(`/transactions/${id}`, { timeout: 2000 });
      fetchDashboardData();
    } catch {
      const updated = transactions.filter((t) => t.id !== id);
      setTransactions(updated);
      setLocalStore('ft_local_tx', updated);
    }
  };

  // Budget Handlers
  const handleSetBudget = async (e) => {
    e.preventDefault();
    if (!budgetForm.limitAmount) return;
    const now = new Date();
    try {
      await api.post('/budgets', {
        ...budgetForm,
        month: now.getMonth() + 1,
        year: now.getFullYear()
      }, { timeout: 2000 });
      setBudgetForm({ ...budgetForm, limitAmount: '' });
      fetchDashboardData();
      setBannerAlert('✅ Monthly budget updated successfully!');
      setTimeout(() => setBannerAlert(null), 4000);
    } catch {
      const existing = budgets.find((b) => b.categoryName === budgetForm.categoryName);
      let updated;
      if (existing) {
        updated = budgets.map((b) =>
          b.categoryName === budgetForm.categoryName ? { ...b, limitAmount: Number(budgetForm.limitAmount) } : b
        );
      } else {
        updated = [
          ...budgets,
          { id: Date.now(), categoryName: budgetForm.categoryName, limitAmount: Number(budgetForm.limitAmount) }
        ];
      }
      setBudgets(updated);
      setLocalStore('ft_local_budgets', updated);
      setBudgetForm({ ...budgetForm, limitAmount: '' });
      setBannerAlert('✅ Monthly budget updated successfully!');
      setTimeout(() => setBannerAlert(null), 4000);
    }
  };

  // Savings Goals Handlers
  const handleAddGoal = async (e) => {
    e.preventDefault();
    if (!goalForm.title || !goalForm.targetAmount) return;
    try {
      await api.post('/goals', goalForm, { timeout: 2000 });
      setGoalForm({ title: '', targetAmount: '', deadline: '' });
      fetchDashboardData();
    } catch {
      const newGoal = {
        id: Date.now(),
        title: goalForm.title,
        targetAmount: Number(goalForm.targetAmount),
        currentAmount: 0,
        deadline: goalForm.deadline
      };
      const updated = [...goals, newGoal];
      setGoals(updated);
      setLocalStore('ft_local_goals', updated);
      setGoalForm({ title: '', targetAmount: '', deadline: '' });
    }
  };

  const handleContributeGoal = async (id, amount) => {
    try {
      await api.patch(`/goals/${id}/contribute`, { amount }, { timeout: 2000 });
      fetchDashboardData();
    } catch {
      const updated = goals.map((g) => (g.id === id ? { ...g, currentAmount: g.currentAmount + Number(amount) } : g));
      setGoals(updated);
      setLocalStore('ft_local_goals', updated);
    }
  };

  // Export CSV Report (FR-13)
  const exportCSV = () => {
    const headers = ['Date,Type,Category,Original Amount,Currency,Converted Amount,Notes'];
    const rows = transactions.map(
      (t) => `${t.transactionDate},${t.type},"${t.categoryName}",${t.amount},${t.currency},${t.convertedAmount},"${t.notes}"`
    );
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers, ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Masarefy_Report_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Financial Calculations
  const summary = useMemo(() => {
    const income = transactions
      .filter((t) => t.type === 'Income')
      .reduce((sum, t) => sum + Number(t.convertedAmount), 0);
    const expense = transactions
      .filter((t) => t.type === 'Expense')
      .reduce((sum, t) => sum + Number(t.convertedAmount), 0);
    return {
      income: income.toFixed(2),
      expense: expense.toFixed(2),
      balance: (income - expense).toFixed(2)
    };
  }, [transactions]);

  const expenseByCategory = useMemo(() => {
    const map = {};
    transactions
      .filter((t) => t.type === 'Expense')
      .forEach((t) => {
        map[t.categoryName] = (map[t.categoryName] || 0) + Number(t.convertedAmount);
      });
    return Object.entries(map).map(([name, value]) => ({ name, value: Number(value.toFixed(2)) }));
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    if (filterType === 'All') return transactions;
    return transactions.filter((t) => t.type === filterType);
  }, [transactions, filterType]);

  // ==================== LOGIN / REGISTER VIEW ====================
  if (!token) {
    return (
      <div style={styles.authWrapper}>
        <div style={styles.authCard}>
          <div style={styles.brandHeader}>
            <div style={styles.logoCircle}>
              <Wallet size={28} color="#fff" />
            </div>
            <h1 style={styles.brandTitle}>masarefy</h1>
            <p style={styles.brandSub}>Personal Financial Tracking System</p>
          </div>

          <h2 style={{ fontSize: '1.25rem', marginBottom: '1rem', color: '#1e293b', textAlign: 'center' }}>
            {isRegisterMode ? 'Create New Account' : 'Welcome Back'}
          </h2>

          {authError && <div style={styles.errorBox}>{authError}</div>}

          <form onSubmit={handleAuthSubmit} style={styles.formStack}>
            {isRegisterMode && (
              <>
                <input
                  style={styles.input}
                  type="text"
                  placeholder="Full Name"
                  required
                  value={authForm.fullName}
                  onChange={(e) => setAuthForm({ ...authForm, fullName: e.target.value })}
                />
                <select
                  style={styles.input}
                  value={authForm.baseCurrency}
                  onChange={(e) => setAuthForm({ ...authForm, baseCurrency: e.target.value })}
                >
                  <option value="EGP">Base Currency: EGP (Egyptian Pound)</option>
                  <option value="USD">Base Currency: USD (US Dollar)</option>
                  <option value="EUR">Base Currency: EUR (Euro)</option>
                  <option value="SAR">Base Currency: SAR (Saudi Riyal)</option>
                </select>
              </>
            )}
            <input
              style={styles.input}
              type="email"
              placeholder="Email Address"
              required
              value={authForm.email}
              onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
            />
            <input
              style={styles.input}
              type="password"
              placeholder="Password"
              required
              value={authForm.password}
              onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
            />
            <button type="submit" style={styles.primaryBtn}>
              {isRegisterMode ? 'Sign Up' : 'Login'}
            </button>
          </form>

          <p style={{ textAlign: 'center', marginTop: '1rem', fontSize: '0.9rem', color: '#64748b' }}>
            {isRegisterMode ? 'Already have an account?' : "Don't have an account?"}{' '}
            <span
              onClick={() => setIsRegisterMode(!isRegisterMode)}
              style={{ color: '#4f46e5', fontWeight: '600', cursor: 'pointer' }}
            >
              {isRegisterMode ? 'Login' : 'Register'}
            </span>
          </p>
        </div>
      </div>
    );
  }

  const currency = user?.baseCurrency || 'EGP';

  // ==================== MAIN DASHBOARD VIEW ====================
  return (
    <div style={styles.appContainer}>
      {/* Top Navigation Bar */}
      <header style={styles.navbar}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={styles.logoCircleSmall}>
            <Wallet size={20} color="#fff" />
          </div>
          <span style={{ fontWeight: '700', fontSize: '1.2rem', color: '#0f172a' }}>masarefy</span>
        </div>

        <nav style={styles.navTabs}>
          {[
            { id: 'dashboard', label: 'Dashboard', icon: <PieIcon size={16} /> },
            { id: 'transactions', label: 'Transactions', icon: <ArrowRightLeft size={16} /> },
            { id: 'budgets', label: 'Budgets', icon: <AlertTriangle size={16} /> },
            { id: 'goals', label: 'Savings Goals', icon: <Target size={16} /> }
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                ...styles.navBtn,
                backgroundColor: activeTab === tab.id ? '#eef2ff' : 'transparent',
                color: activeTab === tab.id ? '#4f46e5' : '#475569'
              }}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: '0.9rem', color: '#334155', fontWeight: '500' }}>
            Hi, {user?.fullName} ({currency})
          </span>
          <button onClick={handleLogout} style={styles.logoutBtn} title="Logout">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* Alert Banner (Budget Warning / Success) */}
      {bannerAlert && (
        <div style={styles.alertBanner}>
          <span>{bannerAlert}</span>
          <button onClick={() => setBannerAlert(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 'bold' }}>✕</button>
        </div>
      )}

      <main style={styles.mainContent}>
        {/* Summary KPI Cards */}
        <div style={styles.kpiGrid}>
          <div style={styles.kpiCard}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={styles.kpiLabel}>Total Balance</span>
              <Wallet size={20} color="#4f46e5" />
            </div>
            <h2 style={{ ...styles.kpiValue, color: '#0f172a' }}>{summary.balance} {currency}</h2>
          </div>

          <div style={styles.kpiCard}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={styles.kpiLabel}>Total Income</span>
              <TrendingUp size={20} color="#10b981" />
            </div>
            <h2 style={{ ...styles.kpiValue, color: '#10b981' }}>+{summary.income} {currency}</h2>
          </div>

          <div style={styles.kpiCard}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={styles.kpiLabel}>Total Expenses</span>
              <TrendingDown size={20} color="#ef4444" />
            </div>
            <h2 style={{ ...styles.kpiValue, color: '#ef4444' }}>-{summary.expense} {currency}</h2>
          </div>
        </div>

        {/* TAB 1: DASHBOARD */}
        {activeTab === 'dashboard' && (
          <div style={styles.twoColGrid}>
            {/* Quick Add Transaction Form */}
            <div style={styles.card}>
              <h3 style={styles.cardTitle}>
                <PlusCircle size={18} color="#4f46e5" /> Quick Record Transaction
              </h3>
              <form onSubmit={handleAddTransaction} style={styles.formStack}>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    type="button"
                    onClick={() => setTxForm({ ...txForm, type: 'Expense', categoryName: 'Food & Dining' })}
                    style={{
                      ...styles.typeBtn,
                      backgroundColor: txForm.type === 'Expense' ? '#fee2e2' : '#f1f5f9',
                      color: txForm.type === 'Expense' ? '#dc2626' : '#64748b'
                    }}
                  >
                    Expense
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxForm({ ...txForm, type: 'Income', categoryName: 'Salary' })}
                    style={{
                      ...styles.typeBtn,
                      backgroundColor: txForm.type === 'Income' ? '#dcfce7' : '#f1f5f9',
                      color: txForm.type === 'Income' ? '#16a34a' : '#64748b'
                    }}
                  >
                    Income
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '10px' }}>
                  <input
                    style={{ ...styles.input, flex: 2 }}
                    type="number"
                    step="0.01"
                    placeholder="Amount"
                    required
                    value={txForm.amount}
                    onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
                  />
                  <select
                    style={{ ...styles.input, flex: 1 }}
                    value={txForm.currency}
                    onChange={(e) => setTxForm({ ...txForm, currency: e.target.value })}
                  >
                    <option value="EGP">EGP</option>
                    <option value="USD">USD (Live API)</option>
                    <option value="EUR">EUR (Live API)</option>
                    <option value="SAR">SAR (Live API)</option>
                  </select>
                </div>

                <select
                  style={styles.input}
                  value={txForm.categoryName}
                  onChange={(e) => setTxForm({ ...txForm, categoryName: e.target.value })}
                >
                  {categories
                    .filter((c) => c.type === txForm.type)
                    .map((c) => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                </select>

                <input
                  style={styles.input}
                  type="date"
                  required
                  value={txForm.transactionDate}
                  onChange={(e) => setTxForm({ ...txForm, transactionDate: e.target.value })}
                />

                <input
                  style={styles.input}
                  type="text"
                  placeholder="Notes (optional)"
                  value={txForm.notes}
                  onChange={(e) => setTxForm({ ...txForm, notes: e.target.value })}
                />

                <button type="submit" style={styles.primaryBtn}>
                  Save Transaction
                </button>
              </form>
            </div>

            {/* Spending Breakdown Chart */}
            <div style={styles.card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h3 style={styles.cardTitle}>Expenses by Category</h3>
                <button onClick={exportCSV} style={styles.secondaryBtn}>
                  <Download size={14} /> Export CSV
                </button>
              </div>
              {expenseByCategory.length === 0 ? (
                <p style={{ color: '#94a3b8', textAlign: 'center', padding: '3rem 0' }}>
                  No expenses recorded yet. Add an expense to see analytics!
                </p>
              ) : (
                <div style={{ width: '100%', height: 280 }}>
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie
                        data={expenseByCategory}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={95}
                        label
                      >
                        {expenseByCategory.map((_, index) => (
                          <Cell key={index} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: TRANSACTIONS LIST */}
        {activeTab === 'transactions' && (
          <div style={styles.card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '8px' }}>
              <h3 style={styles.cardTitle}>Transaction History</h3>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {['All', 'Income', 'Expense'].map((t) => (
                  <button
                    key={t}
                    onClick={() => setFilterType(t)}
                    style={{
                      ...styles.filterPill,
                      backgroundColor: filterType === t ? '#4f46e5' : '#f1f5f9',
                      color: filterType === t ? '#fff' : '#475569'
                    }}
                  >
                    {t}
                  </button>
                ))}
                <button onClick={exportCSV} style={styles.secondaryBtn}>
                  <Download size={14} /> Export CSV
                </button>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={styles.table}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#64748b' }}>
                    <th style={styles.th}>Date</th>
                    <th style={styles.th}>Category</th>
                    <th style={styles.th}>Notes</th>
                    <th style={styles.th}>Original</th>
                    <th style={styles.th}>Converted ({currency})</th>
                    <th style={styles.th}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTransactions.map((tx) => (
                    <tr key={tx.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={styles.td}>{tx.transactionDate}</td>
                      <td style={styles.td}>
                        <span style={styles.badge}>{tx.categoryName}</span>
                      </td>
                      <td style={styles.td}>{tx.notes || '-'}</td>
                      <td style={styles.td}>{tx.amount} {tx.currency}</td>
                      <td style={{ ...styles.td, fontWeight: '600', color: tx.type === 'Income' ? '#10b981' : '#ef4444' }}>
                        {tx.type === 'Income' ? '+' : '-'}{tx.convertedAmount} {currency}
                      </td>
                      <td style={styles.td}>
                        <button onClick={() => handleDeleteTransaction(tx.id)} style={styles.iconDeleteBtn}>
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: MONTHLY BUDGETS */}
        {activeTab === 'budgets' && (
          <div style={styles.twoColGrid}>
            <div style={styles.card}>
              <h3 style={styles.cardTitle}>Set Monthly Category Budget</h3>
              <form onSubmit={handleSetBudget} style={styles.formStack}>
                <select
                  style={styles.input}
                  value={budgetForm.categoryName}
                  onChange={(e) => setBudgetForm({ ...budgetForm, categoryName: e.target.value })}
                >
                  {categories
                    .filter((c) => c.type === 'Expense')
                    .map((c) => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                </select>
                <input
                  style={styles.input}
                  type="number"
                  placeholder={`Monthly Limit (${currency})`}
                  required
                  value={budgetForm.limitAmount}
                  onChange={(e) => setBudgetForm({ ...budgetForm, limitAmount: e.target.value })}
                />
                <button type="submit" style={styles.primaryBtn}>Save Budget Limit</button>
              </form>
            </div>

            <div style={styles.card}>
              <h3 style={styles.cardTitle}>Active Budgets & Alerts</h3>
              {budgets.length === 0 ? (
                <p style={{ color: '#94a3b8' }}>No monthly budgets set yet.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {budgets.map((b) => {
                    const spent = transactions
                      .filter((t) => t.type === 'Expense' && t.categoryName === b.categoryName)
                      .reduce((sum, t) => sum + Number(t.convertedAmount), 0);
                    const pct = Math.min(100, Math.round((spent / b.limitAmount) * 100));
                    const barColor = pct >= 100 ? '#ef4444' : pct >= 80 ? '#f59e0b' : '#10b981';

                    return (
                      <div key={b.id} style={{ padding: '12px', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                          <strong>{b.categoryName}</strong>
                          <span>{spent.toFixed(0)} / {b.limitAmount} {currency} ({pct}%)</span>
                        </div>
                        <div style={{ width: '100%', height: '10px', backgroundColor: '#e2e8f0', borderRadius: '99px', overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', backgroundColor: barColor }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: SAVINGS GOALS (BONUS) */}
        {activeTab === 'goals' && (
          <div style={styles.twoColGrid}>
            <div style={styles.card}>
              <h3 style={styles.cardTitle}>Create Savings Goal</h3>
              <form onSubmit={handleAddGoal} style={styles.formStack}>
                <input
                  style={styles.input}
                  type="text"
                  placeholder="Goal Title (e.g., New Laptop)"
                  required
                  value={goalForm.title}
                  onChange={(e) => setGoalForm({ ...goalForm, title: e.target.value })}
                />
                <input
                  style={styles.input}
                  type="number"
                  placeholder={`Target Amount (${currency})`}
                  required
                  value={goalForm.targetAmount}
                  onChange={(e) => setGoalForm({ ...goalForm, targetAmount: e.target.value })}
                />
                <input
                  style={styles.input}
                  type="date"
                  value={goalForm.deadline}
                  onChange={(e) => setGoalForm({ ...goalForm, deadline: e.target.value })}
                />
                <button type="submit" style={styles.primaryBtn}>Add Savings Goal</button>
              </form>
            </div>

            <div style={styles.card}>
              <h3 style={styles.cardTitle}>Your Savings Progress</h3>
              {goals.length === 0 ? (
                <p style={{ color: '#94a3b8' }}>No savings goals yet. Start saving today!</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {goals.map((g) => {
                    const pct = Math.min(100, Math.round((g.currentAmount / g.targetAmount) * 100));
                    return (
                      <div key={g.id} style={{ padding: '14px', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                          <strong>{g.title}</strong>
                          <span>{g.currentAmount} / {g.targetAmount} {currency} ({pct}%)</span>
                        </div>
                        <div style={{ width: '100%', height: '10px', backgroundColor: '#e2e8f0', borderRadius: '99px', marginBottom: '10px' }}>
                          <div style={{ width: `${pct}%`, height: '100%', backgroundColor: '#4f46e5', borderRadius: '99px' }} />
                        </div>
                        <button
                          onClick={() => handleContributeGoal(g.id, 500)}
                          style={styles.secondaryBtn}
                        >
                          + Add 500 {currency}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

// Clean Modern Inline Styles
const styles = {
  authWrapper: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f8fafc',
    fontFamily: 'system-ui, -apple-system, sans-serif'
  },
  authCard: {
    width: '100%',
    maxWidth: '400px',
    backgroundColor: '#fff',
    padding: '2rem',
    borderRadius: '16px',
    boxShadow: '0 10px 25px rgba(0,0,0,0.06)'
  },
  brandHeader: { textAlign: 'center', marginBottom: '1.5rem' },
  logoCircle: {
    width: '52px', height: '52px', borderRadius: '14px',
    backgroundColor: '#4f46e5', display: 'flex', alignItems: 'center',
    justifyContent: 'center', margin: '0 auto 10px'
  },
  logoCircleSmall: {
    width: '34px', height: '34px', borderRadius: '8px',
    backgroundColor: '#4f46e5', display: 'flex', alignItems: 'center', justifyContent: 'center'
  },
  brandTitle: { margin: 0, fontSize: '1.6rem', color: '#0f172a' },
  brandSub: { margin: '4px 0 0', fontSize: '0.85rem', color: '#64748b' },
  errorBox: {
    backgroundColor: '#fee2e2', color: '#dc2626', padding: '10px',
    borderRadius: '8px', fontSize: '0.85rem', marginBottom: '1rem', textAlign: 'center'
  },
  appContainer: {
    minHeight: '100vh',
    backgroundColor: '#f1f5f9',
    fontFamily: 'system-ui, -apple-system, sans-serif'
  },
  navbar: {
    backgroundColor: '#fff',
    padding: '0.85rem 2rem',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottom: '1px solid #e2e8f0',
    flexWrap: 'wrap',
    gap: '1rem'
  },
  navTabs: { display: 'flex', gap: '8px', flexWrap: 'wrap' },
  navBtn: {
    display: 'flex', alignItems: 'center', gap: '6px',
    padding: '8px 14px', borderRadius: '8px', border: 'none',
    fontWeight: '600', fontSize: '0.9rem', cursor: 'pointer'
  },
  logoutBtn: {
    padding: '8px', borderRadius: '8px', border: '1px solid #e2e8f0',
    backgroundColor: '#fff', color: '#ef4444', cursor: 'pointer'
  },
  alertBanner: {
    maxWidth: '1150px', margin: '1rem auto 0', padding: '12px 16px',
    backgroundColor: '#fef3c7', color: '#92400e', borderRadius: '10px',
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: '500'
  },
  mainContent: { maxWidth: '1150px', margin: '0 auto', padding: '1.5rem' },
  kpiGrid: {
    display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
    gap: '1.25rem', marginBottom: '1.5rem'
  },
  kpiCard: {
    backgroundColor: '#fff', padding: '1.25rem', borderRadius: '14px',
    boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
  },
  kpiLabel: { fontSize: '0.9rem', color: '#64748b', fontWeight: '500' },
  kpiValue: { margin: '8px 0 0', fontSize: '1.75rem', fontWeight: '700' },
  twoColGrid: {
    display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.5rem'
  },
  card: {
    backgroundColor: '#fff', padding: '1.5rem', borderRadius: '14px',
    boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
  },
  cardTitle: {
    margin: '0 0 1rem', fontSize: '1.1rem', color: '#0f172a',
    display: 'flex', alignItems: 'center', gap: '8px'
  },
  formStack: { display: 'flex', flexDirection: 'column', gap: '12px' },
  input: {
    padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1',
    fontSize: '0.95rem', outline: 'none'
  },
  primaryBtn: {
    padding: '11px', borderRadius: '8px', border: 'none',
    backgroundColor: '#4f46e5', color: '#fff', fontWeight: '600',
    fontSize: '0.95rem', cursor: 'pointer'
  },
  secondaryBtn: {
    display: 'inline-flex', alignItems: 'center', gap: '6px',
    padding: '6px 12px', borderRadius: '8px', border: '1px solid #cbd5e1',
    backgroundColor: '#f8fafc', color: '#334155', fontSize: '0.85rem',
    fontWeight: '600', cursor: 'pointer'
  },
  typeBtn: {
    flex: 1, padding: '10px', borderRadius: '8px', border: 'none',
    fontWeight: '600', cursor: 'pointer'
  },
  filterPill: {
    padding: '6px 12px', borderRadius: '99px', border: 'none',
    fontSize: '0.85rem', fontWeight: '600', cursor: 'pointer'
  },
  table: { width: '100%', borderCollapse: 'collapse' },
  th: { padding: '10px', fontSize: '0.85rem' },
  td: { padding: '12px 10px', fontSize: '0.9rem', color: '#334155' },
  badge: {
    backgroundColor: '#eef2ff', color: '#4f46e5', padding: '4px 10px',
    borderRadius: '99px', fontSize: '0.8rem', fontWeight: '600'
  },
  iconDeleteBtn: {
    background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer'
  }
};