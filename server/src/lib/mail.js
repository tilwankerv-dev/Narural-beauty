export async function sendMail({ to, subject, html, text }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    if (process.env.NODE_ENV !== 'production') {
      const link = (text || '').match(/https?:\/\/[^\s]+/)?.[0] || '(no link)';
      console.info(`[DEV email] To: ${to}\nSubject: ${subject}\nLink: ${link}`);
      return true;
    }
    return false;
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.MAIL_FROM,
      reply_to: process.env.MAIL_REPLY_TO,
      to,
      subject,
      html,
      text
    })
  });
  if (!response.ok) throw new Error(`Email provider returned status ${response.status}`);
  return true;
}
