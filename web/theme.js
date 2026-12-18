// Applies the saved theme before the page paints, so there is no flash. 'light' or 'dark' is a choice made with the header
// switch; nothing saved means follow the system.
try { const saved = localStorage.getItem('basant-cms-theme'); if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved; } catch { /* storage blocked: follow the system */ }
