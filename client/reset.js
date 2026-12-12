const API = 'http://localhost:4000';
const form = document.querySelector('#reset-form');
const message = document.querySelector('#reset-message');
const token = new URLSearchParams(window.location.search).get('token') || '';

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  message.textContent = '';
  const password = form.elements.password.value;
  if (password.length < 8) { message.textContent = 'Password must be at least 8 characters.'; return; }
  if (password !== form.elements.confirmPassword.value) { message.textContent = 'The passwords do not match.'; return; }
  try {
    const response = await fetch(`${API}/api/auth/reset`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
    form.hidden = true;
    document.querySelector('#reset-success').hidden = false;
  } catch (error) { message.textContent = error.message; }
});
