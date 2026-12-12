import 'dotenv/config';
import rateLimit from 'express-rate-limit';
import auth from './routes/auth.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import shop from './routes/shop.js';
import admin from './routes/admin.js';
import internal from './routes/internal.js';
import { allowedOrigins } from './lib/config.js';
const app = express();
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin)),
  credentials: true
}));
app.use(express.json());
app.use(cookieParser());
app.use('/api', shop);
app.use('/api/internal', internal);
app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30 }), auth);
app.use('/api/admin', admin);
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

app.listen(process.env.PORT || 4000, () => console.log('API running on port 4000'));
