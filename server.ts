import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { db } from './server/db.js';
import { getStaff, ordersEndpoint, staffProductsEndpoint, staffSessionEndpoint, trackingEndpoint } from './lib/orders.mjs';

const app = express();
const PORT = 3002;

app.use(express.json());

// Create HTTP server to bind both Express and WebSockets on port 3005
const httpServer = http.createServer(app);

// WebSocket Setup
const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

function broadcastToAll(type: string, payload: unknown) {
  const message = JSON.stringify({ type, payload, timestamp: Date.now() });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(message);
  }
}

async function requireAdminAuth(req: Request, res: Response, next: () => void) {
  try {
    if (!await getStaff(req)) {
      return res.status(403).json({ success: false, error: 'Sign in with a staff account.' });
    }
    next();
  } catch {
    return res.status(503).json({ success: false, error: 'Staff sign-in is unavailable.' });
  }
}

// 1. PRODUCTS API

// GET /api/products - Get all products with optional category filter
app.get('/api/products', async (req: Request, res: Response) => {
  try {
    const category = req.query.category as string | undefined;
    const products = await db.getProducts(category);
    res.json({ success: true, data: products });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch products' });
  }
});

// GET /api/products/:id - Get single product
app.get('/api/products/:id', async (req: Request, res: Response) => {
  try {
    const product = await db.getProductById(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }
    res.json({ success: true, data: product });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/products - Create product (Admin with Laravel-style Validation)
app.post('/api/products', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const { name, description, price, category, image, is_available } = req.body;

    // Validation rules
    const errors: Record<string, string> = {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      errors.name = 'The name field is required.';
    }
    if (price === undefined || isNaN(Number(price)) || Number(price) <= 0) {
      errors.price = 'The price field must be a valid number greater than 0.';
    }
    if (!category || !['Coffee', 'Non-Coffee', 'Pastries'].includes(category)) {
      errors.category = 'The category must be Coffee, Non-Coffee, or Pastries.';
    }

    if (Object.keys(errors).length > 0) {
      return res.status(422).json({
        success: false,
        message: 'The given data was invalid.',
        errors,
      });
    }

    const product = await db.createProduct({
      name: name.trim(),
      description: (description || '').trim(),
      price: Number(price),
      category,
      image: image || 'https://images.unsplash.com/photo-1517701604599-bb29b565090c?auto=format&fit=crop&w=800&q=80',
      is_available: is_available !== undefined ? Boolean(is_available) : true,
    });

    broadcastToAll('product:created', product);

    res.status(201).json({
      success: true,
      message: 'Product created successfully',
      data: product,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/products/:id - Update product (Admin only)
app.put('/api/products/:id', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const { name, description, price, category, image, is_available } = req.body;
    const existing = await db.getProductById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }

    const updates: any = {};
    if (name !== undefined) updates.name = String(name).trim();
    if (description !== undefined) updates.description = String(description).trim();
    if (price !== undefined) {
      if (isNaN(Number(price)) || Number(price) <= 0) {
        return res.status(422).json({
          success: false,
          errors: { price: 'Price must be a positive number' },
        });
      }
      updates.price = Number(price);
    }
    if (category !== undefined) updates.category = category;
    if (image !== undefined) updates.image = image;
    if (is_available !== undefined) updates.is_available = Boolean(is_available);

    const updated = await db.updateProduct(req.params.id, updates);
    broadcastToAll('product:updated', updated);

    res.json({
      success: true,
      message: 'Product updated successfully',
      data: updated,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/products/:id - Delete product (Admin only)
app.delete('/api/products/:id', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const success = await db.deleteProduct(req.params.id);
    if (!success) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }
    broadcastToAll('product:deleted', { id: req.params.id });
    res.json({ success: true, message: 'Product deleted successfully' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2. ORDERS API

app.all('/api/orders', ordersEndpoint);
app.all('/api/track-order', trackingEndpoint);
app.all('/api/staff-session', staffSessionEndpoint);
app.all('/api/staff-products', staffProductsEndpoint);

// 3. AUTHENTICATION & SUPABASE USERS API

// GET /api/auth/config - Public Supabase configuration for client-side Auth
app.get('/api/auth/config', (req: Request, res: Response) => {
  const status = db.getSupabaseStatus();
  const config = db.getPublicSupabaseConfig();

  res.json({
    success: true,
    data: {
      supabaseUrl: status.connected ? config.supabaseUrl : '',
      supabaseAnonKey: status.connected ? config.supabaseAnonKey : '',
      connected: status.connected,
    },
  });
});

// POST /api/auth/sync - Synchronize Supabase user session (Hardened: never grants ADMIN)
app.post('/api/auth/sync', async (req: Request, res: Response) => {
  try {
    let token = '';
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
    }

    let user = null;
    if (token) {
      user = await db.verifySupabaseToken(token);
    }

    // If body contains user payload (e.g. from client session), sync as CUSTOMER only
    if (!user && req.body && req.body.id && req.body.email) {
      user = await db.syncSupabaseUser({
        id: req.body.id,
        email: req.body.email,
        name: req.body.name,
        profile_image: req.body.avatar || req.body.profile_image,
        role: 'CUSTOMER', // Strict security: External sync never grants ADMIN
      });
    }

    if (!user) {
      return res.status(422).json({
        success: false,
        error: 'Unable to synchronize user.',
      });
    }

    res.json({
      success: true,
      message: 'User session synchronized successfully',
      data: user,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/auth/me - Check current Supabase authenticated session
app.get('/api/auth/me', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7).trim();
      const user = await db.verifySupabaseToken(token);
      if (user) {
        return res.json({
          success: true,
          data: {
            authenticated: true,
            user,
          },
        });
      }
    }

    res.json({
      success: true,
      data: {
        authenticated: false,
        guest: true,
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/supabase/status', (req: Request, res: Response) => {
  const status = db.getSupabaseStatus();
  res.json({ success: true, data: status });
});

app.post('/api/supabase/reconnect', async (req: Request, res: Response) => {
  await db.initSupabase();
  const status = db.getSupabaseStatus();
  res.json({ success: true, data: status });
});

// ==========================================
// VITE MIDDLEWARE & STATIC ASSETS SERVING
// ==========================================
async function startServer() {
  app.use('/api', (_req, res) => res.status(404).json({ success: false, error: 'Not found.' }));
  if (process.env.NODE_ENV !== 'production' && !process.argv.includes('--production')) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use((req, _res, next) => {
      if (req.path === '/kkeopisecretportal') req.url = '/kkeopisecretportal.html';
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist', 'public');
    app.get('/kkeopisecretportal', (_req, res) => {
      res.sendFile(path.join(distPath, 'kkeopisecretportal.html'));
    });
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`KKEOPI Full-Stack Ordering Server running on http://0.0.0.0:${PORT}`);
    console.log(`WebSockets stream active on ws://0.0.0.0:${PORT}/ws`);
  });
}

startServer();
